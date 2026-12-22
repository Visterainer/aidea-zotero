<h1 align="center">
  <a href="https://visterainer.github.io/aidea-zotero/en/"><img src="addon/content/icons/icon-96.png" width="72" height="72" alt="Project website" /></a><br />
  AIdea
</h1>

<p align="center">
  <a href="https://github.com/Visterainer/aidea-zotero/releases/latest"><img src="https://img.shields.io/github/v/release/Visterainer/aidea-zotero?label=AIdea&amp;color=1463b3&amp;labelColor=26344e" alt="Latest AIdea release" /></a>
  <a href="https://visterainer.github.io/aidea-zotero/guide/en/"><img src="https://img.shields.io/badge/Zotero-7%E2%80%9310-178375?labelColor=26344e" alt="Zotero 7–10" /></a>
  <a href="https://github.com/Visterainer/aidea-zotero/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Visterainer/aidea-zotero/ci.yml?branch=master&amp;label=CI&amp;labelColor=26344e" alt="Build and unit tests" /></a>
</p>

<p align="center">
  <strong>Open-source AI for reading in Zotero</strong><br />
  Ask about PDFs and EPUBs, follow citations to the source, and create bilingual PDFs.
</p>

<p align="center">
  <strong><a href="https://github.com/Visterainer/aidea-zotero/releases/latest">↓ Download</a></strong> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="https://visterainer.github.io/aidea-zotero/guide/en/">User guide</a><br />
  <sub>
    <strong>English</strong>&thinsp;
    <a href="doc/readme/README.zh-CN.md">简体中文</a>&thinsp;
    <a href="doc/readme/README.zh-TW.md">繁體中文</a>&thinsp;
    <a href="doc/readme/README.ja.md">日本語</a>&thinsp;
    <a href="doc/readme/README.ko.md">한국어</a>&thinsp;
    <a href="doc/readme/README.fr.md">Français</a>
  </sub>
</p>

<p align="center">
  <a href="site/public/media/reader/window-chat-en-US.jpg"><img src="site/public/media/reader/window-chat-en-US.jpg" alt="Figure 2 of Attention Is All You Need beside a demo answer about the scaling factor in Zotero’s sidebar." width="100%" /></a><br />
  <sub>“Why divide the dot product by √dₖ?” · <a href="https://arxiv.org/html/1706.03762v7#S3.SS2.SSS1"><em>Attention Is All You Need</em>, §3.2.1</a> · Local demo</sub>
</p>

## Quick start

1. **Install AIdea.** [Download the `.xpi`](https://github.com/Visterainer/aidea-zotero/releases/latest). In Zotero 7–10, open **Tools → Plugins** and choose **Install Plugin From File** from the gear menu. Select the file and restart Zotero.
2. **Connect a model.** Open a paper. In the AIdea sidebar, go to [Setting → Model Config](https://visterainer.github.io/aidea-zotero/guide/en/#install-aidea-and-connect-a-model). Sign in with ChatGPT or GitHub Copilot, use an OpenAI-compatible API, or connect a local model through Ollama or LM Studio.
3. **Try it.** Select a passage, click **Add Text**, and ask “What assumption does this argument rely on?” Open a linked citation to check the PDF page or EPUB chapter, then save the answer as a Zotero note.

## Reading and annotation

| Feature         | Try it in Zotero                                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Citations**   | Toggle citations with the quotation mark button. Earlier replies keep their sources.                                                                                           |
| **Comparison**  | Type `@` to add a paper, note, or past chat from the same library. Ask how two methods differ.                                                                                 |
| **Figures**     | [Attach a screenshot](https://visterainer.github.io/aidea-zotero/guide/en/#attach-papers-passages-figures-and-files) and ask a vision model to explain an axis or an equation. |
| **Translation** | Select a passage. Keep [its translation](site/public/media/reader/window-selection-en-US.jpg) in a note or as a comment on a new highlight.                                    |
| **Shortcuts**   | Summarize methods or limitations. Replies support Markdown, tables, code, and LaTeX math.                                                                                      |
| **Authors**     | Enable the menu in **Online Author Lookup**. Right-click a paper to save a note about its corresponding author, with sources.                                                  |

## Translate a PDF or a batch

On the **Translate** tab, [install the translation environment](https://visterainer.github.io/aidea-zotero/guide/en/#full-text-pdf-translation) before your first job. Save a **translated** or **bilingual PDF** as a Zotero attachment or in a folder.

<p align="center">
  <a href="site/public/media/factorminer-figure-1-en-zh.png"><img src="site/public/media/factorminer-figure-1-en-zh.png" alt="FactorMiner Figure 1 with English labels on the left and Simplified Chinese labels on the right." width="100%" /></a><br />
  <sub><em>FactorMiner</em>, Fig. 1 · English and Chinese · <a href="doc/screenshots/translate_example_table.png">Bilingual table</a></sub>
</p>

<details>
<summary><strong>Batch translation and recovery</strong></summary>

- Select several papers in Zotero and [review the queue](site/public/media/reader/translation-en-US.jpg) before starting. By default, AIdea creates only missing outputs, so existing translations keep their annotations.
- AIdea corrects the orientation of scanned pages before OCR. You can adjust table layout, glossaries, and other [translation settings](https://visterainer.github.io/aidea-zotero/guide/en/#advanced-translation-options).
- If a translated PDF fails to save, use **Retry save** to reuse the finished file, even after restarting Zotero. If you quit during translation, you may need to restart the job.

</details>

## Models and privacy

AIdea stores chat history and per-library memory on your device. Your chosen model service processes the content sent with each request, which can include a paper’s full text. AIdea is free. Your provider may charge for requests.

In v4.3.1 and later, **selection translation** sends only the selected text by default. You can enable document context for the selected model.

Choose from **13 interface languages** and set the target language independently. Supported models let you [adjust reasoning effort](https://visterainer.github.io/aidea-zotero/guide/en/#set-reasoning-effort-context-size-and-instructions) separately for chat, selection translation, and full PDFs.

<details>
<summary><strong>Transfer conversations</strong></summary>

Use the [Export menu](site/public/media/reader/export-en-US.jpg) to save one chat or all chats for a paper or library. JSON preserves text and citations. ZIP can also include screenshots and uploaded files. Import merges new messages and keeps conversation branches. Sync the originals separately through Zotero so citations can reopen the matching documents.

</details>

## Help and development

[Website](https://visterainer.github.io/aidea-zotero/en/) · [Troubleshooting](https://visterainer.github.io/aidea-zotero/guide/en/#troubleshooting) · [Report a bug](https://github.com/Visterainer/aidea-zotero/issues/new?template=bug_report.yml) · [Request a feature](https://github.com/Visterainer/aidea-zotero/issues/new?template=feature_request.yml) · [Release notes](https://github.com/Visterainer/aidea-zotero/releases)

<details>
<summary><strong>Build and test locally</strong></summary>

With Node.js 24 and npm installed, run these commands from the repository root.

```sh
npm ci
npm run build
npm run test:unit
```

The plugin package is in `.scaffold/build/`. See the [source code](src/) and [tests](test/).

</details>

## Star History

<p align="center">
  <a href="https://www.star-history.com/?repos=Visterainer%2Faidea-zotero&amp;type=date&amp;legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date&amp;theme=dark" />
      <img src="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date" alt="GitHub stars for Visterainer/aidea-zotero over time" width="680" />
    </picture>
  </a>
</p>

---

[AGPL-3.0-or-later](LICENSE) · Based on [llm-for-zotero](https://github.com/yilewang/llm-for-zotero) by Yile Wang · [Third-party notices](THIRD_PARTY_NOTICES.md)
