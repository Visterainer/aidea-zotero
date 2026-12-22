<h1 align="center">
  <a href="https://visterainer.github.io/aidea-zotero/ja/"><img src="../../addon/content/icons/icon-96.png" width="72" height="72" alt="公式サイト" /></a><br />
  AIdea
</h1>

<p align="center">
  <a href="https://github.com/Visterainer/aidea-zotero/releases/latest"><img src="https://img.shields.io/github/v/release/Visterainer/aidea-zotero?label=AIdea&amp;color=1463b3&amp;labelColor=26344e" alt="AIdea の最新リリース" /></a>
  <a href="https://visterainer.github.io/aidea-zotero/guide/ja/"><img src="https://img.shields.io/badge/Zotero-7%E2%80%9310-178375?labelColor=26344e" alt="Zotero 7–10" /></a>
  <a href="https://github.com/Visterainer/aidea-zotero/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Visterainer/aidea-zotero/ci.yml?branch=master&amp;label=CI&amp;labelColor=26344e" alt="ビルドと単体テスト" /></a>
</p>

<p align="center">
  <strong>Zotero で使える無料の読書支援 AI</strong><br />
  PDF や EPUB を読みながら質問し、引用先で回答を確かめたり、対訳 PDF を作ったりできます。
</p>

<p align="center">
  <strong><a href="https://github.com/Visterainer/aidea-zotero/releases/latest">↓ ダウンロード</a></strong> ·
  <a href="#はじめに">はじめに</a> ·
  <a href="https://visterainer.github.io/aidea-zotero/guide/ja/">使い方</a><br />
  <sub>
    <a href="../../README.md">English</a>&thinsp;
    <a href="./README.zh-CN.md">简体中文</a>&thinsp;
    <a href="./README.zh-TW.md">繁體中文</a>&thinsp;
    <strong>日本語</strong>&thinsp;
    <a href="./README.ko.md">한국어</a>&thinsp;
    <a href="./README.fr.md">Français</a>
  </sub>
</p>

<p align="center">
  <a href="../../site/public/media/reader/window-chat-en-US.jpg"><img src="../../site/public/media/reader/window-chat-en-US.jpg" alt="左に Attention Is All You Need の図 2、右にスケーリングの理由を説明する AIdea の回答例。" width="100%" /></a><br />
  <sub>「なぜ内積を √dₖ で割るのか？」 · <a href="https://arxiv.org/html/1706.03762v7#S3.SS2.SSS1"><em>Attention Is All You Need</em> 第 3.2.1 節</a> · ローカルでのデモ</sub>
</p>

## はじめに

