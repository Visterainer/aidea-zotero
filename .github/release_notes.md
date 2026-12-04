# v4.2.0 - Chat Citations and History Mentions | 对话引用开关与历史聊天引用

## ✨ What's Changed

- **💬 Choose when answers cite their sources.** Use the quotation-mark button at the top right of the composer to switch citations on or off for the next answer. AIdea still reads the full text in either mode. Earlier answers keep their original citations, including when copied or saved as notes. Citations are on by default for new chats. You can change that default in settings. Thanks to @Saywhatyousay for requesting this option in [#117](https://github.com/Visterainer/aidea-zotero/issues/117).
- **📚 Bring an earlier chat into the conversation.** Type `@` to choose a paper, note, or past chat from the same Zotero library. You can reference a conversation about another item without leaving the paper you’re reading.
- **🏷️ Find conversations by title.** AIdea generates a title once after the first reply, including when you start from an empty draft. You can rename the chat at any time.
- **🎛️ Read and translate with fewer interruptions.** The scroll-to-bottom arrow stays legible over dense text. In the translation panel, the model and reasoning effort selectors share a row. Collapsing the execution section keeps the setup, translate, and clear cache buttons within reach.
- **🔧 More reliable updates.** The weekly translation-environment check now selects compatible versions of `pdf2zh-next` and BabelDOC together. The release workflow also publishes and verifies the approved title and notes. [PR #115 by @Visterainer](https://github.com/Visterainer/aidea-zotero/pull/115) · [PR #116 by @Visterainer](https://github.com/Visterainer/aidea-zotero/pull/116)
- **📦 Installation.** Supports Zotero 7–10. To install manually, download `AIdea-4.2.0.xpi` and choose **Tools → Plugins → Install Plugin From File** in Zotero.

## 📝 更新内容

- **💬 按需开启回答引用。** 点击输入框右上方的引号，即可决定下一条回答是否标注来源。关闭后，AIdea 仍能读取全文。之前的回答保留原样，复制或保存为笔记时也保留该条回答原有的引用。新对话默认开启引用，可以在设置中更改。感谢 @Saywhatyousay 在 [#117](https://github.com/Visterainer/aidea-zotero/issues/117) 提出这个需求。
- **📚 用 `@` 引用其他条目下的聊天。** 在输入框键入 `@`，即可从当前 Zotero 文库选择文献、笔记或历史对话。阅读一篇论文时，也能直接引用之前讨论另一篇论文的聊天记录。
- **🏷️ 聊天记录自动命名。** 首轮回复后，AIdea 会生成一次标题，从已有空草稿开始聊天也适用。你可以随时手动改名。
- **🎛️ 优化阅读与翻译操作。** 「回到底部」箭头在密集正文上更清晰。翻译面板中的模型和思考强度改为同一行选择。折叠「执行」区域后，仍可安装或更新翻译环境、执行翻译和清除缓存。
- **🔧 提高更新可靠性。** 翻译环境的每周更新检查会一起选择相互兼容的 `pdf2zh-next` 和 BabelDOC 版本。发布流程也会使用已确认的标题和说明，并核对线上内容。[@Visterainer 提交的 PR #115](https://github.com/Visterainer/aidea-zotero/pull/115) · [PR #116](https://github.com/Visterainer/aidea-zotero/pull/116)
- **📦 安装方式。** 支持 Zotero 7–10。手动安装请下载 `AIdea-4.2.0.xpi`，在 Zotero 中选择 **工具 → 插件 → 从文件安装插件**。
