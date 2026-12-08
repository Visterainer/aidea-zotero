import { assert } from "chai";
import { config } from "../../../package.json";
import { CHRISTMAS_NOTICE_COPY } from "../../../src/modules/christmasNoticeCopy";
import { getPanelLang } from "../../../src/modules/contextPanel/i18n";
import { applyCurrentThemeToAllSurfaces } from "../../../src/modules/contextPanel/theme";
import {
  closeUpdateNotice,
  maybeShowUpdateNotice,
  NOTICE_ID,
} from "../../../src/modules/updateNotice";

const themeKey = config.prefsPrefix + ".composerTheme";
const seenKey = config.prefsPrefix + ".updateNoticeSeen";

describe("Christmas update notice", function () {
  const ribbon = "skin:christmas-ribbon";
  const previousNotice = "v4.2.0-chat-citations-v1";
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
  const checkbox = (dialog: HTMLDialogElement) =>
    dialog.querySelector<HTMLInputElement>("#aidea-update-skin")!;
  const confirm = (dialog: HTMLDialogElement) =>
    dialog.querySelector<HTMLButtonElement>("#aidea-update-confirm")!.click();

  let originalTheme: unknown;

  beforeEach(function () {
    originalTheme = Zotero.Prefs.get(themeKey, true);
  });

  afterEach(function () {
    closeUpdateNotice(win());
    if (typeof originalTheme === "string")
      Zotero.Prefs.set(themeKey, originalTheme, true);
    else Zotero.Prefs.clear(themeKey, true);
    applyCurrentThemeToAllSurfaces();
    Zotero.Prefs.set(seenKey, NOTICE_ID, true);
  });

  it("shows one localized, default-on gift notice on actual plugin startup and applies it only on confirmation", async function () {
    this.timeout(10000);
    for (let i = 0; i < 100 && !active(); i++) await Zotero.Promise.delay(40);
    const dialog = active()!;
    assert.exists(dialog, "the installed plugin opens the notice itself");
    assert.isNull(win().document.querySelector("#aidea-christmas-invitation"));
    assert.equal(
      dialog.querySelector("#aidea-update-title")!.textContent,
      "AIdea v4.3.0",
    );
    const copy = CHRISTMAS_NOTICE_COPY[getPanelLang()];
    assert.equal(
      dialog.querySelector("#aidea-update-wish")!.textContent,
      copy.greeting,
    );
    const greeting = dialog.querySelector("#aidea-update-greeting")!;
    const restart = dialog.querySelector<HTMLElement>("#aidea-update-restart")!;
    assert.equal(restart.textContent, copy.restart);
    assert.isAbove(restart.getBoundingClientRect().height, 0);
    assert.include(
      dialog.getAttribute("aria-describedby")!.split(" "),
      restart.id,
    );
    assert.include(greeting.textContent, "🎄");
    assert.include(greeting.textContent, "🎁");
    const gift = dialog.querySelector<HTMLImageElement>(
      'img[src="chrome://aidea/content/themes/christmas/progress-gift.svg"]',
    )!;
    assert.exists(gift);
    for (let i = 0; i < 60 && !gift.naturalWidth; i++)
      await Zotero.Promise.delay(20);
    assert.isAbove(gift.naturalWidth, 0, "the packaged gift image loads");
    const buttons = Array.from(dialog.querySelectorAll("button"));
    assert.sameMembers(
      buttons.map((button) => button.id),
      ["aidea-update-confirm", "aidea-update-close"],
    );
    assert.equal(
      dialog.querySelector("#aidea-update-confirm")!.textContent,
      copy.confirm,
    );
    assert.isTrue(checkbox(dialog).checked);
    assert.notEqual(Zotero.Prefs.get(seenKey, true), NOTICE_ID);
    assert.notEqual(Zotero.Prefs.get(themeKey, true), ribbon);

    dialog.style.width = "300px";
    const bounds = dialog.getBoundingClientRect();
    assert.isAtMost(bounds.width, 301, "the notice can fit a compact window");
    assert.isAtMost(dialog.scrollWidth, dialog.clientWidth + 1);
    for (const button of buttons) {
      const box = button.getBoundingClientRect();
      assert.isAbove(box.height, 0);
      assert.isAtLeast(box.left, bounds.left - 1);
      assert.isAtMost(box.right, bounds.right + 1);
    }

    confirm(dialog);
    assert.isNull(active());
    assert.equal(Zotero.Prefs.get(themeKey, true), ribbon);
    assert.equal(Zotero.Prefs.get(seenKey, true), NOTICE_ID);
    // The test bundle has independent module state from the installed add-on.
    maybeShowUpdateNotice(win());
    assert.isNull(
      active(),
      "the persisted version suppresses the next startup",
    );
  });

  it("keeps the existing theme on opt-out and turns off an already active ribbon on request", function () {
    for (const theme of ["blue-porcelain", ribbon]) {
      Zotero.Prefs.set(seenKey, previousNotice, true);
      Zotero.Prefs.set(themeKey, theme, true);
      const dialog = show();
      assert.isTrue(checkbox(dialog).checked);
      checkbox(dialog).click();
      assert.equal(Zotero.Prefs.get(themeKey, true), theme);
      confirm(dialog);
      assert.isNull(active());
      assert.equal(
        Zotero.Prefs.get(themeKey, true),
        theme === ribbon ? "default" : theme,
      );
      assert.equal(Zotero.Prefs.get(seenKey, true), NOTICE_ID);
    }
  });

  it("discards pending choices on close or Escape and preserves an unanswered notice on window teardown", function () {
    Zotero.Prefs.set(themeKey, "blue-porcelain", true);
    for (const action of ["close", "cancel"]) {
      Zotero.Prefs.set(seenKey, previousNotice, true);
      const dialog = show();
      assert.strictEqual(
        show(),
        dialog,
        "a second call reuses the open notice",
      );
      if (action === "cancel")
        dialog.dispatchEvent(new (win().Event)("cancel", { cancelable: true }));
      else
        dialog.querySelector<HTMLButtonElement>("#aidea-update-close")!.click();
      assert.isNull(active());
      assert.equal(Zotero.Prefs.get(themeKey, true), "blue-porcelain");
      assert.equal(Zotero.Prefs.get(seenKey, true), NOTICE_ID);
    }
    Zotero.Prefs.set(seenKey, previousNotice, true);
    const first = show();
    closeUpdateNotice(win());
    assert.isNull(active());
    assert.equal(Zotero.Prefs.get(seenKey, true), previousNotice);
    assert.notStrictEqual(show(), first);
  });
});
