import { assert } from "chai";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { config, version } from "../package.json";

import {
  CURRENT_UPDATE_NOTICE_COPIES,
  NOTICE_ID,
} from "../src/modules/updateNotice";
import {
  UI_LANGUAGE_OPTIONS,
  getUiLanguageOption,
} from "../src/modules/contextPanel/languages";

// A fresh module context models an add-on reload or Zotero restart while the
// same preference map models persisted profile settings. No real UI is opened.
const noticeCode = ts.transpileModule(
  readFileSync(
    new URL("../src/modules/updateNotice.ts", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const noticePref = `${config.prefsPrefix}.updateNoticeSeen`;

function loadNoticeRuntime(prefs = new Map<string, unknown>(), lang = "en-US") {
  const dialogs: FakeDialog[] = [];
  class FakeDialog {
    body: any;
    title = "";
    options: any;
    buttons: Array<{ label: string; id: string; callback: () => void }> = [];
    unloadCallback = () => {};
    closed = false;
    window = {
      document: { getElementById: () => null, querySelector: () => null },
      close: () => {
        this.closed = true;
        this.unloadCallback();
      },
    };
    constructor() {
      dialogs.push(this);
    }
    addCell(_row: number, _column: number, body: any) {
      this.body = body;
      return this;
    }
    addButton(label: string, id: string, options: { callback: () => void }) {
      this.buttons.push({ label, id, callback: options.callback });
      return this;
    }
    setDialogData(data: { unloadCallback: () => void }) {
      this.unloadCallback = data.unloadCallback;
      return this;
    }
    open(title: string, options: any) {
      this.title = title;
      this.options = options;
      return this;
    }
  }
  const exports: any = {};
  const addon = { data: {} as { dialog?: FakeDialog } };
  runInNewContext(noticeCode, {
    exports,
    require: (name: string) => {
      if (name === "zotero-plugin-toolkit") return { DialogHelper: FakeDialog };
      if (name === "../../package.json") return { config };
      if (name === "./contextPanel/i18n") return { getPanelLang: () => lang };
      if (name === "./contextPanel/languages") return { getUiLanguageOption };
      if (name === "./contextPanel/theme")
        return { applyCurrentThemeToRoot: () => {} };
      throw new Error(`Unexpected notice dependency: ${name}`);
    },
    Zotero: {
      Prefs: {
        get: (key: string, global: boolean) => {
          assert.isTrue(global);
          return prefs.get(key);
        },
        set: (key: string, value: unknown, global: boolean) => {
          assert.isTrue(global);
          prefs.set(key, value);
        },
      },
    },
    ztoolkit: {
      log: (...args: unknown[]) => {
        throw new Error(args.map(String).join(" "));
      },
    },
    // The production bundle's addon is lexical, not a globalThis property.
    addon,
    globalThis: {},
  });
  return {
    addon,
    dialogs,
    show: () => exports.maybeShowOpenAIUpdateNotice({}),
  };
}

describe("one-time update notice", function () {
  it("uses the v4.2.0 notice id matching the package version", function () {
    assert.equal(NOTICE_ID, "v4.2.0-chat-citations-v1");
    assert.isTrue(NOTICE_ID.startsWith(`v${version}-`));
  });

  it("provides complete localized copy for every panel language", function () {
    assert.deepEqual(
      Object.keys(CURRENT_UPDATE_NOTICE_COPIES).sort(),
      UI_LANGUAGE_OPTIONS.map(({ uiCode }) => uiCode).sort(),
    );

    const english = CURRENT_UPDATE_NOTICE_COPIES["en-US"];
    for (const { uiCode } of UI_LANGUAGE_OPTIONS) {
      const copy = CURRENT_UPDATE_NOTICE_COPIES[uiCode];
      assert.isAbove(copy.eyebrow.trim().length, 0, `${uiCode}.eyebrow`);
      assert.isAbove(copy.title.trim().length, 0, `${uiCode}.title`);
      assert.isAbove(copy.lead.trim().length, 0, `${uiCode}.lead`);
      assert.isAbove(copy.note.trim().length, 0, `${uiCode}.note`);
      assert.isAbove(copy.confirm.trim().length, 0, `${uiCode}.confirm`);
      assert.isAbove(copy.close.trim().length, 0, `${uiCode}.close`);
      assert.include(copy.title, `v${version}`, `${uiCode}.version`);
      assert.isAbove(
        copy.alsoLabel?.trim().length || 0,
        0,
        `${uiCode}.alsoLabel`,
      );
      assert.lengthOf(copy.alsoItems || [], 4, `${uiCode}.alsoItems`);
      for (const item of copy.alsoItems || []) {
        assert.isAbove(item.label.trim().length, 0, `${uiCode}.item.label`);
        assert.isAbove(item.text.trim().length, 0, `${uiCode}.item.text`);
      }
      assert.include(copy.note, "AIdea", `${uiCode}.settings`);
      assert.isEmpty(copy.exampleLabel, `${uiCode}.exampleLabel`);
      assert.isEmpty(copy.examplePrompt, `${uiCode}.examplePrompt`);
      assert.isUndefined(copy.modeItems, `${uiCode}.modeItems`);
      if (uiCode !== "en-US") {
        assert.notEqual(copy.title, english.title, `${uiCode}.title`);
      }
    }
  });

  it("contains the approved scope and order without release-only attribution", function () {
    for (const { uiCode } of UI_LANGUAGE_OPTIONS) {
      const copy = CURRENT_UPDATE_NOTICE_COPIES[uiCode];
      const allCopy = JSON.stringify(copy);
      assert.include(copy.alsoItems?.[1].text, "@", `${uiCode}.mention`);
      assert.notMatch(
        allCopy,
        /@[A-Za-z0-9_-]+|#\d+|wintermydream|jbq8814-lab|dependabot/i,
        `${uiCode}.attribution`,
      );
    }

    const en = CURRENT_UPDATE_NOTICE_COPIES["en-US"];
    assert.deepEqual(
      en.alsoItems?.map(({ label }) => label),
      [
        "Toggle citations in any chat",
        "Mention papers and chats with @",
        "Automatic chat titles",
        "Easier access to translation controls",
      ],
    );
    assert.include(en.alsoItems?.[0].text, "including when copied");
    assert.include(en.note, "only to chats created afterward");
    const zh = CURRENT_UPDATE_NOTICE_COPIES["zh-CN"];
    assert.deepEqual(
      zh.alsoItems?.map(({ label }) => label),
      ["按需引用来源", "用 @ 引用文献和聊天", "自动命名对话", "翻译操作更方便"],
    );
    assert.include(zh.alsoItems?.[0].text, "AI 仍能读取全文");
    assert.include(zh.note, "只影响之后新建的对话");
  });

  describe("one-time update notice runtime", function () {
    it("retains the dialog on the plugin instance without marking it seen before dismissal", function () {
      const prefs = new Map<string, unknown>();
      const runtime = loadNoticeRuntime(prefs);
      runtime.show();
      assert.strictEqual(runtime.addon.data.dialog, runtime.dialogs[0]);
      assert.isUndefined(prefs.get(noticePref));
    });

    it("does not open duplicate notices while the first is showing", function () {
      const runtime = loadNoticeRuntime();
      runtime.show();
      runtime.show();
      runtime.show();
      assert.lengthOf(runtime.dialogs, 1);
    });

    it("shows the new version after an old notice and persists confirmation across restart", function () {
      const prefs = new Map<string, unknown>([
        [noticePref, "v4.1.1-windows-translation-v1"],
      ]);
      const runtime = loadNoticeRuntime(prefs);
      runtime.show();
      assert.lengthOf(runtime.dialogs, 1);
      runtime.dialogs[0].buttons[0].callback();
      assert.isTrue(runtime.dialogs[0].closed);
      assert.equal(prefs.get(noticePref), NOTICE_ID);
      runtime.show();
      assert.lengthOf(runtime.dialogs, 1);
      const restarted = loadNoticeRuntime(prefs);
      restarted.show();
      assert.isEmpty(restarted.dialogs);
    });

    it("persists dismissal through the window close button across restart", function () {
      const prefs = new Map<string, unknown>();
      const runtime = loadNoticeRuntime(prefs);
      runtime.show();
      runtime.dialogs[0].window.close();
      assert.equal(prefs.get(noticePref), NOTICE_ID);
      const restarted = loadNoticeRuntime(prefs);
      restarted.show();
      assert.isEmpty(restarted.dialogs);
    });

    it("does not show an already-seen version even after a language change", function () {
      const prefs = new Map<string, unknown>([[noticePref, NOTICE_ID]]);
      for (const { uiCode } of UI_LANGUAGE_OPTIONS) {
        const runtime = loadNoticeRuntime(prefs, uiCode);
        runtime.show();
        assert.isEmpty(runtime.dialogs, uiCode);
      }
    });

    it("renders the localized citation default, the language direction, and only one confirmation button", function () {
      for (const { uiCode } of UI_LANGUAGE_OPTIONS) {
        const runtime = loadNoticeRuntime(undefined, uiCode);
        runtime.show();
        assert.lengthOf(runtime.dialogs, 1, uiCode);
        const dialog = runtime.dialogs[0];
        const copy = CURRENT_UPDATE_NOTICE_COPIES[uiCode];
        assert.equal(dialog.title, copy.title, uiCode);
        assert.equal(
          dialog.body.attributes.dir,
          getUiLanguageOption(uiCode).dir,
          uiCode,
        );
        const card = dialog.body.children[3];
        assert.lengthOf(card.children, 5, uiCode);
        for (const [index, item] of (copy.alsoItems || []).entries()) {
          assert.include(
            card.children[index + 1].children[0].properties.innerText,
            item.label,
            uiCode,
          );
          assert.equal(
            card.children[index + 1].children[1].properties.innerText,
            item.text,
            uiCode,
          );
        }
        assert.lengthOf(dialog.body.children, 5, uiCode);
        assert.equal(
          dialog.body.children[4].properties.innerText,
          copy.note,
          uiCode,
        );
        assert.lengthOf(dialog.buttons, 1, uiCode);
        assert.equal(dialog.buttons[0].label, copy.confirm, uiCode);
        assert.isTrue(dialog.options.fitContent, uiCode);
      }
    });

    it("falls back to the current English copy for an unknown language", function () {
      const runtime = loadNoticeRuntime(undefined, "unknown");
      runtime.show();
      assert.equal(
        runtime.dialogs[0].title,
        CURRENT_UPDATE_NOTICE_COPIES["en-US"].title,
      );
    });
  });
});
