# v4.3.1 - Full-Text Translation and Privacy | 全文翻译与隐私保护

## ✨ What's Changed

- **📄 Retry saving a translated PDF.** If a translation finishes but fails to save, choose **Retry save** in the queue. You can do this even after restarting Zotero, without sending the document to the model again. Progress reaches 100% once all requested files are saved.
- **🔍 Better OCR and PDF navigation.** AIdea recognizes more scanned pages with watermarks or tiled images. It keeps conclusions that share a page with skipped references and preserves more bookmarks, page labels, and internal links. It also checks for truncated replies and damaged PDFs before saving.
- **⏯️ Resume a paused translation.** When the source, model, and settings still match, AIdea reuses verified segments. Unfinished segments may run again. If you quit Zotero before translation finishes, you may need to restart the job.
- **🔒 Choose what the model sees when translating a selection.** By default, AIdea sends only the selected text. You can enable document context for the selected model under **Settings → Selection Translation**. This may send up to 180,000 characters of PDF text per request or relevant EPUB excerpts. If automatic translation is also on, opening the PDF reader panel may trigger a billable request.
- **🎯 Use the right provider for each model.** Chat and full-text translation now distinguish models with the same name across providers. If AIdea can’t match a saved choice to a single available provider, select the model again. In the Velvet Ribbon theme, the input box no longer covers the model list.
- **💬 Keep drafts and replies with each chat.** Switching chats preserves each draft and its attachments. AIdea flags interrupted replies. If a reply fails to save, click **Retry local save** below it. Your question won’t be sent again.
- **🛡️ Manage preferences and library data.** In AIdea settings, review or delete preferences for the current library, or turn memory off. Chat backups respect library boundaries. Regenerating an author profile preserves notes you edited. AIdea no longer changes Zotero’s global proxy settings.
- **🔧 Update dependencies.** [PR #120 by @dependabot[bot]](https://github.com/Visterainer/aidea-zotero/pull/120) updated `fflate` and four development dependencies. [@Visterainer](https://github.com/Visterainer/aidea-zotero/commit/c98c48663c207ba17702526e4bbab2f520b8106d) added separate tests for malformed ZIP headers and oversized entries.
- **📦 Installation.** Supports Zotero 7–10. Check for updates under **Tools → Plugins** or download `AIdea-4.3.1.xpi` and choose **Install Plugin From File**. We recommend restarting Zotero after updating AIdea.

## 📝 更新内容

- **📄 译文保存失败后可以补存。** 翻译已完成但文件保存失败时，在任务队列中点击「补存」即可。即使重启了 Zotero，也无需把文档重新发送给模型。所有指定文件保存完毕后，进度才会显示 100%。
- **🔍 改进扫描件识别和 PDF 导航。** AIdea 能识别更多带水印或由多张图片拼接的扫描页。跳过参考文献时会保留同页的结论，译文也会尽量保留书签、页码标签和文档内链接。保存前还会检查模型回复是否被截断、PDF 是否损坏。
- **⏯️ 暂停后继续翻译。** 原文、模型和设置未变时，AIdea 会复用已校验的片段。未完成的片段可能重新翻译。若在翻译完成前退出 Zotero，可能需要重新启动该任务。
- **🔒 自主选择划词翻译发送的内容。** 默认只发送选中的文字。在「设置 → 划词翻译」中为所选模型开启文档上下文后，单次请求可发送最多 18 万个字符的 PDF 正文或 EPUB 相关段落。若同时开启自动翻译，打开 PDF 阅读面板就可能触发付费请求。
- **🎯 同名模型使用你选定的服务商。** 对话和全文翻译会区分不同服务商的同名模型。若原选择已失效或无法确定对应的服务商，请重新选择模型。修复了「丝绒缎带」皮肤下模型列表被输入框遮挡的问题。
- **💬 切换对话时保留各自的草稿和附件。** 回答中断时会有提示。若保存失败，点击回答下方的「仅重试保存」即可，无需再次发送问题。
- **🛡️ 管理偏好记忆和文库数据。** 在 AIdea 设置中可以查看、删除当前文库的偏好记忆，或关闭记忆功能。聊天备份按文库区分，重新生成作者介绍时会保留手动编辑过的笔记。AIdea 不再更改 Zotero 的全局代理设置。
- **🔧 更新依赖。** [@dependabot[bot] 提交的 PR #120](https://github.com/Visterainer/aidea-zotero/pull/120) 更新了 `fflate` 和 4 项开发依赖。[@Visterainer](https://github.com/Visterainer/aidea-zotero/commit/c98c48663c207ba17702526e4bbab2f520b8106d) 分别补充了 ZIP 文件头异常和单个文件超限的测试。
- **📦 安装方式。** 支持 Zotero 7–10。可在「工具 → 插件」中检查更新，或下载 `AIdea-4.3.1.xpi`，选择「从文件安装插件」。建议在 AIdea 插件更新后重启 Zotero。
