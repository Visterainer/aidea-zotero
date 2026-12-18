import { getDocumentAdapterForItem } from "./document/registry";
import { sanitizeText } from "./textUtils";
import type { PaperContextRef } from "./types";
import { getZoteroItem } from "../../utils/zoteroItems";

export type PaperSearchAttachmentCandidate = {
  contextItemId: number;
  kind?: string;
  title: string;
  score: number;
};

export type PaperSearchGroupCandidate = Omit<
  PaperContextRef,
  "contextItemId"
> & {
  attachments: PaperSearchAttachmentCandidate[];
  score: number;
  modifiedAt: number;
};

export function readPaperQuery(
  value: string,
  caretEnd: number,
  explicitStart: number | null,
): { query: string; start: number; caretEnd: number } | null {
  if (
    explicitStart !== null &&
    explicitStart < caretEnd &&
    value[explicitStart] === "@" &&
    (explicitStart === 0 || /\s/.test(value[explicitStart - 1]))
  ) {
    const query = value.slice(explicitStart + 1, caretEnd);
    if (!/[@\r\n]/.test(query)) {
      return {
        query: sanitizeText(query).trim(),
        start: explicitStart,
        caretEnd,
      };
    }
  }

  const match = value.slice(0, caretEnd).match(/(?:^|\s)@([^\s@]*)$/);
  if (!match) return null;
  return {
    query: sanitizeText(match[1]).trim(),
    start: caretEnd - match[1].length - 1,
    caretEnd,
  };
}

function normalizeText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim();
}

