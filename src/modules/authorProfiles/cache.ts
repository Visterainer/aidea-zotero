import { renderMarkdownForNote } from "../../utils/markdown";
import { getZoteroItem } from "../../utils/zoteroItems";
import { getAllAuthorProfileNoteTitles, getAuthorProfileCopy } from "./i18n";
import type { AuthorProfileResult } from "./types";
import { NOTE_MARKER } from "./utils";

function isAuthorProfileNote(note: Zotero.Item | null | undefined): boolean {
  if (!note?.isNote?.()) return false;
  try {
    const html = note.getNote?.() || "";
    if (html.includes(`<!-- ${NOTE_MARKER} -->`)) return true;
    // Zotero's editor can strip comments. Match the generated title and
    // timestamp header, not words that can occur in an unrelated child note.
    return (
      getAllAuthorProfileNoteTitles().includes(note.getNoteTitle()) &&
      /<p\b[^>]*>\s*(?:<small\b[^>]*>\s*)?AIdea [^<:：]+[:：]\s*\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/u.test(
        html,
      )
    );
  } catch {
    return false;
  }
}

async function getChildNotes(parentItem: Zotero.Item): Promise<Zotero.Item[]> {
  const out: Zotero.Item[] = [];
  const seen = new Set<number>();
  let gotNotesViaApi = false;
  try {
    const noteIds = await (parentItem as any).getNotes?.();
    if (Array.isArray(noteIds)) {
      gotNotesViaApi = true;
      for (const rawId of noteIds) {
        const id = Number(rawId);
        if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
        seen.add(id);
        const note = getZoteroItem(id);
        if (note?.isNote?.()) out.push(note);
      }
    }
  } catch {
    /* fall back to library scan */
  }

  if (gotNotesViaApi) return out;

  try {
    const items = await Zotero.Items.getAll(
      parentItem.libraryID,
      true,
      false,
      false,
    );
    for (const item of items) {
      if (item.parentID === parentItem.id && item.isNote?.()) out.push(item);
    }
  } catch (err) {
    ztoolkit?.log?.("AIdea: failed to scan child notes", err);
  }
  return out;
}

export async function findAuthorProfileNote(
  parentItem: Zotero.Item,
): Promise<Zotero.Item | null> {
  const notes = await getChildNotes(parentItem);
  return notes.find((note) => isAuthorProfileNote(note)) || null;
}

export async function hasAuthorProfileNote(
  parentItem: Zotero.Item,
): Promise<boolean> {
  return Boolean(await findAuthorProfileNote(parentItem));
}

function escapeNoteHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildNoteHtml(result: AuthorProfileResult): string {
  const copy = getAuthorProfileCopy(result.language);
  const useCjkPunctuation = /^(zh|ja|ko)/i.test(result.language);
  const colon = useCjkPunctuation ? "：" : ": ";
  const separator = useCjkPunctuation ? "；" : "; ";
  const sourceNames = result.sources
    .filter((source) => source.ok)
    .map((source) => source.name)
    .join(" / ");
  const sourceText = sourceNames || copy.defaultSource;
  const title = result.noteTitle || copy.noteTitle;
  const meta = [
    `<p dir="${copy.dir}"><!-- ${NOTE_MARKER} --><strong>${escapeNoteHtml(title)}</strong></p>`,
    `<p dir="${copy.dir}"><small>AIdea ${escapeNoteHtml(copy.metaGeneratedAt)}${colon}${escapeNoteHtml(result.generatedAt)}${separator}${escapeNoteHtml(copy.metaModel)}${colon}${escapeNoteHtml(result.model || "default")}${separator}${escapeNoteHtml(copy.metaSources)}${colon}${escapeNoteHtml(sourceText)}</small></p>`,
    "<hr/>",
  ].join("");
  return `${meta}${normalizeRenderedHeadingLevel(renderMarkdownForNote(result.markdown))}`;
}

function normalizeRenderedHeadingLevel(html: string): string {
  return String(html || "")
    .replace(/<h4(\s[^>]*)?>/gi, "<h3$1>")
    .replace(/<\/h4>/gi, "</h3>");
}

// Inline digest travels with the managed note. Unknown, edited or normalized
// HTML is treated as personal work, even when its original title still matches.
const digestAttr = / data-aidea-generated="([a-f0-9]{64})"/;
async function noteDigest(html: string): Promise<string> {
  const normalized = html
    .replace(`<!-- ${NOTE_MARKER} -->`, "")
    .replace(digestAttr, "");
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(normalized),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function saveAuthorProfileNote(
  parentItem: Zotero.Item,
  result: AuthorProfileResult,
  signal?: AbortSignal,
): Promise<"created" | "updated"> {
  const checkCancelled = () => {
    if (signal?.aborted) throw new Error("Author profile generation cancelled");
  };
  checkCancelled();
  const rendered = buildNoteHtml(result);
  const html = rendered.replace(
    /^<p /,
    `<p data-aidea-generated="${await noteDigest(rendered)}" `,
  );
  for (const existing of await getChildNotes(parentItem)) {
    if (!isAuthorProfileNote(existing)) continue;
    const original = existing.getNote();
    const expected = digestAttr.exec(original)?.[1];
    if (!expected || expected !== (await noteDigest(original))) continue;
    checkCancelled();
    // No await between rechecking and replacing the note.
    if (existing.deleted || existing.getNote() !== original) continue;
    existing.setNote(html);
    try {
      await existing.saveTx();
    } catch (error) {
      if (existing.getNote() === html) existing.setNote(original);
      throw error;
    }
    return "updated";
  }
  checkCancelled();
  const note = new Zotero.Item("note");
  note.libraryID = parentItem.libraryID;
  note.parentID = parentItem.id;
  note.setNote(html);
  try {
    (note as any).addTag?.(getAuthorProfileCopy(result.language).noteTag);
  } catch {
    /* tag is optional */
  }
  await note.saveTx();
  return "created";
}
