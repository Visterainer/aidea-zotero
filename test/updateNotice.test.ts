import { assert } from "chai";
import { version } from "../package.json";
import { CHRISTMAS_NOTICE_COPY } from "../src/modules/christmasNoticeCopy";
import { UI_LANGUAGE_OPTIONS } from "../src/modules/contextPanel/languages";
import { NOTICE_ID } from "../src/modules/updateNotice";

describe("Velvet Ribbon update notice", function () {
  it("uses a distinct notice ID tied to this package version", function () {
    assert.equal(NOTICE_ID, "v4.3.0-velvet-ribbon-v1");
    assert.isTrue(NOTICE_ID.startsWith(`v${version}-`));
  });

  it("provides a greeting and accessible controls for every interface language", function () {
    assert.sameMembers(
      Object.keys(CHRISTMAS_NOTICE_COPY),
      UI_LANGUAGE_OPTIONS.map(({ uiCode }) => uiCode),
    );
    const greetings = new Set<string>();
    for (const { uiCode } of UI_LANGUAGE_OPTIONS) {
      const copy = CHRISTMAS_NOTICE_COPY[uiCode];
      for (const [field, text] of Object.entries(copy)) {
        assert.isNotEmpty(text.trim(), `${uiCode}.${field}`);
      }
      assert.include(copy.restart, "Zotero", uiCode);
      greetings.add(copy.greeting);
    }
    assert.equal(greetings.size, UI_LANGUAGE_OPTIONS.length);
  });

  it("preserves the approved Chinese and English switch and confirmation copy", function () {
    assert.deepEqual(CHRISTMAS_NOTICE_COPY["zh-CN"], {
      greeting: "圣诞快乐",
      label: "启用「丝绒缎带」圣诞皮肤",
      hint: "确认后生效，之后可在设置中更换。",
      restart: "建议在 AIdea 插件更新后重启 Zotero。",
      confirm: "知道了",
      close: "关闭",
    });
    assert.deepEqual(CHRISTMAS_NOTICE_COPY["en-US"], {
      greeting: "Merry Christmas",
      label: "Enable the Velvet Ribbon Christmas theme",
      hint: "Applies when you confirm. You can change it later in Settings.",
      restart:
        "We recommend restarting Zotero after updating the AIdea plugin.",
      confirm: "Got it",
      close: "Close",
    });
  });
});
