import { COMPOSE } from "../modules/contextPanel/composePrefs";
import {
  ATTACHMENT_BLOBS_TABLE,
  extractManagedBlobHash,
  managedBlobLocation,
  removeAttachmentFile,
  tryLockAttachmentBlob,
} from "../modules/contextPanel/attachmentStorage";
import { selectedFileAttachmentCache } from "../modules/contextPanel/state";
import { fileUrlToPath } from "./pathFileUrl";

export type AttachmentRefOwnerType = "conversation" | "note";

const ATTACHMENT_REFS_TABLE = "zotero_ai_attachment_refs";
const ATTACHMENT_REFS_BLOB_INDEX = "zotero_ai_attachment_refs_blob_idx";
export const ATTACHMENT_GC_MIN_AGE_MS = 24 * 60 * 60 * 1000;

let refStoreInitTask: Promise<void> | null = null;

function normalizeOwnerId(ownerId: number): number | null {
  if (!Number.isFinite(ownerId)) return null;
  const normalized = Math.floor(ownerId);
  return normalized > 0 ? normalized : null;
}

function normalizeHashes(hashes: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const raw of hashes) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(trimmed)) continue;
    unique.add(trimmed);
  }
  return Array.from(unique);
}

async function ensureAttachmentRefTables(): Promise<void> {
  if (!refStoreInitTask) {
    refStoreInitTask = (async () => {
      await Zotero.DB.queryAsync(
        `CREATE TABLE IF NOT EXISTS ${ATTACHMENT_BLOBS_TABLE} (
          hash TEXT PRIMARY KEY,
          path TEXT NOT NULL UNIQUE,
          size_bytes INTEGER NOT NULL,
          created_at INTEGER NOT NULL
        )`,
      );
      await Zotero.DB.queryAsync(
        `CREATE TABLE IF NOT EXISTS ${ATTACHMENT_REFS_TABLE} (
          owner_type TEXT NOT NULL CHECK(owner_type IN ('conversation', 'note')),
          owner_id INTEGER NOT NULL,
          blob_hash TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY(owner_type, owner_id, blob_hash)
        )`,
      );
      await Zotero.DB.queryAsync(
        `CREATE INDEX IF NOT EXISTS ${ATTACHMENT_REFS_BLOB_INDEX}
         ON ${ATTACHMENT_REFS_TABLE} (blob_hash)`,
      );
    })().catch((err) => {
      refStoreInitTask = null;
      throw err;
    });
  }
  await refStoreInitTask;
}

async function filterKnownBlobHashes(hashes: string[]): Promise<string[]> {
  if (!hashes.length) return [];
  if (hashes.length > 400) {
    const known: string[] = [];
    for (let start = 0; start < hashes.length; start += 400)
      known.push(
        ...(await filterKnownBlobHashes(hashes.slice(start, start + 400))),
      );
    return known;
  }
  const placeholders = hashes.map(() => "?").join(", ");
  const rows = (await Zotero.DB.queryAsync(
    `SELECT hash FROM ${ATTACHMENT_BLOBS_TABLE} WHERE hash IN (${placeholders})`,
    hashes,
  )) as Array<{ hash?: unknown }> | undefined;
  if (!rows?.length) return [];
  return normalizeHashes(
    rows
      .map((row) => (typeof row.hash === "string" ? row.hash : ""))
      .filter(Boolean),
  );
}

