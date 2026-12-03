import { assert } from "chai";
import {
  createGlobalConversation,
  appendMessageNode,
  deleteGlobalConversation,
  generateConversationTitleOnce,
  renameGlobalConversation,
  updateMessageNode,
} from "../../../src/utils/chatStore";
import {
  findMentionChat,
  searchMentionSources,
  snapshotMention,
} from "../../../src/modules/contextPanel/mentionSources";

describe("conversation titles and @ references in Zotero", function () {
  const library = () => Zotero.Libraries.userLibraryID;

  it("keeps a manual rename during generation and snapshots the active chat independently", async function () {
    const key = await createGlobalConversation(library());
    try {
      const q = await appendMessageNode(
        key,
        { role: "user", text: "Explain selection.", timestamp: 1 },
        null,
      );
      const a = await appendMessageNode(
        key,
        { role: "assistant", text: "Selected answer.", timestamp: 2 },
        q,
      );
      await generateConversationTitleOnce(key, a, async () => {
        await renameGlobalConversation(key, "Research chat QA");
        return "Late title";
      });
      await generateConversationTitleOnce(key, a, async () => {
        throw Error("duplicate title request");
      });
      const search = (current: number) =>
        searchMentionSources("chat", library(), current, 0, "Research chat QA");
      assert.isEmpty(await search(key));
      const [source] = await search(0);
      assert.equal(source.title, "Research chat QA");
      const snapshot = await snapshotMention(source, "selection", 1000);
      assert.include(snapshot.text, "user: Explain selection.");
      assert.include(snapshot.text, "assistant: Selected answer.");
      await updateMessageNode(key, a, { text: "Changed answer." });
      assert.include(
        (await snapshotMention(source, "", 1000)).text,
        "Changed answer.",
      );
      assert.include(snapshot.text, "Selected answer.");
      await deleteGlobalConversation(key);
      assert.isUndefined(await findMentionChat(source));
      assert.include(snapshot.text, "Selected answer.");
    } finally {
      await deleteGlobalConversation(key);
    }
  });

  it("selects a history reference from the actual library composer and removes its chip", async function () {
    this.timeout(12000);
    const win = Zotero.getMainWindow();
    win.Zotero_Tabs.select("zotero-pane");
    if (win.ZoteroPane.collectionsView)
      await win.ZoteroPane.collectionsView.selectLibrary(library());
    const waitFor = async <T>(read: () => T | null | undefined) => {
      for (let i = 0; i < 80; i++) {
        const value = read();
        if (value) return value;
        await Zotero.Promise.delay(50);
      }
      throw new Error("Composer control did not appear: " + String(read));
    };
    const key = await createGlobalConversation(library());
    const consumer = await createGlobalConversation(library());
    try {
      await appendMessageNode(
        key,
        { role: "user", text: "Compare sources", timestamp: Date.now() },
        null,
      );
      await renameGlobalConversation(key, "Composer reference QA");
      const doc = win.document;
      const launch = doc.getElementById(
        "llm-library-standalone-sidenav-btn",
      ) as HTMLElement | null;
      launch?.click();
      const input = await waitFor(() =>
        doc.querySelector<HTMLTextAreaElement>(
          "#llm-library-panel-host #llm-input",
        ),
      );
      const host = input.closest("#llm-library-panel-host")!;
      const enter = () =>
        input.dispatchEvent(
          new win.KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
      input.value = "@Composer";
      input.setSelectionRange(input.value.length, input.value.length);
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
      await waitFor(() =>
        Array.from(host.querySelectorAll(".llm-paper-picker-item")).find((el) =>
          el.textContent?.includes("Composer reference QA"),
        ),
      );
      const filters = host.querySelectorAll<HTMLButtonElement>(
        ".llm-mention-filter",
      );
      assert.lengthOf(filters, 4);
      filters[1].click();
      await waitFor(() =>
        host.querySelector(
          '.llm-mention-filter:nth-child(2)[aria-pressed="true"]',
        ),
      );
      enter();
      const chip = await waitFor(() =>
        host.querySelector<HTMLButtonElement>(".llm-mention-chip"),
      );
      assert.include(chip.textContent, "Composer reference QA");
      assert.equal(input.value, "");
      chip.click();
      assert.isNull(host.querySelector(".llm-mention-chip"));
      input.value = "author@example.org";
      input.setSelectionRange(input.value.length, input.value.length);
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
      assert.equal(
        host.querySelector<HTMLElement>("#llm-paper-picker")?.style.display,
        "none",
      );
      input.value = "";
      const [source] = await searchMentionSources(
        "chat",
        library(),
        consumer,
        0,
        "Composer reference QA",
      );
      const snapshot = await snapshotMention(source, "comparison", 1000);
      await appendMessageNode(
        consumer,
        {
          role: "user",
          text: "Compare these sources",
          timestamp: Date.now(),
          contextRefs: { mentions: [snapshot] },
        },
        null,
      );
      host.dispatchEvent(
        new win.CustomEvent("aidea-open-source-chat", {
          detail: { key: consumer, libraryID: library(), paper: false },
        }),
      );
      const link = await waitFor(() =>
        host.querySelector<HTMLButtonElement>(".llm-mention-snapshot button"),
      );
      link.click();
      await waitFor(
        () =>
          host.querySelector<HTMLElement>("#llm-main")?.dataset.itemId ===
          String(key),
      );
      assert.isTrue(!!(await findMentionChat(source)));
    } finally {
      await deleteGlobalConversation(consumer);
      await deleteGlobalConversation(key);
    }
  });

  it("finds and reads standalone and child notes from the active library", async function () {
    const paper = new Zotero.Item("journalArticle");
    paper.setField("title", "Reference parent QA");
    await paper.saveTx();
    const notes: Zotero.Item[] = [];
    try {
      for (const parent of [null, paper]) {
        const note = new Zotero.Item("note");
        if (parent) note.parentID = parent.id;
        note.setNote(
          "<p>Reference note QA</p><p>Preserved <strong>markup text</strong>.</p>",
        );
        await note.saveTx();
        notes.push(note);
      }
      const candidates = await searchMentionSources(
        "note",
        library(),
        0,
        paper.id,
        "Reference note QA",
      );
      for (const note of notes) {
        const source = candidates.find((s) => s.key === note.key)!;
        assert.exists(source);
        assert.equal(source.related, !!note.parentID);
        const snapshot = await snapshotMention(source, "", 1000);
        assert.include(snapshot.text, "Preserved markup text.");
        assert.notInclude(snapshot.text, "<strong>");
      }
    } finally {
      for (const note of notes) await note.eraseTx();
      await paper.eraseTx();
    }
  });
});