function normalizeSearchToken(value: string): string {
  return (
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .normalize("NFKC")
      .toLocaleLowerCase()
      // eslint-disable-next-line no-control-regex -- strips unsafe search characters
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/[\p{P}\p{S}]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function normalizeSearchCompact(value: string): string {
  return normalizeSearchToken(value).replace(/\s+/g, "");
}

function buildSearchText(values: unknown[]): string {
  return values
    .map((value) => normalizeSearchToken(normalizeText(value)))
    .filter(Boolean)
    .join(" ");
}

type SearchText = { text: string; compact: string };
function indexText(fields: unknown[]): SearchText {
  const text = buildSearchText(fields);
  return { text, compact: text.replace(/\s+/g, "") };
}

/** Split search query into tokens; handles CJK/Kana/Hangul by splitting chars. */
function splitSearchTokens(query: string): string[] {
  const trimmed = normalizeSearchToken(query);
  if (!trimmed) return [];
  const rawTokens = trimmed.split(/\s+/g).filter(Boolean);
  const tokens: string[] = [];
  for (const token of rawTokens) {
    const parts = token.match(
      /[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]|[^\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g,
    );
    if (parts) {
      tokens.push(...parts.filter(Boolean));
    } else {
      tokens.push(token);
    }
  }
  return tokens;
}

function extractYear(value: string): string | undefined {
  const match = value.match(/\b(19|20)\d{2}\b/);
  return match?.[0];
}

function toModifiedTimestamp(value: unknown): number {
  const text = normalizeText(value);
  if (!text) return 0;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isReaderAttachment(item: Zotero.Item | null | undefined): boolean {
  return Boolean(getDocumentAdapterForItem(item));
}

function getFieldText(item: Zotero.Item, field: string): string {
  try {
    return normalizeText(item.getField(field));
  } catch (_err) {
    return "";
  }
}

function getReaderChildAttachments(item: Zotero.Item): Zotero.Item[] {
  const out: Zotero.Item[] = [];
  if (!item?.isRegularItem?.()) return out;
  const attachments = item.getAttachments();
  for (const attachmentId of attachments) {
    const attachment = getZoteroItem(attachmentId);
    if (attachment && !attachment.deleted && isReaderAttachment(attachment)) {
      out.push(attachment);
    }
  }
  return out;
}

function resolveAttachmentFilename(attachment: Zotero.Item): string {
  return normalizeText(
    (attachment as unknown as { attachmentFilename?: string })
      .attachmentFilename || "",
  );
}

function resolveAttachmentTitle(
  attachment: Zotero.Item,
  index: number,
  total: number,
): string {
  const title = getFieldText(attachment, "title");
  if (title) return title;
  const filename = resolveAttachmentFilename(attachment);
  if (filename) return filename;
  const format =
    getDocumentAdapterForItem(attachment)?.kind.toUpperCase() || "Document";
  return total > 1 ? `${format} ${index + 1}` : format;
}

function buildAttachmentCandidates(
  attachments: Zotero.Item[],
): PaperSearchAttachmentCandidate[] {
  return attachments.map((attachment, index) => ({
    contextItemId: attachment.id,
    kind: getDocumentAdapterForItem(attachment)?.kind,
    title: resolveAttachmentTitle(attachment, index, attachments.length),
    score: 0,
  }));
}

function buildGroupCandidate(
  item: Zotero.Item,
  attachments: Zotero.Item[],
): PaperSearchGroupCandidate | null {
  if (!attachments.length) return null;
  const title = getFieldText(item, "title") || `Item ${item.id}`;
  const citationKey = getFieldText(item, "citationKey") || undefined;
  const firstCreator =
    normalizeText(item.firstCreator) ||
    getFieldText(item, "firstCreator") ||
    undefined;
  const year =
    extractYear(getFieldText(item, "year")) ||
    extractYear(getFieldText(item, "date")) ||
    undefined;
  return {
    itemId: item.id,
    citationKey,
    title,
    firstCreator,
    year,
    attachments: buildAttachmentCandidates(attachments),
    score: 0,
    modifiedAt: toModifiedTimestamp(item.dateModified),
  };
}

function buildStandaloneAttachmentCandidate(
  attachment: Zotero.Item,
): PaperSearchGroupCandidate | null {
  if (!isReaderAttachment(attachment)) return null;
  const title =
    getFieldText(attachment, "title") ||
    resolveAttachmentFilename(attachment) ||
    `${getDocumentAdapterForItem(attachment)?.kind.toUpperCase() || "Document"} ${attachment.id}`;
  const firstCreator =
    normalizeText(attachment.firstCreator) ||
    getFieldText(attachment, "firstCreator") ||
    undefined;
  const year =
    extractYear(getFieldText(attachment, "year")) ||
    extractYear(getFieldText(attachment, "date")) ||
    undefined;
  return {
    itemId: attachment.id,
    title,
    firstCreator,
    year,
    attachments: [
      {
        contextItemId: attachment.id,
        kind: getDocumentAdapterForItem(attachment)?.kind,
        title,
        score: 0,
      },
    ],
    score: 0,
    modifiedAt: toModifiedTimestamp(attachment.dateModified),
  };
}

function scoreSearchFields(params: {
  normalizedQuery: string;
  compactQuery: string;
  queryTokens: string[];
  fields: SearchText;
  exactPrefixScore: number;
  containsScore: number;
  tokenScore: number;
}): number {
  const { text: searchText, compact: compactSearchText } = params.fields;
  if (!searchText) return 0;
  let score = 0;
  if (searchText.startsWith(params.normalizedQuery)) {
    score += params.exactPrefixScore;
  } else if (
    searchText.includes(params.normalizedQuery) ||
    (params.compactQuery && compactSearchText.includes(params.compactQuery))
  ) {
    score += params.containsScore;
  }
  if (params.queryTokens.length) {
    const tokenMatches = params.queryTokens.reduce((count, token) => {
      return count + (searchText.includes(token) ? 1 : 0);
    }, 0);
    score += tokenMatches * params.tokenScore;
  }
  return score;
}

type PreparedSearchQuery = {
  normalizedQuery: string;
  compactQuery: string;
  queryTokens: string[];
};

function prepareSearchQuery(query: string): PreparedSearchQuery {
  const normalizedQuery = normalizeSearchToken(query);
  return {
    normalizedQuery,
    compactQuery: normalizedQuery
      ? normalizeSearchCompact(normalizedQuery)
      : "",
    queryTokens: normalizedQuery ? splitSearchTokens(normalizedQuery) : [],
  };
}

type PaperIndexRow = {
  candidate: PaperSearchGroupCandidate;
  citationKey: string;
  year: string;
  fields: SearchText;
  titles: SearchText[];
};
function indexGroup(candidate: PaperSearchGroupCandidate): PaperIndexRow {
  return {
    candidate,
    citationKey: normalizeSearchToken(candidate.citationKey || ""),
    year: normalizeSearchToken(candidate.year || ""),
    fields: indexText([
      candidate.title,
      candidate.firstCreator,
      candidate.year,
    ]),
    titles: candidate.attachments.map((a) => indexText([a.title])),
  };
}

function scorePaperMetadata(
  candidate: PaperIndexRow,
  prepared: PreparedSearchQuery,
): number {
  const { normalizedQuery, compactQuery, queryTokens } = prepared;
  if (!normalizedQuery) return 0;
  const { citationKey, year } = candidate;

  let score = 0;
  if (citationKey && citationKey.startsWith(normalizedQuery)) {
    score += 1200;
  } else if (citationKey && citationKey.includes(normalizedQuery)) {
    score += 1000;
  }
  score += scoreSearchFields({
    normalizedQuery,
    compactQuery,
    queryTokens,
    fields: candidate.fields,
    exactPrefixScore: 780,
    containsScore: 700,
    tokenScore: 80,
  });
  if (year && (year === normalizedQuery || year.includes(normalizedQuery))) {
    score += 300;
  }

  return score;
}

function scoreAttachmentTitle(
  title: SearchText,
  prepared: PreparedSearchQuery,
): number {
  const { normalizedQuery, compactQuery, queryTokens } = prepared;
  if (!normalizedQuery) return 0;
  return scoreSearchFields({
    normalizedQuery,
    compactQuery,
    queryTokens,
    fields: title,
    exactPrefixScore: 640,
    containsScore: 560,
    tokenScore: 60,
  });
}

type LibraryIndex = {
  items: typeof Zotero.Items;
  pending: Promise<PaperIndexRow[]>;
  expires: number;
};
const libraryIndexes = new Map<number, LibraryIndex>();
let observerID: string | null = null;
export function invalidatePaperSearch(): void {
  libraryIndexes.clear();
}

export function registerPaperSearchObserver(): void {
  if (observerID !== null) return;
  try {
    observerID = Zotero.Notifier.registerObserver(
      {
        notify(event) {
          if (
            [
              "add",
              "delete",
              "modify",
              "trash",
              "refresh",
              "remove",
              "restore",
            ].includes(event)
          )
            invalidatePaperSearch();
        },
      },
      ["item"],
      "aidea-paper-index",
    );
  } catch {
    // Hosts without a notifier use a short-lived index.
  }
}

export function shutdownPaperSearch(): void {
  invalidatePaperSearch();
  if (observerID !== null) {
    try {
      Zotero.Notifier.unregisterObserver(observerID);
    } catch {
      /* closing host */
    }
    observerID = null;
  }
}

// Keep immutable normalized fields only. Reuse one in-flight build across rapid
// keystrokes. A notifier can invalidate even while getAll is pending.
async function buildIndex(
  libraryID: number,
  entry: LibraryIndex,
): Promise<PaperIndexRow[]> {
  const items = await entry.items.getAll(libraryID, true, false, false);
  const rows: PaperIndexRow[] = [];
  for (let i = 0; i < items.length; i++) {
    if (i && i % 350 === 0)
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (libraryIndexes.get(libraryID) !== entry) return [];
    const item = items[i];
    if (!item || item.deleted) continue;
    const group = isReaderAttachment(item)
      ? item.parentID
        ? null
        : buildStandaloneAttachmentCandidate(item)
      : item.isRegularItem?.()
        ? buildGroupCandidate(item, getReaderChildAttachments(item))
        : null;
    if (group) rows.push(indexGroup(group));
  }
  entry.expires = Date.now() + (observerID === null ? 15_000 : 300_000);
  return rows;
}

function getLibraryIndex(libraryID: number): LibraryIndex {
  let entry = libraryIndexes.get(libraryID);
  libraryIndexes.delete(libraryID);
  if (!entry || entry.expires <= Date.now() || entry.items !== Zotero.Items) {
    const fresh: LibraryIndex = {
      items: Zotero.Items,
      expires: Infinity,
      pending: Promise.resolve([]),
    };
    fresh.pending = buildIndex(libraryID, fresh).catch((err) => {
      if (libraryIndexes.get(libraryID) === fresh)
        libraryIndexes.delete(libraryID);
      throw err;
    });
    entry = fresh;
  }
  libraryIndexes.set(libraryID, entry);
  if (libraryIndexes.size > 2)
    libraryIndexes.delete(libraryIndexes.keys().next().value!);
  return entry;
}

export async function searchPaperCandidates(
  libraryID: number,
  query: string,
  excludeContextItemId?: number | null,
  limit = 20,
  preferredAttachmentId?: number,
  cancelled?: () => boolean,
): Promise<PaperSearchGroupCandidate[]> {
  if (!Number.isFinite(libraryID) || libraryID <= 0) return [];
  const normalizedLimit = Number.isFinite(limit)
    ? Math.max(1, Math.floor(limit))
    : 20;
  if (cancelled?.()) return [];
  let rows: PaperIndexRow[];
  let index: LibraryIndex;
  try {
    index = getLibraryIndex(libraryID);
    rows = await index.pending;
    if (cancelled?.() || index !== libraryIndexes.get(libraryID)) return [];
  } catch (err) {
    ztoolkit.log("LLM: Failed to load library items for paper search", err);
    return [];
  }
  const excludeId =
    typeof excludeContextItemId === "number" &&
    Number.isFinite(excludeContextItemId) &&
    excludeContextItemId > 0
      ? Math.floor(excludeContextItemId)
      : null;
  const preparedQuery = prepareSearchQuery(query);
  const normalizedQuery = preparedQuery.normalizedQuery;
  const candidates: PaperSearchGroupCandidate[] = [];

  const compare = (
    a: PaperSearchGroupCandidate,
    b: PaperSearchGroupCandidate,
  ) => {
    if (!normalizedQuery && preferredAttachmentId) {
      const preferred = (group: PaperSearchGroupCandidate) =>
        Number(
          group.attachments.some(
            (entry) => entry.contextItemId === preferredAttachmentId,
          ),
        );
      const difference = preferred(b) - preferred(a);
      if (difference) return difference;
    }
    const scoreDelta = b.score - a.score;
    if (scoreDelta !== 0) return scoreDelta;
    return b.modifiedAt - a.modifiedAt;
  };
  for (let i = 0; i < rows.length; i++) {
    if (i && i % 1500 === 0)
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (cancelled?.() || libraryIndexes.get(libraryID) !== index) return [];
    const row = rows[i];
    const group = row.candidate;
    let score = scorePaperMetadata(row, preparedQuery);
    let eligible = 0;
    for (let j = 0; j < group.attachments.length; j++) {
      if (group.attachments[j].contextItemId === excludeId) continue;
      eligible++;
      score = Math.max(
        score,
        scoreAttachmentTitle(row.titles[j], preparedQuery),
      );
    }
    if (!eligible || (normalizedQuery && score <= 0)) continue;
    // Maintain a stable, bounded top-k. Do not allocate or sort attachment
    // arrays for rows which cannot displace an existing result.
    const candidate = { ...group, score };
    if (
      candidates.length >= normalizedLimit &&
      compare(candidate, candidates[candidates.length - 1]) >= 0
    )
      continue;
    candidate.attachments = group.attachments.flatMap((a, j) =>
      a.contextItemId === excludeId
        ? []
        : [{ ...a, score: scoreAttachmentTitle(row.titles[j], preparedQuery) }],
    );
    candidate.attachments.sort(
      (a, b) =>
        b.score - a.score ||
        a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
    );
    let left = 0,
      right = candidates.length;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (compare(candidate, candidates[mid]) < 0) right = mid;
      else left = mid + 1;
    }
    candidates.splice(left, 0, candidate);
    if (candidates.length > normalizedLimit) candidates.pop();
  }
  return candidates;
}

export const __paperSearchTest = {
  normalizeSearchToken,
  splitSearchTokens,
};
