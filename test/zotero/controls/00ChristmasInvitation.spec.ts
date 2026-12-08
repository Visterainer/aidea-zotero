import { assert } from "chai";
import { config } from "../../../package.json";
import { christmasRibbon } from "../../../src/modules/contextPanel/skins/christmas";
import { applyCurrentThemeToAllSurfaces } from "../../../src/modules/contextPanel/theme";

describe("Christmas invitation", function () {
  const seen = config.prefsPrefix + ".christmas2026.offerAnswered";
  const theme = config.prefsPrefix + ".composerTheme";
  const active = () =>
    Zotero.getMainWindow().document.querySelector<HTMLDialogElement>(
      "#aidea-christmas-invitation[open]",
    );

  it("offers Velvet Ribbon on first launch and switches only after acceptance", async function () {
    this.timeout(10000);
    const before = Zotero.Prefs.get(theme, true);
    for (let i = 0; i < 100 && !active(); i++) await Zotero.Promise.delay(40);
    const dialog = active()!;
    assert.exists(dialog);
    assert.equal(dialog.querySelector("h2")!.textContent, "Merry Christmas");
    for (const button of dialog.querySelectorAll(".aidea-christmas-actions button")) {
      const range = dialog.ownerDocument!.createRange();
      range.selectNodeContents(button);
      const text = range.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      assert.closeTo((text.top + text.bottom) / 2, (box.top + box.bottom) / 2, 2);
      assert.isAtLeast(text.top - box.top, 2);
      assert.isAtLeast(box.bottom - text.bottom, 2);
    }
    assert.isNotTrue(Zotero.Prefs.get(seen, true));
    assert.equal(Zotero.Prefs.get(theme, true), before);
    try {
      dialog.querySelector<HTMLButtonElement>(".primary")!.click();
      assert.isNull(active());
      assert.isTrue(Zotero.Prefs.get(seen, true));
      assert.equal(Zotero.Prefs.get(theme, true), christmasRibbon.id);
    } finally {
      if (typeof before === "string") Zotero.Prefs.set(theme, before, true);
      else Zotero.Prefs.clear(theme, true);
      applyCurrentThemeToAllSurfaces();
    }
  });

  it("honors Not now, Close and Escape and releases unanswered prompts on teardown", function () {
    const win = Zotero.getMainWindow();
    const before = Zotero.Prefs.get(theme, true);
    const offer = () =>
      christmasRibbon.offer!(win, () => assert.fail("unexpected switch"));
    try {
      for (const action of ["later", "close", "cancel"]) {
        Zotero.Prefs.clear(seen, true);
        assert.isTrue(offer());
        const dialog = active()!;
        assert.isTrue(offer());
        assert.strictEqual(active(), dialog);
        if (action === "cancel")
          dialog.dispatchEvent(new win.Event("cancel", { cancelable: true }));
        else
          dialog
            .querySelector<HTMLButtonElement>(
              action === "close" ? ".close" : "[autofocus]",
            )!
            .click();
        assert.isNull(active());
        assert.isTrue(Zotero.Prefs.get(seen, true));
        assert.isFalse(offer());
        assert.equal(Zotero.Prefs.get(theme, true), before);
      }
      Zotero.Prefs.clear(seen, true);
      offer();
      christmasRibbon.closeOffer!(win);
      assert.isNull(active());
      assert.isNotTrue(Zotero.Prefs.get(seen, true));
      assert.isTrue(offer());
    } finally {
      christmasRibbon.closeOffer!(win);
      Zotero.Prefs.set(seen, true, true);
    }
  });
});
