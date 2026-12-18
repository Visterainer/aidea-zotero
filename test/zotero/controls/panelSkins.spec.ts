import { assert } from "chai";
import { buildUI } from "../../../src/modules/contextPanel/buildUI";
import { disposePanelHostRuntime } from "../../../src/modules/contextPanel/heightSync";
import { positionFloatingMenu } from "../../../src/modules/contextPanel/setupHandlers/controllers/menuController";
import {
  applyComposerThemeToRoot,
  applyPluginThemeStateToDocument,
  normalizeComposerThemeSelection,
  readCurrentPluginThemeState,
  resolvePluginThemeState,
} from "../../../src/modules/contextPanel/theme";
import { createElement } from "../../../src/utils/domHelpers";

describe("seasonal panel skins", function () {
  it("retires an unregistered skin to the default theme", function () {
    assert.equal(normalizeComposerThemeSelection("skin:retired"), "default");
  });

  it("hides the Christmas progress label when execution folds and restores the latest value", async function () {
    const win = Zotero.getMainWindow();
    const host = createElement(win.document, "div");
    win.document.documentElement.append(host);
    let originalTab: string | undefined;
    try {
      buildUI(host);
      const root = host.querySelector<HTMLElement>("#llm-main")!;
      originalTab = root.dataset.activeTab;
      root.querySelector<HTMLElement>("#llm-tab-btn-translate")!.click();
      const toggle = root.querySelector<HTMLElement>(
        "#llm-tr-sec-exec-toggle",
      )!;
      const body = root.querySelector<HTMLElement>("#llm-tr-sec-exec-body")!;
      const bar = body.querySelector<HTMLElement>(".llm-tr-progress-bar")!;
      const label = () => win.getComputedStyle(toggle, "::after").content;

      applyComposerThemeToRoot(root, "default");
      toggle.click();
      const separator = label();
      assert.equal(separator, '""');

      applyComposerThemeToRoot(root, "skin:christmas-ribbon");
      toggle.click();
      for (let i = 0; label() === separator && i < 75; i++) {
        await Zotero.Promise.delay(20);
      }
      assert.notEqual(label(), separator);
      toggle.click();
      assert.equal(toggle.getAttribute("aria-expanded"), "false");
      assert.equal(win.getComputedStyle(body).display, "none");
      assert.equal(label(), separator);

      const latest = "64% | Page 7/11";
      bar.setAttribute("aria-valuenow", "64");
      bar.setAttribute("aria-valuetext", latest);
      await Zotero.Promise.delay(0);
      assert.equal(label(), separator);
      toggle.click();
      await Zotero.Promise.delay(0);
      assert.equal(toggle.getAttribute("aria-expanded"), "true");
      assert.notEqual(win.getComputedStyle(body).display, "none");
      assert.notEqual(label(), separator);
      assert.equal(toggle.dataset.aideaProgressLabel, latest);
    } finally {
      if (originalTab)
        host.querySelector<HTMLElement>(`#llm-tab-btn-${originalTab}`)?.click();
      disposePanelHostRuntime(host);
      host.remove();
    }
  });

  it("switches the installed library panel from its theme picker and restores the draft", async function () {
    this.timeout(12000);
    const win = Zotero.getMainWindow();
    const doc = win.document;
    const waitFor = async (
      query: () => boolean,
      description = "the library panel",
    ) => {
      for (let i = 0; i < 120; i++) {
        if (query()) return;
        await Zotero.Promise.delay(30);
      }
      assert.fail(`Timed out waiting for ${description}`);
    };
    win.Zotero_Tabs.select("zotero-pane");
    const panel = () =>
      doc.querySelector<HTMLElement>("#llm-library-panel-host #llm-main");
    if (!panel())
      (
        doc.getElementById("llm-library-standalone-sidenav-btn") as HTMLElement
      )?.click();
    await waitFor(() => !!panel());
    const root = panel()!;
    const original = root.dataset.composerTheme!;
    const tab = root.dataset.activeTab;
    const draft = root.querySelector<HTMLTextAreaElement>("#llm-input")!;
    const originalText = draft.value;
    const choose = (id: string) =>
      root
        .querySelector<HTMLElement>(
          `.llm-basic-theme-dropdown .llm-tr-dropdown-item[data-value="${id}"]`,
        )
        ?.click();
    root.querySelector<HTMLElement>("#llm-tab-btn-setting")!.click();
    try {
      await waitFor(
        () =>
          !!root.querySelector(
            '.llm-basic-theme-dropdown [data-value="skin:christmas-ribbon"]',
          ),
      );
      assert.lengthOf(
        root.querySelectorAll(
          '.llm-basic-theme-dropdown .llm-tr-dropdown-item[data-value^="skin:"]',
        ),
        1,
      );
      draft.value = "winter";
      choose("skin:christmas-ribbon");
      const snow = root.querySelector<HTMLCanvasElement>("canvas.aidea-snow")!;
      assert.exists(snow);
      assert.strictEqual(snow.parentElement, root);
      assert.equal(snow.getAttribute("aria-hidden"), "true");
      const header = root.querySelector<HTMLElement>(".llm-header-top")!;
      await waitFor(
        () =>
          win.getComputedStyle(header).backgroundColor === "rgb(36, 83, 62)",
      );
      assert.equal(win.getComputedStyle(snow).pointerEvents, "none");
      for (const tabId of ["translate", "discussion"]) {
        root.querySelector<HTMLElement>(`#llm-tab-btn-${tabId}`)!.click();
        assert.equal(root.dataset.activeTab, tabId);
        assert.lengthOf(root.querySelectorAll(".aidea-snow"), 1);
        assert.strictEqual(root.querySelector(".aidea-snow"), snow);
      }
      assert.equal(win.getComputedStyle(draft).backgroundImage, "none");
      assert.equal(win.getComputedStyle(draft).fontStyle, "normal");
      choose("default");
      assert.isNull(
        root.querySelector(
          ".aidea-snow, .aidea-snowball, link[rel=stylesheet]",
        ),
      );
      assert.equal(draft.value, "winter");
    } finally {
      choose(original);
      draft.value = originalText;
      root.querySelector<HTMLElement>(`#llm-tab-btn-${tab}`)?.click();
    }
  });

  it("keeps toolbar menu options above the Christmas composer", async function () {
    const win = Zotero.getMainWindow();
    const doc = win.document;
    const stage = createElement(doc, "dialog");
    stage.style.cssText =
      "position:fixed;inset:auto auto 0 0;width:min(640px,95vw);height:min(600px,90vh);margin:0;padding:0;border:0";
    const host = createElement(doc, "div");
    host.style.height = "100%";
    stage.append(host);
    doc.documentElement.append(stage);
    stage.showModal();
    try {
      buildUI(host);
      const root = host.querySelector<HTMLElement>("#llm-main")!;
      root.querySelector<HTMLElement>("#llm-tab-btn-discussion")!.click();
      applyComposerThemeToRoot(root, "skin:christmas-ribbon");
      const actions = root.querySelector<HTMLElement>(".llm-actions")!;
      for (
        let i = 0;
        i < 75 && win.getComputedStyle(actions).position !== "relative";
        i++
      )
        await Zotero.Promise.delay(20);
      assert.equal(win.getComputedStyle(actions).position, "relative");
      const input = root.querySelector("#llm-input")!.getBoundingClientRect();
      for (const id of ["model", "reasoning", "web-access"]) {
        const toggle = root.querySelector<HTMLButtonElement>(
          `#llm-${id}-toggle`,
        )!;
        const menu = root.querySelector<HTMLDivElement>(`#llm-${id}-menu`)!;
        const option = createElement(doc, "button", "llm-response-menu-item", {
          textContent: id,
        });
        menu.append(option);
        positionFloatingMenu(root, menu, toggle);
        const rect = option.getBoundingClientRect();
        const x =
          (Math.max(input.left, rect.left) +
            Math.min(input.right, rect.right)) /
          2;
        const y = (rect.top + rect.bottom) / 2;
        assert.isTrue(
          x > input.left &&
            x < input.right &&
            y > input.top &&
            y < input.bottom,
          `${id} overlaps the text area`,
        );
        assert.strictEqual(
          doc.elementFromPoint(x, y),
          option,
          `${id} option receives pointer events`,
        );
        menu.style.display = "none";
      }
    } finally {
      disposePanelHostRuntime(host);
      stage.close();
      stage.remove();
    }
  });

  it("clips discussion snow at the composer and fills the other tabs", async function () {
    this.timeout(10000);
    const win = Zotero.getMainWindow();
    const doc = win.document;
    const stage = createElement(doc, "dialog");
    stage.style.cssText =
      "position:fixed;inset:0;width:min(400px,90vw);height:min(550px,85vh);margin:auto;padding:0;border:0";
    const host = createElement(doc, "div");
    host.style.height = "100%";
    stage.append(host);
    doc.documentElement.append(stage);
    stage.showModal();
    try {
      buildUI(host);
      const root = host.querySelector<HTMLElement>("#llm-main")!;
      applyComposerThemeToRoot(root, "skin:christmas-ribbon");
      const snow = root.querySelector<HTMLCanvasElement>(
        ":scope > canvas.aidea-snow",
      )!;
      assert.exists(snow);
      for (
        let i = 0;
        i < 50 && win.getComputedStyle(snow).position !== "absolute";
        i++
      )
        await Zotero.Promise.delay(20);
      assert.equal(win.getComputedStyle(snow).pointerEvents, "none");
      const logo = root.querySelector<HTMLElement>(".llm-header-icon")!;
      if (logo.getAttribute("aria-pressed") === "false") logo.click();
      const ctx = snow.getContext("2d")!;
      const composer = root.querySelector<HTMLElement>(".llm-input-section")!;
      const shortcutRow = root.querySelector<HTMLElement>(
        ".llm-shortcuts-header",
      )!;
      const afterPaint = () =>
        new Promise<void>((resolve) => {
          win.requestAnimationFrame(() =>
            win.requestAnimationFrame(() => resolve()),
          );
        });
      const composerRow = () => {
        const box = snow.getBoundingClientRect();
        return Math.ceil(
          ((composer.getBoundingClientRect().top - box.top) * snow.height) /
            box.height,
        );
      };
      function hasSnow(
        left: number,
        top: number,
        width: number,
        height: number,
      ) {
        const { data } = ctx.getImageData(left, top, width, height);
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] > 0) return true;
        }
        return false;
      }
      async function expectSnowNearEdge(edge: number) {
        // Only sample a narrow strip while waiting for randomly placed flakes.
        const depth = Math.min(edge, Math.ceil(snow.height * 0.07));
        for (let i = 0; i < 24; i++) {
          if (hasSnow(0, edge - depth, snow.width, depth)) return;
          await Zotero.Promise.delay(80);
        }
        assert.fail(`Expected snow just above bitmap row ${edge}`);
      }
      async function checkComposerEdge() {
        await afterPaint();
        const edge = composerRow();
        assert.isAbove(edge, 0);
        assert.isBelow(edge, snow.height - 1);
        await expectSnowNearEdge(edge);
        assert.isFalse(
          hasSnow(0, edge, snow.width, snow.height - edge),
          "every pixel below the input section's top must be clear",
        );
        return edge;
      }
      for (const tabId of [
        "discussion",
        "translate",
        "setting",
        "discussion",
      ]) {
        const button = root.querySelector<HTMLButtonElement>(
          `#llm-tab-btn-${tabId}`,
        )!;
        const { left, top, width, height } = button.getBoundingClientRect();
        const hit = doc
          .elementFromPoint(left + width / 2, top + height / 2)
          ?.closest("button");
        assert.strictEqual(hit, button, `hit testing the ${tabId} tab`);
        hit!.click();
        assert.equal(root.dataset.activeTab, tabId);
        assert.strictEqual(root.querySelector(".aidea-snow"), snow);
        const bounds = snow.getBoundingClientRect();
        assert.isAbove(bounds.height, 0);
        assert.isAbove(bounds.width, 0);
        assert.closeTo(bounds.width, root.clientWidth, 1);
        assert.closeTo(bounds.height, root.clientHeight, 1);
        if (tabId === "discussion") {
          await checkComposerEdge();
        } else {
          await afterPaint();
          await expectSnowNearEdge(snow.height);
        }
        const depth = Math.ceil(snow.height / 6);
        const half = Math.floor(snow.width / 2);
        assert.isTrue(hasSnow(0, 0, half, depth), "snow on the left");
        assert.isTrue(hasSnow(half, 0, half, depth), "snow on the right");
        const before = ctx.getImageData(0, 0, snow.width, depth).data;
        await Zotero.Promise.delay(100);
        const after = ctx.getImageData(0, 0, snow.width, depth).data;
        assert.isTrue(
          after.some((byte, i) => byte !== before[i]),
          `snow advances on the ${tabId} tab`,
        );
      }
      const originalEdge = composerRow();
      shortcutRow.style.minHeight = `${shortcutRow.getBoundingClientRect().height + 68}px`;
      const expandedEdge = await checkComposerEdge();
      assert.isAbove(
        expandedEdge - originalEdge,
        Math.ceil(snow.height * 0.07),
        "expanding the shortcuts exposes a new strip of snow",
      );
      shortcutRow.style.removeProperty("min-height");
      assert.closeTo(await checkComposerEdge(), originalEdge, 1);
    } finally {
      disposePanelHostRuntime(host);
      stage.close();
      stage.remove();
    }
  });

  it("tracks the sent bubble through scrolling, resizing and replacement", async function () {
    this.timeout(8000);
    const win = Zotero.getMainWindow();
    if (win.matchMedia("(prefers-reduced-motion: reduce)")!.matches)
      this.skip();
    const doc = win.document;
    const host = createElement(doc, "div");
    host.style.cssText = "position:fixed;top:0;left:0;width:450px;height:480px";
    doc.documentElement.append(host);
    try {
      buildUI(host);
      const root = host.querySelector<HTMLElement>("#llm-main")!;
      root.querySelector<HTMLElement>("#llm-tab-btn-discussion")!.click();
      applyComposerThemeToRoot(root, "skin:christmas-ribbon");
      const box = root.querySelector<HTMLElement>("#llm-chat-box")!;
      box.style.cssText =
        "position:absolute;inset:0;height:180px;overflow:auto;display:block";
      const row = (id: number) => {
        const wrapper = createElement(doc, "div", "llm-message-wrapper user");
        wrapper.dataset.messageId = String(id);
        const bubble = createElement(doc, "div", "llm-bubble user", {
          textContent: "same text",
        });
        bubble.style.cssText =
          "display:block;width:125px;height:38px;box-sizing:border-box";
        wrapper.append(bubble);
        return wrapper;
      };
      const sent = row(101),
        newer = row(102);
      const spacer = createElement(doc, "div");
      spacer.style.height = "100px";
      const tail = createElement(doc, "div");
      tail.style.height = "220px";
      box.replaceChildren(spacer, sent, newer, tail);
      const fire = (id: number) =>
        box.dispatchEvent(
          new win.CustomEvent("aidea-user-message-rendered", {
            bubbles: true,
            detail: id,
          }),
        );
      // Sending swaps the snowball button for Cancel in the same slot.
      root.querySelector<HTMLElement>("#llm-send")!.style.display = "none";
      root.querySelector<HTMLElement>("#llm-cancel")!.style.display = "";
      await Zotero.Promise.delay(80);
      box.scrollTop = 45;
      fire(999);
      assert.isNull(root.querySelector(".aidea-snowball"));
      fire(101);
      await Zotero.Promise.delay(120);
      assert.exists(root.querySelector(".aidea-snowball:not([hidden])"));
      const moved = row(101);
      const target = moved.firstElementChild as HTMLElement;
      target.style.width = "90px";
      sent.replaceWith(moved);
      root.style.width = "310px";
      box.scrollTop = 85;
      let dot: HTMLElement | null = null;
      for (let i = 0; !dot && i < 75; i++) {
        await Zotero.Promise.delay(20);
        dot = root.querySelector(".aidea-snowburst");
      }
      assert.exists(dot, "impact on the replacement bubble");
      const origin = dot!.parentElement!.getBoundingClientRect();
      const hitX = parseFloat(dot!.style.left) + origin.left;
      const hitY = parseFloat(dot!.style.top) + origin.top;
      const landed = target.getBoundingClientRect();
      assert.closeTo(hitX, landed.right - 22, 1);
      assert.closeTo(hitY, landed.top + landed.height / 2, 1);
      assert.isBelow(hitY, newer.getBoundingClientRect().top);
      await Zotero.Promise.delay(430);
      fire(101);
      await Zotero.Promise.delay(90);
      moved.remove();
      await Zotero.Promise.delay(750);
      assert.isNull(root.querySelector(".aidea-snowball,.aidea-snowburst"));
    } finally {
      disposePanelHostRuntime(host);
      host.remove();
    }
  });

  it("loads Velvet Ribbon, removes effects in cached panels and disposes the host", async function () {
    this.timeout(10000);
    const win = Zotero.getMainWindow();
    const doc = win.document;
    const original = readCurrentPluginThemeState();
    const host = createElement(doc, "div", "", { id: "llm-reader-panel-host" });
    doc.documentElement.append(host);
    try {
      buildUI(host);
      const root = host.querySelector<HTMLElement>("#llm-main")!;
      applyComposerThemeToRoot(root, "default");
      const header = root.querySelector<HTMLElement>(".llm-header-top")!;
      const baseColor = win.getComputedStyle(header).backgroundColor;
      const logo = root.querySelector<HTMLImageElement>(".llm-header-icon")!;
      const role = logo.getAttribute("role");
      const draft = root.querySelector<HTMLTextAreaElement>("#llm-input")!;
      draft.value = "seasonal draft";
      const id = "skin:christmas-ribbon";
      applyComposerThemeToRoot(root, id);
      applyComposerThemeToRoot(root, id);
      assert.lengthOf(root.querySelectorAll(".aidea-snow"), 1);
      assert.lengthOf(root.querySelectorAll("link[rel=stylesheet]"), 1);
      for (
        let i = 0;
        i < 75 && win.getComputedStyle(header).backgroundColor === baseColor;
        i++
      ) {
        await Zotero.Promise.delay(20);
      }
      assert.equal(
        win.getComputedStyle(header).backgroundColor,
        "rgb(36, 83, 62)",
      );
      const before = logo.getAttribute("aria-pressed");
      logo.click();
      assert.equal(
        logo.getAttribute("aria-pressed"),
        String(before !== "true"),
      );
      host.remove();
      applyPluginThemeStateToDocument(doc, resolvePluginThemeState("default"));
      assert.isNull(
        root.querySelector(
          ".aidea-snow, .aidea-snowball, link[rel=stylesheet]",
        ),
      );
      assert.equal(logo.getAttribute("role"), role);
      assert.isFalse(logo.hasAttribute("aria-pressed"));
      doc.documentElement.append(host);
      assert.equal(win.getComputedStyle(header).backgroundColor, baseColor);
      assert.equal(draft.value, "seasonal draft");
      applyComposerThemeToRoot(root, "skin:christmas-ribbon");
      disposePanelHostRuntime(host);
      assert.isNull(root.querySelector(".aidea-snow, link[rel=stylesheet]"));
      assert.isFalse(logo.hasAttribute("aria-pressed"));
    } finally {
      disposePanelHostRuntime(host);
      host.remove();
      applyPluginThemeStateToDocument(doc, original);
    }
  });
});