function extractManagedBlobHashesFromNoteHtml(noteHtml: string): string[] {
  if (!noteHtml.trim()) return [];
  const hashes = new Set<string>();
  const hrefPattern = /href\s*=\s*(["'])(.*?)\1/gi;
  let match: RegExpExecArray | null;
  while ((match = hrefPattern.exec(noteHtml))) {
    const href = (match[2] || "").trim();
    if (!href) continue;
    const path = fileUrlToPath(href) || href;
    const hash = extractManagedBlobHash(path);
    if (!hash) continue;
    hashes.add(hash);
  }
  return Array.from(hashes);
}

export async function initAttachmentRefStore(): Promise<void> {
  await ensureAttachmentRefTables();
}

export async function replaceOwnerAttachmentRefs(
  ownerType: AttachmentRefOwnerType,
  ownerId: number,
  hashes: readonly string[],
  // Zotero transactions do not nest: a nested executeTransaction waits for
  // the outer one until it times out. Callers already inside a transaction
  // must say so.
  options?: { inTransaction?: boolean },
): Promise<void> {
  const normalizedOwnerId = normalizeOwnerId(ownerId);
  if (!normalizedOwnerId) return;
  await ensureAttachmentRefTables();
  const requestedHashes = normalizeHashes(hashes);
  const write = async () => {
    // GC may have claimed a blob while this owner was waiting for its turn.
    const normalizedHashes = await filterKnownBlobHashes(requestedHashes);
    await Zotero.DB.queryAsync(
      `DELETE FROM ${ATTACHMENT_REFS_TABLE}
       WHERE owner_type = ?
         AND owner_id = ?`,
      [ownerType, normalizedOwnerId],
    );
    if (!normalizedHashes.length) return;
    const now = Date.now();
    for (const hash of normalizedHashes) {
      await Zotero.DB.queryAsync(
        `INSERT OR REPLACE INTO ${ATTACHMENT_REFS_TABLE}
          (owner_type, owner_id, blob_hash, updated_at)
         VALUES (?, ?, ?, ?)`,
        [ownerType, normalizedOwnerId, hash, now],
      );
    }
  };
  if (options?.inTransaction) await write();
  else await Zotero.DB.executeTransaction(write);
}

export async function clearOwnerAttachmentRefs(
  ownerType: AttachmentRefOwnerType,
  ownerId: number,
): Promise<void> {
  const normalizedOwnerId = normalizeOwnerId(ownerId);
  if (!normalizedOwnerId) return;
  await ensureAttachmentRefTables();
  await Zotero.DB.queryAsync(
    `DELETE FROM ${ATTACHMENT_REFS_TABLE}
     WHERE owner_type = ?
       AND owner_id = ?`,
    [ownerType, normalizedOwnerId],
  );
}

export async function reconcileNoteAttachmentRefsFromNoteContent(): Promise<void> {
  await ensureAttachmentRefTables();
  const rows = (await Zotero.DB.queryAsync(
    `SELECT owner_id,blob_hash FROM ${ATTACHMENT_REFS_TABLE} WHERE owner_type='note'`,
  )) as Array<{ owner_id: number; blob_hash: string }>;
  const existing: RefMap = new Map(),
    desired: RefMap = new Map();
  for (const row of rows || []) addOwner(existing, row.owner_id, row.blob_hash);
  for (const [ownerId, hashes] of existing) {
    try {
      const note = await Zotero.Items.getAsync(ownerId);
      if (note && note.isNote())
        for (const hash of extractManagedBlobHashesFromNoteHtml(note.getNote()))
          addOwner(desired, ownerId, hash);
    } catch {
      desired.set(ownerId, hashes);
    }
  }
  const changed = changedOwners(existing, desired);
  if (!changed.length) return;
  await Zotero.DB.executeTransaction(async () => {
    for (const key of changed) {
      let current: string[];
      try {
        const note = await Zotero.Items.getAsync(key);
        current =
          note && note.isNote()
            ? extractManagedBlobHashesFromNoteHtml(note.getNote())
            : [];
      } catch {
        continue; /* Keep unreadable notes. */
      }
      // Never swallow a failed write after deleting the old references.
      await replaceOwnerAttachmentRefs("note", key, current, {
        inTransaction: true,
      });
    }
  });
}

function hasChatMessagesTable() {
  return Zotero.DB.valueQueryAsync(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='zotero_ai_chat_messages'",
  );
}

type RefMap = Map<number, Set<string>>;
function addOwner(refs: RefMap, key: number, hash: string) {
  if (!refs.has(key)) refs.set(key, new Set());
  refs.get(key)!.add(hash);
}
function changedOwners(existing: RefMap, desired: RefMap): number[] {
  return [...new Set([...existing.keys(), ...desired.keys()])].filter((key) => {
    const before = existing.get(key),
      after = desired.get(key);
    return (
      before?.size !== after?.size ||
      [...(before || [])].some((hash) => !after?.has(hash))
    );
  });
}
async function changedConversationRefs(keys?: number[]) {
  const existing: RefMap = new Map(),
    desired: RefMap = new Map();
  const where = (field: string) =>
    keys ? ` AND ${field} IN (${keys.map(() => "?").join(",")})` : "";
  const rows = (await Zotero.DB.queryAsync(
    `SELECT conversation_key, attachments_json FROM zotero_ai_chat_messages
      WHERE attachments_json IS NOT NULL AND attachments_json NOT IN ('','[]')${where("conversation_key")}`,
    keys,
  )) as Array<{ conversation_key: number; attachments_json: string }>;
  for (const row of rows || []) {
    // Check inactive branches, too. Never delete based on malformed metadata.
    const attachments = JSON.parse(row.attachments_json);
    if (!Array.isArray(attachments))
      throw new Error("Invalid attachment metadata");
    for (const a of attachments) {
      const hash = extractManagedBlobHash(a?.storedPath);
      if (hash) addOwner(desired, row.conversation_key, hash);
    }
  }
  const saved = (await Zotero.DB.queryAsync(
    `SELECT owner_id,blob_hash FROM ${ATTACHMENT_REFS_TABLE} WHERE owner_type='conversation'${where("owner_id")}`,
    keys,
  )) as { owner_id: number; blob_hash: string }[];
  for (const row of saved || [])
    addOwner(existing, row.owner_id, row.blob_hash);
  return { changed: changedOwners(existing, desired), desired };
}

/** Scan every branch, scope the SQL, and serialize only the owners which changed. */
export async function reconcileConversationAttachmentRefs(
  conversationKeys?: readonly number[],
  options?: { inTransaction?: boolean },
): Promise<void> {
  if (conversationKeys && !conversationKeys.length) return;
  await ensureAttachmentRefTables();
  if (!(await hasChatMessagesTable())) return;
  const keys = conversationKeys
    ? [...new Set(conversationKeys.filter((k) => normalizeOwnerId(k) === k))]
    : undefined;
  for (let i = 0; i < (keys?.length ?? 1); i += 400) {
    const batch = keys?.slice(i, i + 400);
    const initial = await changedConversationRefs(batch);
    if (!initial.changed.length) continue;
    const apply = async () => {
      for (let offset = 0; offset < initial.changed.length; offset += 400) {
        const owners = initial.changed.slice(offset, offset + 400);
        // Recheck after waiting for the write lock so a concurrent send wins.
        const current = options?.inTransaction
          ? initial
          : await changedConversationRefs(owners);
        for (const key of options?.inTransaction ? owners : current.changed)
          await replaceOwnerAttachmentRefs(
            "conversation",
            key,
            [...(current.desired.get(key) || [])],
            { inTransaction: true },
          );
      }
    };
    if (options?.inTransaction) await apply();
    else await Zotero.DB.executeTransaction(apply);
  }
}

const pendingFiles = new Map<string, number>();
export function retainAttachmentFiles(
  files: readonly { storedPath?: string }[],
) {
  const hashes = files
    .map((a) => extractManagedBlobHash(a.storedPath))
    .filter(Boolean);
  for (const hash of hashes)
    pendingFiles.set(hash, (pendingFiles.get(hash) || 0) + 1);
  return () => {
    for (const hash of hashes) {
      const count = pendingFiles.get(hash) || 0;
      if (count <= 1) pendingFiles.delete(hash);
      else pendingFiles.set(hash, count - 1);
    }
  };
}

function draftBlobHashes() {
  const hashes = new Set(pendingFiles.keys());
  const addFiles = (
    files: readonly { storedPath?: string; contentHash?: string }[],
  ) => {
    for (const file of files) {
      const hash = extractManagedBlobHash(file.storedPath) || file.contentHash;
      if (hash) hashes.add(hash.toLowerCase());
    }
  };
  for (const files of selectedFileAttachmentCache.values()) addFiles(files);
  // Enumerate closed panels and legacy drafts before the first GC on startup.
  // Unreadable prefs abort this pass instead of authorizing an unlink.
  const prefs =
    typeof Services !== "undefined" && Services.prefs
      ? Services.prefs
      : typeof Cc !== "undefined"
        ? Cc["@mozilla.org/preferences-service;1"]?.getService(Ci.nsIPrefBranch)
        : undefined;
  const keys = prefs?.getChildList?.(COMPOSE);
  if (!keys) throw new Error("Cannot enumerate AIdea drafts");
  for (const key of keys) {
    const raw = Zotero.Prefs.get(key, true);
    if (!raw) continue;
    const draft = JSON.parse(String(raw));
    if (draft.files !== undefined && !Array.isArray(draft.files))
      throw new Error("Invalid file draft");
    addFiles(draft.files || []);
  }
  return hashes;
}

export async function collectAndDeleteUnreferencedBlobs(
  minAgeMs: number,
): Promise<void> {
  await ensureAttachmentRefTables();
  await reconcileConversationAttachmentRefs();
  const minAge = Number.isFinite(minAgeMs)
    ? Math.max(0, Math.floor(minAgeMs))
    : ATTACHMENT_GC_MIN_AGE_MS;
  const cutoff = Date.now() - minAge;
  const rows = (await Zotero.DB.queryAsync(
    `SELECT b.hash AS hash, b.path AS path, b.created_at AS created_at
     FROM ${ATTACHMENT_BLOBS_TABLE} b
     LEFT JOIN ${ATTACHMENT_REFS_TABLE} r
       ON r.blob_hash = b.hash
     WHERE r.blob_hash IS NULL
       AND b.created_at <= ?`,
    [cutoff],
  )) as Array<{ hash: string; path: string; created_at: number }> | undefined;
  if (!rows?.length) return;
  const draftFiles = draftBlobHashes();

  // Message saves and their ref-table sync are separate. A newly saved message
  // containing the hash (in its path or contentHash) vetoes the claim even in
  // that gap. Err on the side of retention for ambiguous attachment metadata.
  const messageGuard = (await hasChatMessagesTable())
    ? `AND NOT EXISTS (SELECT 1 FROM zotero_ai_chat_messages WHERE attachments_json LIKE ?)`
    : "";
  for (const { hash, path, created_at } of rows) {
    if (
      draftFiles.has(hash) ||
      !/^[a-f0-9]{64}$/.test(hash) ||
      !managedBlobLocation(path, hash)
    )
      continue;
    let release: (() => void) | undefined;
    try {
      // Import already owns a DB transaction when it persists bytes. Take
      // the transaction first and skip busy hashes rather than waiting for IO.
      const claimed = await Zotero.DB.executeTransaction(async () => {
        release = tryLockAttachmentBlob(hash);
        if (!release || draftBlobHashes().has(hash)) return false;
        // Matching the selected timestamp revalidates the original age cutoff.
        return Zotero.DB.valueQueryAsync<string>(
          `DELETE FROM ${ATTACHMENT_BLOBS_TABLE}
           WHERE hash = ? AND path = ? AND created_at = ?
             AND NOT EXISTS (SELECT 1 FROM ${ATTACHMENT_REFS_TABLE} WHERE blob_hash = ?)
             ${messageGuard}
           RETURNING path`,
          [
            hash,
            path,
            created_at,
            hash,
            ...(messageGuard ? [`%${hash}%`] : []),
          ],
        );
      });
      // Never unlink on a failed/rolled-back claim. Keep only the hash locked
      // until the old file is gone: a re-upload can then safely reuse its path.
      if (claimed === path && managedBlobLocation(path, hash))
        await removeAttachmentFile(path);
    } finally {
      release?.();
    }
  }
}