1. **インストール**　[最新の `.xpi` ファイル](https://github.com/Visterainer/aidea-zotero/releases/latest)をダウンロードします。Zotero 7–10 の **ツール → プラグイン** で歯車メニューを開き、ファイルからのインストールを選びます。ダウンロードしたファイルを指定して Zotero を再起動します。
2. **モデルを接続**　論文を開き、右側の AIdea パネルで [設定 → モデル設定](https://visterainer.github.io/aidea-zotero/guide/ja/#インストールとモデル接続) を開きます。ChatGPT や GitHub Copilot のアカウント、OpenAI 互換 API、Ollama や LM Studio で動かすローカルモデルを利用できます。
3. **質問する**　文章を選択して **テキストを追加** を押し、「この結論はどんな仮定に基づいていますか？」と質問します。回答の引用リンクから PDF のページや EPUB の章に戻り、原文を確認してから解説を Zotero のノートに保存できます。

## 読解と注釈

| AIdea の機能 | Zotero での使い方                                                                                                                                                             |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **出典**     | 入力欄右上の引用符ボタンで、次の回答から出典を付けるかどうかを切り替えます。過去の回答の出典は残ります。                                                                      |
| **比較**     | `@` を入力して同じライブラリの別の論文、ノート、過去のチャットを追加し、手法の違いを尋ねます。                                                                                |
| **図表**     | [スクリーンショットを添付](https://visterainer.github.io/aidea-zotero/guide/ja/#論文選択した文章図ファイルを添える)し、画像に対応したモデルに軸や凡例、数式の意味を尋ねます。 |
| **翻訳**     | 語句や段落を選び、[訳文](../../site/public/media/reader/window-selection-en-US.jpg)をノートや新しいハイライトのコメントに残せます。                                           |
| **要約**     | ショートカットで要点、研究手法、研究の限界を整理します。回答は Markdown、表、コード、LaTeX 数式に対応します。                                                                 |
| **著者**     | 設定で責任著者のプロフィール作成を有効にします。論文を 1 件以上選んで右クリックすると、文献ごとに出典付きの紹介をノートに保存できます。                                       |

## PDF の全文翻訳と一括翻訳

初回は **翻訳** タブで[翻訳環境をインストール](https://visterainer.github.io/aidea-zotero/guide/ja/#pdf-全文翻訳の設定)します。**訳文のみ**、または**原文と訳文を並べた対訳**を選び、PDF を元の文献に添付するか、フォルダーに書き出します。

<p align="center">
  <a href="../../site/public/media/factorminer-figure-1-en-zh.png"><img src="../../site/public/media/factorminer-figure-1-en-zh.png" alt="FactorMiner の図 1。左は英語の原図、右はラベルとキャプションを簡体字中国語に翻訳した図。" width="100%" /></a><br />
  <sub><em>FactorMiner</em> 図 1 · 英語と簡体字中国語 · <a href="../screenshots/translate_example_table.png">表の対訳例を見る</a></sub>
</p>

<details>
<summary><strong>一括翻訳、OCR、再開の手順</strong></summary>

- ライブラリで複数の論文を選択し、開始前に[対象の一覧](../../site/public/media/reader/translation-en-US.jpg)を確認できます。既定では指定した形式や保存先に足りないファイルだけを作成し、注釈付きの既存の訳文を残します。
- スキャンしたページは向きを補正してから OCR を行います。[詳細設定](https://visterainer.github.io/aidea-zotero/guide/ja/#翻訳の詳細設定)で表のレイアウトや用語集などを調整できます。
- 翻訳が完了して保存に失敗した場合は、Zotero の再起動後でも **Retry save** で完成済みのファイルを保存できます。翻訳中に Zotero を終了すると、そのジョブを最初からやり直す必要がある場合があります。

</details>

## モデルとプライバシー

AIdea はオープンソースのプラグインです。チャット履歴とライブラリごとのメモリーは端末に保存されます。選択したモデルのサービスがリクエストの内容を処理します。論文の全文が含まれることがあり、サービスによっては料金が発生します。

v4.3.1 以降、**選択範囲の翻訳**では既定で選択したテキストだけを送信します。文書の文脈を含めるかどうかは、モデルごとに設定できます。

表示言語は **13 言語**から選べます。翻訳先の言語は個別に指定できます。対応モデルでは、チャット、選択範囲の翻訳、PDF 全文翻訳ごとに[推論の強度を設定](https://visterainer.github.io/aidea-zotero/guide/ja/#推論の強度コンテキスト回答の書き方を設定する)できます。

<details>
<summary><strong>別のパソコンで会話を続ける</strong></summary>

[会話単位、文献単位、ライブラリ単位でエクスポート](../../site/public/media/reader/export-en-US.jpg)できます。JSON は本文と引用を保持し、ZIP にはスクリーンショットやアップロードしたファイルも含められます。インポート時に新しいメッセージを統合し、会話の分岐を保持します。元の文献とファイルを Zotero で別途同期すると、移行先でも引用から原文を開けます。

</details>

## サポートと開発

[公式サイト](https://visterainer.github.io/aidea-zotero/ja/) · [問題の解決](https://visterainer.github.io/aidea-zotero/guide/ja/#トラブルシューティング) · [不具合報告](https://github.com/Visterainer/aidea-zotero/issues/new?template=bug_report.yml) · [機能提案](https://github.com/Visterainer/aidea-zotero/issues/new?template=feature_request.yml) · [更新履歴](https://github.com/Visterainer/aidea-zotero/releases)

<details>
<summary><strong>ソースからのビルドと単体テスト</strong></summary>

Node.js 24 と npm を使い、リポジトリのルートで次のコマンドを実行します。

```sh
npm ci
npm run build
npm run test:unit
```

プラグインのインストールファイルは `.scaffold/build/` に生成されます。[ソースコード](../../src/)と[テスト](../../test/)も参照してください。

</details>

## スター数の推移

<p align="center">
  <a href="https://www.star-history.com/?repos=Visterainer%2Faidea-zotero&amp;type=date&amp;legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date&amp;theme=dark" />
      <img src="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date" alt="GitHub での AIdea のスター数の推移" width="680" />
    </picture>
  </a>
</p>

---

[AGPL-3.0-or-later](../../LICENSE) · Yile Wang 氏の [llm-for-zotero](https://github.com/yilewang/llm-for-zotero) をベースに開発 · [第三者の著作権表示](../../THIRD_PARTY_NOTICES.md)
