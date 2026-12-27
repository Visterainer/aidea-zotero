import { assert } from "chai";
import { version } from "../package.json";
import { UI_LANGUAGE_OPTIONS } from "../src/modules/contextPanel/languages";
import { NOTICE_ID } from "../src/modules/updateNotice";
import { UPDATE_NOTICE_COPY } from "../src/modules/updateNoticeCopy";

describe("Zotero 11 compatibility update notice", function () {
  it("ties a new notice to the released version", function () {
    assert.equal(NOTICE_ID, "v4.3.2-zotero-11-v1");
    assert.isTrue(NOTICE_ID.startsWith(`v${version}-`));
  });

  it("covers every language, the supported versions and a Zotero restart", function () {
    assert.sameMembers(
      Object.keys(UPDATE_NOTICE_COPY),
      UI_LANGUAGE_OPTIONS.map(({ uiCode }) => uiCode),
    );

    const notices = new Set<string>();
    for (const { uiCode } of UI_LANGUAGE_OPTIONS) {
      const { items, ...copy } = UPDATE_NOTICE_COPY[uiCode];
      notices.add(copy.lead);

      for (const [field, text] of Object.entries(copy)) {
        assert.isNotEmpty(text.trim(), `${uiCode}.${field}`);
      }
      assert.lengthOf(items, 2, uiCode);
      assert.equal(new Set(items.map((item) => item.label)).size, 2, uiCode);
      for (const { label, text } of items) {
        assert.isNotEmpty(label.trim(), uiCode);
        assert.isNotEmpty(text.trim(), uiCode);
      }
      assert.include(copy.subject, "Zotero 11", uiCode);
      assert.match(items[0].text, /7.*11/, uiCode);
      assert.include(items[1].text, "API", uiCode);
      assert.include(copy.restart, "Zotero", uiCode);
      assert.notMatch(
        JSON.stringify(UPDATE_NOTICE_COPY[uiCode]),
        /@\w|#\d+|dependabot|Retry (?:local )?save|4\.3\.1/i,
        uiCode,
      );
    }
    assert.equal(notices.size, UI_LANGUAGE_OPTIONS.length);
  });

  it("preserves the approved Chinese copy and order", function () {
    assert.deepEqual(UPDATE_NOTICE_COPY["zh-CN"], {
      eyebrow: "更新提示",
      subject: "Zotero 11 兼容性修复",
      lead: "升级到 Zotero 11 后，AIdea 不再因版本限制被停用。",
      alsoLabel: "本次更新",
      items: [
        {
          label: "插件兼容性",
          text: "现在支持 Zotero 7–11。",
        },
        {
          label: "已有设置",
          text: "无需重新配置模型或 API 密钥。",
        },
      ],
      restart: "建议更新后重启 Zotero。",
      confirm: "知道了",
      close: "关闭更新提示",
    });
  });

  it("preserves the approved English copy and order", function () {
    assert.deepEqual(UPDATE_NOTICE_COPY["en-US"], {
      eyebrow: "Update",
      subject: "Zotero 11 compatibility fix",
      lead: "After you upgrade to Zotero 11, AIdea is no longer disabled by its version limit.",
      alsoLabel: "This update includes",
      items: [
        {
          label: "Compatibility",
          text: "AIdea now supports Zotero 7–11.",
        },
        {
          label: "Existing settings",
          text: "You don’t need to set up your models or API keys again.",
        },
      ],
      restart: "We recommend restarting Zotero after updating AIdea.",
      confirm: "Got it",
      close: "Close update notice",
    });
  });
});
