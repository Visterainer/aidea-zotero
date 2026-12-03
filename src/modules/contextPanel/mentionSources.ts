import { loadActiveChatText } from "../../utils/chatStore";
import { estimateTokens, sliceToTokens } from "../../utils/contextBudget";
import { withoutCitations } from "./citations";

export interface MentionSource {
  kind: "chat" | "note";
  /** Conversation UUID or Zotero item key within the library. */
  key: string;
  libraryID: number;
  title: string;
}
export interface MentionCandidate extends MentionSource {
  detail: string;
  related: boolean;
  modified: number;
}
export interface MentionSnapshot extends MentionSource {
  text: string;
}

const chats = `SELECT g.uuid AS key, g.title, g.library_id AS libraryID,
  g.conversation_key AS chatKey, NULL AS paperID FROM zotero_ai_global_conversations g
  UNION ALL SELECT p.uuid, p.title, i.libraryID, p.conversation_key, i.itemID
  FROM zotero_ai_paper_conversations p JOIN items i ON i.itemID=p.parent_item_id
  WHERE NOT EXISTS (SELECT 1 FROM deletedItems d WHERE d.itemID=i.itemID)`;

export async function findMentionChat(source: MentionSource) {
  const rows = await Zotero.DB.queryAsync(
    `SELECT chatKey, paperID FROM (${chats}) WHERE libraryID=? AND key=?`,
    [source.libraryID, source.key],
  );
  return rows?.[0] as { chatKey: number; paperID: number | null } | undefined;
}

export async function searchMentionSources(
  kind: "chat" | "note",
  libraryID: number,
  currentKey: number,
  currentPaper: number,
  query: string,
): Promise<MentionCandidate[]> {
  const keyword = query.trim().toLowerCase();
  const rows =
    kind === "chat"
      ? await Zotero.DB.queryAsync(
          `SELECT c.key, c.title, c.paperID,
      (SELECT MAX(timestamp) FROM zotero_ai_chat_messages m WHERE m.conversation_key=c.chatKey) AS modified
      FROM (${chats}) c WHERE c.libraryID=? AND c.chatKey<>? AND c.key IS NOT NULL
      AND instr(lower(COALESCE(c.title,'')),?)>0 AND EXISTS
      (SELECT 1 FROM zotero_ai_chat_messages m WHERE m.conversation_key=c.chatKey AND m.role='user')
      ORDER BY (c.paperID=?) IS TRUE DESC, modified DESC LIMIT 20`,
          [libraryID, currentKey, keyword, currentPaper],
        )
      : await Zotero.DB.queryAsync(
          `SELECT i.key, n.title, n.parentItemID AS paperID,
      1000*strftime('%s',i.dateModified) AS modified FROM itemNotes n JOIN items i USING(itemID)
      WHERE i.libraryID=? AND instr(lower(COALESCE(n.title,'')),?)>0
      AND NOT EXISTS (SELECT 1 FROM deletedItems d WHERE d.itemID IN (i.itemID,n.parentItemID))
      ORDER BY (n.parentItemID=?) IS TRUE DESC, modified DESC LIMIT 20`,
          [libraryID, keyword, currentPaper],
        );
  type SourceRow = {
    key: string;
    title: string;
    paperID?: number;
    modified: number;
  };
  return Promise.all(
    ((rows || []) as SourceRow[]).map(async (row) => {
      const owner = row.paperID
        ? (await Zotero.Items.getAsync(row.paperID)) || undefined
        : undefined;
      const paper = owner?.parentItem || owner;
      return {
        kind,
        key: row.key,
        libraryID,
        title: row.title || "…",
        detail: paper?.getDisplayTitle() || "",
        related:
          !!owner && (owner.id === currentPaper || paper?.id === currentPaper),
        modified: Number(row.modified) || 0,
      };
    }),
  );
}

/** Preserve source order after selecting relevant blocks; never expand nested references. */
export function selectMentionText(
  blocks: string[],
  question: string,
  budget: number,
): string {
  const full = blocks.join("\n\n");
  if (estimateTokens(full) <= budget) return full;
  const words = new Set(
    question
      .toLowerCase()
      .match(/[\p{Script=Han}]{2}|[\p{Script=Latin}\p{N}]+|\p{L}/gu) || [],
  );
  const ranked = blocks
    .map((text, index) => {
      const normalized = text.toLowerCase();
      const score = [...words].reduce(
        (n, w) => n + Number(normalized.includes(w)),
        0,
      );
      return { text, index, score };
    })
    .sort((a, b) => b.score - a.score || b.index - a.index);
  const chosen: { text: string; index: number }[] = [];
  let remaining = budget;
  for (const block of ranked) {
    if (remaining < 16) break;
    let excerpt = sliceToTokens(block.text, remaining);
    // A single long note paragraph or answer can contain the match past its opening.
    if (
      excerpt.length < block.text.length &&
      block.score &&
      ![...words].some((word) => excerpt.toLowerCase().includes(word))
    ) {
      const lower = block.text.toLowerCase();
      const hit = Math.min(
        ...[...words].map((w) => lower.indexOf(w)).filter((i) => i >= 0),
      );
      const start = Math.max(0, hit - Math.floor(remaining / 4));
      const speaker =
        block.text.startsWith("user:") &&
        lower.lastIndexOf("\nassistant:", hit) >= 0
          ? "assistant: "
          : block.text.match(/^(user|assistant): /)?.[0] || "";
      excerpt = sliceToTokens(
        speaker + "… " + block.text.slice(start),
        remaining,
      );
    }
    chosen.push({ ...block, text: excerpt });
    remaining -= estimateTokens(excerpt) + 2;
  }
  return chosen
    .sort((a, b) => a.index - b.index)
    .map((b) => b.text)
    .join("\n\n");
}

export async function snapshotMention(
  source: MentionSource,
  question: string,
  budget: number,
): Promise<MentionSnapshot> {
  let blocks: string[] = [];
  if (source.kind === "chat") {
    const path = await Zotero.DB.executeTransaction(async () => {
      const row = await findMentionChat(source);
      return row ? loadActiveChatText(row.chatKey) : [];
    });
    for (const m of path) {
      const text = withoutCitations(
        m.text.replace(/!\[[^\]]*\]\(data:image\/[^)]+\)/gi, "[image]"),
      ).trim();
      if (!text) continue;
      const line = `${m.role}: ${text}`;
      if (m.role === "assistant" && blocks.length)
        blocks[blocks.length - 1] += "\n" + line;
      else blocks.push(line);
    }
  } else {
    const note = await Zotero.Items.getByLibraryAndKeyAsync(
      source.libraryID,
      source.key,
    );
    if (note && note.isNote() && !note.deleted) {
      const parser = new (Zotero.getMainWindow().DOMParser)();
      const body = parser.parseFromString(note.getNote(), "text/html").body;
      body.querySelectorAll("script,style").forEach((e: Element) => e.remove());
      body
        .querySelectorAll("br,p,div,li,h1,h2,h3,h4,tr")
        .forEach((e: Element) => e.append("\n"));
      blocks = String(body.textContent || "")
        .split(/\n+/)
        .map((t) => t.trim())
        .filter(Boolean);
    }
  }
  if (!blocks.length)
    throw new Error(
      `Source empty or unavailable / 来源无内容或已不可用 · ${source.title}`,
    );
  return {
    kind: source.kind,
    key: source.key,
    title: source.title,
    libraryID: source.libraryID,
    text: selectMentionText(blocks, question, budget),
  };
}
