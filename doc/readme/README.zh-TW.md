<h1 align="center">
  <a href="https://visterainer.github.io/aidea-zotero/zh-tw/"><img src="../../addon/content/icons/icon-96.png" width="72" height="72" alt="官網" /></a><br />
  AIdea
</h1>

<p align="center">
  <a href="https://github.com/Visterainer/aidea-zotero/releases/latest"><img src="https://img.shields.io/github/v/release/Visterainer/aidea-zotero?label=AIdea&amp;color=1463b3&amp;labelColor=26344e" alt="AIdea 最新版本" /></a>
  <a href="https://visterainer.github.io/aidea-zotero/guide/zh-TW/"><img src="https://img.shields.io/badge/Zotero-7%E2%80%9310-178375?labelColor=26344e" alt="Zotero 7–10" /></a>
  <a href="https://github.com/Visterainer/aidea-zotero/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Visterainer/aidea-zotero/ci.yml?branch=master&amp;label=CI&amp;labelColor=26344e" alt="建置與單元測試" /></a>
</p>

<p align="center">
  <strong>免費開源的 Zotero AI 閱讀助手</strong><br />
  在 PDF 或 EPUB 旁提問，點選引文核對原文，還能批次產生雙語 PDF。
</p>

<p align="center">
  <strong><a href="https://github.com/Visterainer/aidea-zotero/releases/latest">↓ 下載 AIdea</a></strong> ·
  <a href="#快速上手">快速上手</a> ·
  <a href="https://visterainer.github.io/aidea-zotero/guide/zh-TW/">使用手冊</a><br />
  <sub>
    <a href="../../README.md">English</a>&thinsp;
    <a href="./README.zh-CN.md">简体中文</a>&thinsp;
    <strong>繁體中文</strong>&thinsp;
    <a href="./README.ja.md">日本語</a>&thinsp;
    <a href="./README.ko.md">한국어</a>&thinsp;
    <a href="./README.fr.md">Français</a>
  </sub>
</p>

<p align="center">
  <a href="../../site/public/media/reader/chat-zh-CN.jpg"><img src="../../site/public/media/reader/chat-zh-CN.jpg" alt="左側是《Attention Is All You Need》的圖 2，右側是 AIdea 對縮放因子的說明範例。" width="100%" /></a><br />
  <sub>「為什麼要將內積除以 √dₖ？」 · <a href="https://arxiv.org/html/1706.03762v7#S3.SS2.SSS1"><em>Attention Is All You Need</em> 第 3.2.1 節</a> · 本機示範</sub>
</p>

## 快速上手

