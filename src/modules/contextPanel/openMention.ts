import { findMentionChat, type MentionSource } from "./mentionSources";
import {
  bootstrapSharedReaderPanel,
  getSharedReaderPanelHostForItem,
} from "./readerPanel";
import {
  ensureStandaloneLibraryPanelVisible,
  getSharedLibraryPanelHost,
} from "./libraryPanel";

export async function openMention(source: MentionSource) {
  const win = Zotero.getMainWindow();
  const unavailable = "Source unavailable / 原始来源已不可用";
  if (source.kind === "note") {
    const item = await Zotero.Items.getByLibraryAndKeyAsync(
      source.libraryID,
      source.key,
    );
    if (!item || !item.isNote() || item.deleted) throw new Error(unavailable);
    // Zotero 11 selects (or opens) the appropriate library tab itself.
    if (!("selectLibraryTab" in win.Zotero_Tabs))
      win.Zotero_Tabs.select("zotero-pane");
    await win.ZoteroPane.selectItem(item.id);
    return;
  }
  const row = await findMentionChat(source);
  if (!row) throw new Error(unavailable);
  let host: HTMLElement;
  if (row.paperID) {
    const item = await Zotero.Items.getAsync(row.paperID);
    if (!item || item.deleted) throw new Error(unavailable);
    await Zotero.Reader.open(item.id);
    const pane = win.document.getElementById("zotero-context-pane-inner") as
      (HTMLElement & { collapsed: boolean; mode: string }) | null;
    if (pane) {
      pane.collapsed = false;
      pane.mode = "item";
    }
    host = getSharedReaderPanelHostForItem(win, item);
    await bootstrapSharedReaderPanel(win, host, item);
    const section = host.closest("[data-pane]") as
      (HTMLElement & { open: boolean }) | null;
    if (section) {
      section.open = true;
      section.scrollIntoView({ block: "nearest" });
    }
  } else {
    const pane = win.ZoteroPane as typeof win.ZoteroPane & {
      openLibraryViewForLibrary?: (id: number) => Promise<{
        tabID: string;
        collectionsView: typeof win.ZoteroPane.collectionsView;
      } | null>;
    };
    const view = await pane.openLibraryViewForLibrary?.(source.libraryID);
    if (pane.openLibraryViewForLibrary && !view) throw new Error(unavailable);
    win.Zotero_Tabs.select(view?.tabID ?? "zotero-pane");
    const tree = view ? view.collectionsView : pane.collectionsView;
    if (tree) await tree.selectLibrary(source.libraryID);
    host = getSharedLibraryPanelHost(win);
    await ensureStandaloneLibraryPanelVisible(win);
  }
  host.querySelector<HTMLButtonElement>("#llm-tab-btn-discussion")?.click();
  host.dispatchEvent(
    new win.CustomEvent("aidea-open-source-chat", {
      detail: {
        key: row.chatKey,
        libraryID: source.libraryID,
        paper: !!row.paperID,
      },
    }),
  );
}
