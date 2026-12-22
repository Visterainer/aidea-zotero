<h1 align="center">
  <a href="https://visterainer.github.io/aidea-zotero/zh-cn/"><img src="../../addon/content/icons/icon-96.png" width="72" height="72" alt="官网" /></a><br />
  AIdea
</h1>

<p align="center">
  <a href="https://github.com/Visterainer/aidea-zotero/releases/latest"><img src="https://img.shields.io/github/v/release/Visterainer/aidea-zotero?label=AIdea&amp;color=1463b3&amp;labelColor=26344e" alt="AIdea 最新版本" /></a>
  <a href="https://visterainer.github.io/aidea-zotero/guide/zh-CN/"><img src="https://img.shields.io/badge/Zotero-7%E2%80%9310-178375?labelColor=26344e" alt="Zotero 7–10" /></a>
  <a href="https://github.com/Visterainer/aidea-zotero/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Visterainer/aidea-zotero/ci.yml?branch=master&amp;label=CI&amp;labelColor=26344e" alt="构建与单元测试" /></a>
</p>

<p align="center">
  <strong>免费开源的 Zotero AI 阅读助手</strong><br />
  在 PDF 或 EPUB 旁提问，点击引用核对原文，还能批量生成双语 PDF。
</p>

<p align="center">
  <strong><a href="https://github.com/Visterainer/aidea-zotero/releases/latest">↓ 下载 AIdea</a></strong> ·
  <a href="#快速上手">快速上手</a> ·
  <a href="https://visterainer.github.io/aidea-zotero/guide/zh-CN/">使用手册</a><br />
  <sub>
    <a href="../../README.md">English</a>&thinsp;
    <strong>简体中文</strong>&thinsp;
    <a href="./README.zh-TW.md">繁體中文</a>&thinsp;
    <a href="./README.ja.md">日本語</a>&thinsp;
    <a href="./README.ko.md">한국어</a>&thinsp;
    <a href="./README.fr.md">Français</a>
  </sub>
</p>

<p align="center">
  <a href="../../site/public/media/reader/chat-zh-CN.jpg"><img src="../../site/public/media/reader/chat-zh-CN.jpg" alt="左侧是《Attention Is All You Need》的图 2，右侧是 AIdea 对缩放因子的示例解释。" width="100%" /></a><br />
  <sub>「为什么要把点积除以 √dₖ？」 · <a href="https://arxiv.org/html/1706.03762v7#S3.SS2.SSS1"><em>Attention Is All You Need</em> 第 3.2.1 节</a> · 本地演示</sub>
</p>

## 快速上手