1. **安裝外掛程式**　下載[最新版 `.xpi` 安裝檔](https://github.com/Visterainer/aidea-zotero/releases/latest)。在 Zotero 7–10 開啟 **工具 → 外掛程式**，點選齒輪，選擇從檔案安裝，選取安裝檔後重新啟動 Zotero。
2. **連接模型**　開啟一篇論文，在右側 AIdea 面板開啟 [設定 → 模型設定](https://visterainer.github.io/aidea-zotero/guide/zh-TW/#安裝與連接模型)。可以登入 ChatGPT 或 GitHub Copilot、使用相容於 OpenAI 的 API，也可以透過 Ollama 或 LM Studio 連接本機模型。
3. **試著提問**　選取一段原文，按 **加入文字**，問「這個結論需要哪些假設？」點選回答中可定位的引文，回到 PDF 頁面或 EPUB 章節核對，再將說明存為 Zotero 筆記。

## 閱讀與註解

| AIdea 功能 | 在 Zotero 裡怎麼用                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **引用**   | 按輸入框右上角的引號，決定後續回答是否標註來源。先前回答中的引文會保留。                                                                   |
| **比較**   | 輸入 `@`，加入同一文獻庫中的另一篇論文、筆記或過去的對話，再問「這兩篇論文的方法有何不同？」                                               |
| **圖表**   | [擷取畫面](https://visterainer.github.io/aidea-zotero/guide/zh-TW/#給模型提供論文選段和附件)，請支援圖片輸入的模型說明座標軸、圖例或公式。 |
| **翻譯**   | 選取術語或段落，把[譯文](../../site/public/media/reader/selection-zh-CN.jpg)加入筆記，或寫入新螢光標記的註解。                             |
| **速讀**   | 用快捷指令整理重點、研究方法或限制。回答支援 Markdown、表格、程式碼及 LaTeX 公式。                                                         |
| **作者**   | 在設定中啟用「右鍵生成通訊作者介紹」。在一篇或多篇文獻上按右鍵，為每篇建立附有來源的作者介紹筆記。                                         |

## 整份或批次翻譯 PDF

首次使用時，先在 **翻譯** 分頁[安裝翻譯環境](https://visterainer.github.io/aidea-zotero/guide/zh-TW/#全文翻譯設定)。選擇**僅譯文**或**雙語對照**，將 PDF 附加到原文獻，也可以匯出至資料夾。

<p align="center">
  <a href="../../site/public/media/factorminer-figure-1-en-zh.png"><img src="../../site/public/media/factorminer-figure-1-en-zh.png" alt="FactorMiner 圖 1。左側是英文原圖，右側是簡體中文譯圖，可對照各模組名稱與圖說。" width="100%" /></a><br />
  <sub><em>FactorMiner</em> 圖 1 · 英文與簡體中文 · <a href="../screenshots/translate_example_table.png">查看雙語表格</a></sub>
</p>

<details>
<summary><strong>批次翻譯、掃描頁辨識與工作復原</strong></summary>

- 在文獻庫選取多篇文獻，開始前可[檢查待譯清單](../../site/public/media/reader/translation-zh-CN.jpg)。佇列預設只補齊缺少的格式或儲存位置，保留既有譯本上的註解。
- AIdea 會先校正掃描頁的方向，再進行 OCR。可在[進階選項](https://visterainer.github.io/aidea-zotero/guide/zh-TW/#翻譯引擎的進階選項)中調整表格排版、詞彙表等設定。
- 若譯文已產生但儲存失敗，即使重新啟動了 Zotero，也可以從佇列再次儲存已完成的檔案。若在翻譯完成前離開 Zotero，可能需要重新啟動該工作。

</details>

## 模型與隱私

AIdea 將對話紀錄和各文獻庫的記憶儲存在本機。所選的模型服務會處理請求中傳送的內容，其中可能包含論文全文。服務商可能依用量收費。

自 v4.3.1 起，**劃詞翻譯**預設只傳送選取的文字。可為所選模型另行開啟文件上下文。

介面支援 **13 種語言**，翻譯目標語言可個別設定。若模型支援，可以分別為對話、選取文字翻譯及全文翻譯[調整推理強度](https://visterainer.github.io/aidea-zotero/guide/zh-TW/#調整思考強度和上下文上限)。

<details>
<summary><strong>在另一部電腦繼續對話</strong></summary>

可[匯出目前的對話、某篇論文的所有對話或整個文獻庫的對話](../../site/public/media/reader/export-zh-CN.jpg)。JSON 保留文字與引用，ZIP 還能包含螢幕截圖及上傳的檔案。匯入時會合併新增訊息並保留對話分支。原文由 Zotero 另行同步。另一部裝置上有對應的文獻和檔案時，就能從引文回到原文。

</details>

## 說明與開發

[官網](https://visterainer.github.io/aidea-zotero/zh-tw/) · [疑難排解](https://visterainer.github.io/aidea-zotero/guide/zh-TW/#錯誤排查) · [回報問題](https://github.com/Visterainer/aidea-zotero/issues/new?template=bug_report.yml) · [建議功能](https://github.com/Visterainer/aidea-zotero/issues/new?template=feature_request.yml) · [更新紀錄](https://github.com/Visterainer/aidea-zotero/releases)

<details>
<summary><strong>從原始碼建置並執行單元測試</strong></summary>

使用 Node.js 24 與 npm，在專案根目錄依序執行下列指令。

```sh
npm ci
npm run build
npm run test:unit
```

外掛程式安裝檔位於 `.scaffold/build/`。可查看[原始碼](../../src/)與[測試案例](../../test/)。

</details>

## Star 趨勢

<p align="center">
  <a href="https://www.star-history.com/?repos=Visterainer%2Faidea-zotero&amp;type=date&amp;legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date&amp;theme=dark" />
      <img src="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date" alt="AIdea 在 GitHub 上的 Star 數量隨時間的變化" width="680" />
    </picture>
  </a>
</p>

---

[AGPL-3.0-or-later](../../LICENSE) · 本專案源自 Yile Wang 的 [llm-for-zotero](https://github.com/yilewang/llm-for-zotero) · [第三方聲明](../../THIRD_PARTY_NOTICES.md)
