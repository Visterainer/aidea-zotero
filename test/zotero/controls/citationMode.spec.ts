import { assert } from "chai";
import { config } from "../../../package.json";
import {
  appendMessageNode,
  createGlobalConversation,
  deleteGlobalConversation,
  getConversationCitationsEnabled,
} from "../../../src/utils/chatStore";

// The live plugin caches visited chats. Keep their keys allocated until every
// suite finishes so unrelated fixtures cannot reuse a cached key.
const fixtureKeys: number[] = [];

// eslint-disable-next-line mocha/no-top-level-hooks -- Release shared chat keys after all suites.
after(async function () {
  for (const key of fixtureKeys) await deleteGlobalConversation(key);
});

describe("citation mode in the Zotero composer", function () {
  it("keeps historical markers visible and initializes reused drafts from settings", async function () {
    this.timeout(15000);
    const win = Zotero.getMainWindow();
    const doc = win.document;
    const libraryID = Zotero.Libraries.userLibraryID;
    const pref = `${config.prefsPrefix}.defaultCitationsEnabled`;
    const original = Zotero.Prefs.get(pref, true);
    const waitFor = async (condition: () => boolean, message: string) => {
      for (let i = 0; i < 100; i++) {
        if (condition()) return;
        await Zotero.Promise.delay(30);
      }
      assert.fail(message);
    };
    win.Zotero_Tabs.select("zotero-pane");
    if (win.ZoteroPane.collectionsView)
      await win.ZoteroPane.collectionsView.selectLibrary(libraryID);
    const selector = "#llm-library-panel-host #llm-input";
    if (!doc.querySelector(selector))
      (
        doc.getElementById("llm-library-standalone-sidenav-btn") as HTMLElement
      )?.click();
    await waitFor(
      () => Boolean(doc.querySelector(selector)),
      "library composer",
    );
    const host = doc
      .querySelector(selector)!
      .closest("#llm-library-panel-host")!;
    const toggle = () =>
      host.querySelector<HTMLButtonElement>("#llm-citation-toggle")!;
    const current = () =>
      host.querySelector<HTMLElement>("#llm-main")!.dataset.itemId;
    const modeIs = (enabled: boolean) =>
      !toggle().disabled &&
      toggle().getAttribute("aria-pressed") === String(enabled);
    const open = (key: number) =>
      host.dispatchEvent(
        new win.CustomEvent("aidea-open-source-chat", {
          detail: { key, libraryID, paper: false },
        }),
      );
    await waitFor(
      () => Number(current()) > 0 && !toggle().disabled,
      "initial chat",
    );
    const initialKey = Number(current());
    Zotero.Prefs.set(pref, true, true);
    const key = await createGlobalConversation(libraryID);
    const draft = await createGlobalConversation(libraryID);
    fixtureKeys.push(key, draft);
    try {
      const parent = await appendMessageNode(
        key,
        { role: "user", text: "Question", timestamp: 1 },
        null,
      );
      await appendMessageNode(
        key,
        {
          role: "assistant",
          text: "Result [[cite:qa]]",
          timestamp: 2,
          contextRefs: {
            citations: [
              { id: "qa", itemId: 0, text: "Evidence", title: "QA paper" },
            ],
          },
        },
        parent,
      );
      open(key);
      await waitFor(
        () =>
          current() === String(key) &&
          modeIs(true) &&
          !!host.querySelector(".llm-citation-marker"),
        "cited answer",
      );
      toggle().click();
      await waitFor(() => modeIs(false), "switch off for later replies");
      assert.isFalse(await getConversationCitationsEnabled(key));
      const marker = host.querySelector<HTMLElement>(".llm-citation-marker")!;
      assert.include(marker.textContent, "QA paper");
      assert.notEqual(win.getComputedStyle(marker).display, "none");

      open(draft);
      await waitFor(
        () => current() === String(draft) && modeIs(true),
        "independent draft",
      );
      Zotero.Prefs.set(pref, false, true);
      host.querySelector<HTMLButtonElement>("#llm-history-new")!.click();
      await waitFor(
        () => current() === String(draft) && modeIs(false),
        "reuse with new default",
      );
      toggle().click();
      await waitFor(() => modeIs(true), "switch on within draft");
      assert.isFalse(Boolean(Zotero.Prefs.get(pref, true)));
      open(key);
      await waitFor(
        () => current() === String(key) && modeIs(false),
        "restore first chat mode",
      );
    } finally {
      Zotero.Prefs.set(pref, original !== false, true);
      open(initialKey);
      await waitFor(
        () => current() === String(initialKey) && !toggle().disabled,
        "original chat",
      );
    }
  });
});