1. **安装插件**　下载[最新版 `.xpi` 文件](https://github.com/Visterainer/aidea-zotero/releases/latest)。在 Zotero 7–10 中打开 **工具 → 插件**，点击齿轮，选择 **从文件安装插件**，选中文件后重启 Zotero。
2. **连接模型**　打开一篇论文，进入右侧 AIdea 面板的 [设置 → 模型配置](https://visterainer.github.io/aidea-zotero/guide/zh-CN/#安装和绑定模型)。可以登录 ChatGPT 或 GitHub Copilot，接入兼容 OpenAI 的 API，也可以通过 Ollama 或 LM Studio 使用本地模型。
3. **试着提问**　选中一段原文，点击 **添加文本**，问「这个结论依赖哪些假设？」点击回答中可定位的引用，回到 PDF 页面或 EPUB 章节核对，再把解释存为 Zotero 笔记。

## 阅读与批注

| AIdea 功能 | 在 Zotero 里怎么用                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **引用**   | 点击输入框右上角的引号，决定后续回答是否标注来源。之前回答中的引用会保留。                                                                 |
| **对比**   | 键入 `@` 加入同一文库的论文、笔记或历史对话，比较两篇论文的研究方法。                                                                      |
| **图表**   | [框选截图](https://visterainer.github.io/aidea-zotero/guide/zh-CN/#给模型提供论文选段和附件)，请支持图像输入的模型解释坐标轴、图例或公式。 |
| **划词**   | 选中术语或段落，把[划词译文](../../site/public/media/reader/selection-zh-CN.jpg)加入笔记，或写到新建高亮的批注里。                         |
| **速读**   | 用快捷指令提取要点、概括方法或梳理局限。回答支持 Markdown、表格、代码和 LaTeX 公式。                                                       |
| **作者**   | 在设置中启用「右键生成通讯作者介绍」，再右键单击文献，为通讯作者生成附有来源的介绍笔记。                                                   |

## 全文与批量 PDF 翻译

首次使用时，在 **全文翻译** 页[安装翻译环境](https://visterainer.github.io/aidea-zotero/guide/zh-CN/#全文翻译配置)。选择**仅译文**或**双语对照**，将 PDF 附到原文献下或导出到文件夹。

<p align="center">
  <a href="../../site/public/media/factorminer-figure-1-en-zh.png"><img src="../../site/public/media/factorminer-figure-1-en-zh.png" alt="FactorMiner 图 1。左侧是英文原图，右侧是简体中文译图，图中的模块名称和图注均已翻译。" width="100%" /></a><br />
  <sub><em>FactorMiner</em> 图 1 · 英文原图与中文译图 · <a href="../screenshots/translate_example_table.png">查看双语表格</a></sub>
</p>

<details>
<summary><strong>批量翻译、扫描件识别和任务恢复</strong></summary>

- 在文库中多选文献，启动翻译前可以[预览待译列表](../../site/public/media/reader/translation-zh-CN.jpg)。队列默认只补齐缺少的格式或保存位置，保留已有译本上的批注。
- 翻译扫描件时，AIdea 会先校正页面方向，再进行 OCR。可以在[高级选项](https://visterainer.github.io/aidea-zotero/guide/zh-CN/#翻译引擎的高级选项)中调整表格排版、术语表等设置。
- 如果译文已生成但保存失败，重启 Zotero 后仍可点击 **补存**，无需重新翻译。若在翻译完成前退出 Zotero，可能需要重新启动任务。

</details>

## 模型与隐私

AIdea 在本机保存聊天记录和各文库的记忆。所选模型服务会处理请求中发送的内容，其中可能包括论文全文。服务商可能按用量收费。

从 v4.3.1 起，**划词翻译**默认只发送选中的文字。你可以为所选模型单独开启文档上下文。

界面支持 **13 种语言**，翻译目标语言可独立设置。如果模型支持，可以分别为对话、划词翻译和全文翻译[调整思考强度](https://visterainer.github.io/aidea-zotero/guide/zh-CN/#调整思考强度和上下文上限)。

<details>
<summary><strong>换电脑后继续对话</strong></summary>

可以[导出当前会话、某篇论文的全部会话或整个文库的会话](../../site/public/media/reader/export-zh-CN.jpg)。JSON 保留文字和引用，ZIP 还能包含截图和上传文件。导入时会合并新增消息、保留对话分支。论文原件由 Zotero 单独同步，另一台设备上有对应的条目和原文时，引用仍可跳转。

</details>

## 帮助与开发

[官网](https://visterainer.github.io/aidea-zotero/zh-cn/) · [排错指南](https://visterainer.github.io/aidea-zotero/guide/zh-CN/#报错与问题) · [报告问题](https://github.com/Visterainer/aidea-zotero/issues/new?template=bug_report.yml) · [功能建议](https://github.com/Visterainer/aidea-zotero/issues/new?template=feature_request.yml) · [更新记录](https://github.com/Visterainer/aidea-zotero/releases)

<details>
<summary><strong>从源码构建并运行单元测试</strong></summary>

使用 Node.js 24 和 npm，在仓库根目录依次执行以下命令。

```sh
npm ci
npm run build
npm run test:unit
```

插件安装包位于 `.scaffold/build/`。可查看[源代码](../../src/)和[测试用例](../../test/)。

</details>

## Star 趋势

<p align="center">
  <a href="https://www.star-history.com/?repos=Visterainer%2Faidea-zotero&amp;type=date&amp;legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date&amp;theme=dark" />
      <img src="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date" alt="AIdea 在 GitHub 上的 Star 数量随时间的变化" width="680" />
    </picture>
  </a>
</p>

---

[AGPL-3.0-or-later](../../LICENSE) · 本项目基于 Yile Wang 的 [llm-for-zotero](https://github.com/yilewang/llm-for-zotero) · [第三方声明](../../THIRD_PARTY_NOTICES.md)
