import { assert } from "chai";
import { version } from "../package.json";
import { UI_LANGUAGE_OPTIONS } from "../src/modules/contextPanel/languages";
import { NOTICE_ID } from "../src/modules/updateNotice";
import { UPDATE_NOTICE_COPY } from "../src/modules/updateNoticeCopy";

describe("translation and privacy update notice", function () {
  it("ties a new notice to the released version", function () {
    assert.equal(NOTICE_ID, "v4.3.1-translation-privacy-v1");
    assert.isTrue(NOTICE_ID.startsWith(`v${version}-`));
  });

  it("covers every language, the actual retry actions and a Zotero restart", function () {
    assert.sameMembers(
      Object.keys(UPDATE_NOTICE_COPY),
      UI_LANGUAGE_OPTIONS.map(({ uiCode }) => uiCode),
    );
    const subjects = new Set<string>();
    for (const { uiCode } of UI_LANGUAGE_OPTIONS) {
      const { items, ...copy } = UPDATE_NOTICE_COPY[uiCode];
      subjects.add(copy.subject);
      for (const [field, text] of Object.entries(copy)) {
        assert.isNotEmpty(text.trim(), `${uiCode}.${field}`);
      }
      assert.lengthOf(items, 4, uiCode);
      assert.equal(new Set(items.map((item) => item.label)).size, 4, uiCode);
      for (const { label, text } of items) {
        assert.isNotEmpty(label.trim(), uiCode);
        assert.isNotEmpty(text.trim(), uiCode);
      }
      assert.include(
        items[0].text,
        uiCode.startsWith("zh") ? "补存" : "Retry save",
        uiCode,
      );
      assert.include(
        items[3].text,
        uiCode.startsWith("zh") ? "仅重试保存" : "Retry local save",
        uiCode,
      );
      assert.include(copy.restart, "Zotero", uiCode);
      assert.notMatch(
        JSON.stringify(UPDATE_NOTICE_COPY[uiCode]),
        /@\w|#\d+|dependabot|🎄|🎁|4\.3\.0/i,
        uiCode,
      );
    }
    assert.equal(subjects.size, UI_LANGUAGE_OPTIONS.length);
  });

  it("preserves the approved Chinese copy and order", function () {
    assert.deepEqual(UPDATE_NOTICE_COPY["zh-CN"], {
      eyebrow: "更新提示",
      subject: "全文翻译与隐私保护",
      lead: "译文保存失败时，无需重新翻译。划词翻译时，你可以决定是否让模型参考文档上下文。",
      alsoLabel: "本次更新",
      items: [
        {
          label: "全文翻译",
          text: "改进了扫描件的文字识别。译文已生成但保存失败时，可在任务队列中点击「补存」。",
        },
        {
          label: "划词翻译",
          text: "默认只发送选中的文字。如需提供文档上下文，可在「设置 → 划词翻译」中开启。",
        },
        {
          label: "模型选择",
          text: "同名模型会使用你选定的服务商。「丝绒缎带」皮肤下的模型列表不再被遮挡。",
        },
        {
          label: "对话保存",
          text: "点击回答下方的「仅重试保存」可重新保存本轮对话，无需再次发送问题。",
        },
      ],
      restart: "建议在 AIdea 插件更新后重启 Zotero。",
      confirm: "知道了",
      close: "关闭更新提示",
    });
  });

  it("preserves the approved English copy and order", function () {
    assert.deepEqual(UPDATE_NOTICE_COPY["en-US"], {
      eyebrow: "Update",
      subject: "Full-text translation and privacy",
      lead: "You can retry saving a translated PDF without starting over. You also choose whether the model sees document context when translating selected text.",
      alsoLabel: "This update includes",
      items: [
        {
          label: "Full-text translation",
          text: "Improved text recognition for scanned pages. If a translated PDF fails to save, click “Retry save” in the queue.",
        },
        {
          label: "Selection translation",
          text: "By default, only the selected text is sent. To share document context, enable it under Settings → Selection Translation.",
        },
        {
          label: "Model selection",
          text: "Models with the same name now use the provider you selected. In the Velvet Ribbon theme, the input box no longer covers the model list.",
        },
        {
          label: "Saving chats",
          text: "Click “Retry local save” below a reply to save the exchange without sending your question again.",
        },
      ],
      restart:
        "We recommend restarting Zotero after updating the AIdea plugin.",
      confirm: "Got it",
      close: "Close update notice",
    });
  });
});
