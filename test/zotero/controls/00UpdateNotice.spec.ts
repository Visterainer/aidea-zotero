import { assert } from "chai";
import { config, version } from "../../../package.json";
import { getPanelLang } from "../../../src/modules/contextPanel/i18n";
import { UI_LANGUAGE_OPTIONS } from "../../../src/modules/contextPanel/languages";
import {
  closeUpdateNotice,
  maybeShowUpdateNotice,
  NOTICE_ID,
} from "../../../src/modules/updateNotice";
import { UPDATE_NOTICE_COPY } from "../../../src/modules/updateNoticeCopy";

const themeKey = config.prefsPrefix + ".composerTheme";
const seenKey = config.prefsPrefix + ".updateNoticeSeen";
const languageKey = config.prefsPrefix + ".uiLanguage";

describe("translation and privacy update notice", function () {
  this.timeout(15000);
  const ribbon = "skin:christmas-ribbon";
  const previousNotice = "v4.3.0-velvet-ribbon-v1";
  const win = () => Zotero.getMainWindow();
  const active = () =>
    win().document.querySelector<HTMLDialogElement>(
      "dialog#aidea-update-notice[open]",
    );
  const show = () => {
    maybeShowUpdateNotice(win());
    const dialog = active();
    assert.exists(dialog);
    return dialog!;
  };
  const click = (dialog: HTMLDialogElement, name: "confirm" | "close") =>
    dialog.querySelector<HTMLButtonElement>(`#aidea-update-${name}`)!.click();
  const waitForStyle = async (dialog: HTMLDialogElement) => {
    for (let i = 0; i < 60; i++) {
      if (win().getComputedStyle(dialog).display === "flex") return;
      await Zotero.Promise.delay(20);
    }
    assert.fail("packaged updateNotice.css did not load");
  };
  const checkLayout = (dialog: HTMLDialogElement) => {
    const bounds = dialog.getBoundingClientRect();
    const content = dialog.querySelector<HTMLElement>(".notice-content")!;
    assert.isAtMost(dialog.scrollWidth, dialog.clientWidth + 1);
    assert.isAtMost(content.scrollWidth, content.clientWidth + 1);
    assert.isAbove(content.clientHeight, 0);
    for (const button of dialog.querySelectorAll("button")) {
      const box = button.getBoundingClientRect();
      assert.isAtLeast(
        box.height,
        button.id === "aidea-update-close" ? 32 : 40,
        button.id,
      );
      assert.isAtLeast(box.left, bounds.left - 1);
      assert.isAtMost(box.right, bounds.right + 1);
      assert.isAtLeast(box.top, bounds.top - 1);
      assert.isAtMost(box.bottom, bounds.bottom + 1);
    }
  };
  let originalTheme: unknown;
  let originalLanguage: unknown;

  beforeEach(function () {
    originalTheme = Zotero.Prefs.get(themeKey, true);
    originalLanguage = Zotero.Prefs.get(languageKey, true);
  });

  afterEach(function () {
    closeUpdateNotice(win());
    // The startup dialog belongs to the installed add-on's module instance.
    active()?.querySelector<HTMLButtonElement>("#aidea-update-close")?.click();
    for (const [key, value] of [
      [themeKey, originalTheme],
      [languageKey, originalLanguage],
    ] as const) {
      if (typeof value === "string") Zotero.Prefs.set(key, value, true);
      else Zotero.Prefs.clear(key, true);
    }
    Zotero.Prefs.set(seenKey, NOTICE_ID, true);
  });

  it("opens the installed XPI notice on first startup and remembers confirmation", async function () {
    for (let i = 0; i < 100 && !active(); i++) await Zotero.Promise.delay(40);
    const dialog = active()!;
    assert.exists(dialog, "the installed plugin opens the notice itself");
    await waitForStyle(dialog);
    const copy = UPDATE_NOTICE_COPY[getPanelLang()];
    assert.equal(
      dialog.querySelector("#aidea-update-title")!.textContent,
      `AIdea v${version} · ${copy.subject}`,
    );
    assert.equal(
      dialog.querySelector("#aidea-update-lead")!.textContent,
      copy.lead,
    );
    assert.equal(
      dialog.querySelector("#aidea-update-restart")!.textContent,
      copy.restart,
    );
    assert.equal(
      dialog.getAttribute("aria-describedby"),
      "aidea-update-lead aidea-update-restart",
    );
    assert.isNull(dialog.querySelector("input, .notice-skin, img"));
    assert.sameMembers(
      Array.from(dialog.querySelectorAll("button"), (button) => button.id),
      ["aidea-update-confirm", "aidea-update-close"],
    );
    assert.equal(
      dialog.querySelector("#aidea-update-confirm")!.textContent,
      copy.confirm,
    );
    assert.notEqual(Zotero.Prefs.get(seenKey, true), NOTICE_ID);
    checkLayout(dialog);
    click(dialog, "confirm");
    assert.isNull(active());
    assert.strictEqual(Zotero.Prefs.get(themeKey, true), originalTheme);
    assert.equal(Zotero.Prefs.get(seenKey, true), NOTICE_ID);
    // The test bundle has independent module state from the installed add-on.
    maybeShowUpdateNotice(win());
    assert.isNull(active(), "the saved notice suppresses subsequent startups");
  });

  it("does not change an existing default, custom or holiday theme on upgrade", function () {
    for (const theme of ["default", "blue-porcelain", "custom:local", ribbon]) {
      Zotero.Prefs.set(seenKey, previousNotice, true);
      Zotero.Prefs.set(themeKey, theme, true);
      const dialog = show();
      assert.strictEqual(show(), dialog);
      click(dialog, "confirm");
      assert.equal(Zotero.Prefs.get(themeKey, true), theme);
      assert.equal(Zotero.Prefs.get(seenKey, true), NOTICE_ID);
      maybeShowUpdateNotice(win());
      assert.isNull(active());
    }
  });

  it("marks close and Escape as read but keeps an unanswered notice after teardown", function () {
    Zotero.Prefs.set(themeKey, ribbon, true);
    for (const action of ["close", "cancel"]) {
      Zotero.Prefs.set(seenKey, previousNotice, true);
      const dialog = show();
      if (action === "cancel")
        dialog.dispatchEvent(new (win().Event)("cancel", { cancelable: true }));
      else click(dialog, "close");
      assert.isNull(active());
      assert.equal(Zotero.Prefs.get(themeKey, true), ribbon);
      assert.equal(Zotero.Prefs.get(seenKey, true), NOTICE_ID);
    }
    Zotero.Prefs.set(seenKey, previousNotice, true);
    const first = show();
    closeUpdateNotice(win());
    assert.isNull(active());
    assert.equal(Zotero.Prefs.get(seenKey, true), previousNotice);
    assert.notStrictEqual(show(), first);
  });

  it("lays out every language in a compact window and keeps controls accessible", async function () {
    for (const { uiCode, dir } of UI_LANGUAGE_OPTIONS) {
      Zotero.Prefs.set(seenKey, previousNotice, true);
      Zotero.Prefs.set(languageKey, uiCode, true);
      const dialog = show();
      const copy = UPDATE_NOTICE_COPY[uiCode];
      await waitForStyle(dialog);
      assert.equal(dialog.lang, uiCode);
      assert.equal(dialog.dir, dir);
      assert.equal(
        dialog.querySelector("#aidea-update-title bdi")!.textContent,
        `AIdea v${version}`,
      );
      assert.equal(
        dialog.querySelector("#aidea-update-close")!.getAttribute("aria-label"),
        copy.close,
      );
      const rows = dialog.querySelectorAll(".notice-changes p");
      assert.lengthOf(rows, 4);
      for (const [i, item] of copy.items.entries()) {
        assert.include(
          rows[i].querySelector("strong")!.textContent,
          item.label,
          uiCode,
        );
        assert.include(rows[i].textContent, item.text, uiCode);
      }
      checkLayout(dialog);
      dialog.style.width = "300px";
      dialog.style.maxHeight = "305px";
      checkLayout(dialog);
      if (dir === "rtl") {
        const actions = dialog.querySelectorAll(".notice-changes bdi");
        assert.deepEqual(
          Array.from(actions, (action) => action.textContent),
          ["Retry save", "Retry local save"],
        );
        for (const action of actions) {
          assert.equal(action.getAttribute("dir"), "ltr");
          assert.lengthOf(action.getClientRects(), 1, uiCode);
        }
      }
      const content = dialog.querySelector<HTMLElement>(".notice-content")!;
      content.scrollTop = content.scrollHeight;
      const note = dialog
        .querySelector<HTMLElement>("#aidea-update-restart")!
        .getBoundingClientRect();
      assert.isAtMost(
        note.bottom,
        content.getBoundingClientRect().bottom + 1,
        uiCode,
      );
      assert.isAbove(note.height, 0);
      click(dialog, "confirm");
    }
  });
});
