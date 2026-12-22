<h1 align="center">
  <a href="https://visterainer.github.io/aidea-zotero/ko/"><img src="../../addon/content/icons/icon-96.png" width="72" height="72" alt="공식 웹사이트" /></a><br />
  AIdea
</h1>

<p align="center">
  <a href="https://github.com/Visterainer/aidea-zotero/releases/latest"><img src="https://img.shields.io/github/v/release/Visterainer/aidea-zotero?label=AIdea&amp;color=1463b3&amp;labelColor=26344e" alt="AIdea 최신 릴리스" /></a>
  <a href="https://visterainer.github.io/aidea-zotero/guide/ko/"><img src="https://img.shields.io/badge/Zotero-7%E2%80%9310-178375?labelColor=26344e" alt="Zotero 7–10" /></a>
  <a href="https://github.com/Visterainer/aidea-zotero/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Visterainer/aidea-zotero/ci.yml?branch=master&amp;label=CI&amp;labelColor=26344e" alt="빌드 및 단위 테스트" /></a>
</p>

<p align="center">
  <strong>Zotero용 무료 오픈 소스 AI 읽기 도우미</strong><br />
  PDF와 EPUB을 읽으며 질문하고 출처를 확인하세요. 이중 언어 PDF도 만들 수 있습니다.
</p>

<p align="center">
  <strong><a href="https://github.com/Visterainer/aidea-zotero/releases/latest">↓ 다운로드</a></strong> ·
  <a href="#시작하기">시작하기</a> ·
  <a href="https://visterainer.github.io/aidea-zotero/guide/ko/">사용 설명서</a><br />
  <sub>
    <a href="../../README.md">English</a>&thinsp;
    <a href="./README.zh-CN.md">简体中文</a>&thinsp;
    <a href="./README.zh-TW.md">繁體中文</a>&thinsp;
    <a href="./README.ja.md">日本語</a>&thinsp;
    <strong>한국어</strong>&thinsp;
    <a href="./README.fr.md">Français</a>
  </sub>
</p>

<p align="center">
  <a href="../../site/public/media/reader/window-chat-en-US.jpg"><img src="../../site/public/media/reader/window-chat-en-US.jpg" alt="왼쪽에는 Attention Is All You Need의 그림 2가, 오른쪽에는 크기를 조정하는 이유를 설명하는 AIdea의 예시 답변이 보입니다." width="100%" /></a><br />
  <sub>“왜 내적을 √dₖ로 나누나요?” · <a href="https://arxiv.org/html/1706.03762v7#S3.SS2.SSS1"><em>Attention Is All You Need</em> 3.2.1절</a> · 로컬 데모</sub>
</p>

## 시작하기

1. **플러그인 설치**　[최신 `.xpi` 파일](https://github.com/Visterainer/aidea-zotero/releases/latest)을 내려받습니다. Zotero 7–10에서 **도구 → 플러그인**을 열고 톱니바퀴 메뉴에서 파일로 설치하는 옵션을 선택합니다. 내려받은 파일을 지정하고 Zotero를 다시 시작합니다.
2. **모델 연결**　논문을 열고 오른쪽 AIdea 패널에서 [설정 → 모델 설정](https://visterainer.github.io/aidea-zotero/guide/ko/#설치-및-모델-연결)으로 이동합니다. ChatGPT나 GitHub Copilot 계정으로 로그인하거나 OpenAI 호환 API를 연결합니다. Ollama나 LM Studio로 실행하는 로컬 모델도 사용할 수 있습니다.
3. **첫 질문**　문단을 선택하고 **텍스트 추가**를 누른 뒤 “이 결론에는 어떤 가정이 필요한가요?”라고 물어보세요. 답변의 인용 링크를 누르면 해당 PDF 페이지나 EPUB 장으로 돌아갑니다. 원문과 대조한 뒤 설명을 Zotero 노트에 저장하세요.

## 읽기와 주석

| AIdea 기능 | Zotero에서 사용하는 방법                                                                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **인용**   | 입력란 오른쪽 위의 따옴표 버튼으로 이후 답변에 출처를 표시할지 정합니다. 이전 답변의 인용은 그대로 남습니다.                                                                       |
| **비교**   | `@`를 입력해 같은 라이브러리의 다른 논문, 노트, 이전 대화를 추가하고 두 논문의 연구 방법이 어떻게 다른지 질문합니다.                                                               |
| **도표**   | [스크린샷을 첨부](https://visterainer.github.io/aidea-zotero/guide/ko/#논문과-문단-그림-파일-첨부)하고 이미지 입력을 지원하는 모델에 축이나 범례, 수식을 설명해 달라고 요청합니다. |
| **번역**   | 용어나 문단을 선택한 뒤 [번역문](../../site/public/media/reader/window-selection-en-US.jpg)을 노트에 추가하거나 새 하이라이트의 주석으로 저장합니다.                               |
| **요약**   | 단축 버튼으로 핵심 내용, 연구 방법, 한계를 정리합니다. 답변은 Markdown, 표, 코드, LaTeX 수식을 지원합니다.                                                                         |
| **저자**   | 설정에서 교신저자 소개 생성을 켭니다. 논문 한 편 이상을 선택하고 마우스 오른쪽 버튼을 눌러 각 문헌에 출처가 담긴 교신저자 소개 노트를 만듭니다.                                    |

## PDF 전체 번역과 일괄 번역

처음에는 **번역** 탭에서 [번역 환경을 설치](https://visterainer.github.io/aidea-zotero/guide/ko/#pdf-전문-번역-설정)하세요. **번역문만 있는 PDF** 또는 **원문과 번역문이 나란히 있는 PDF**를 만들 수 있습니다. 결과를 원래 문헌에 첨부하거나 폴더에 저장합니다.

<p align="center">
  <a href="../../site/public/media/factorminer-figure-1-en-zh.png"><img src="../../site/public/media/factorminer-figure-1-en-zh.png" alt="FactorMiner의 그림 1. 왼쪽은 영어 원본이고 오른쪽은 그림 속 명칭과 설명을 중국어 간체로 번역한 결과입니다." width="100%" /></a><br />
  <sub><em>FactorMiner</em> 그림 1 · 영어와 중국어 간체 · <a href="../screenshots/translate_example_table.png">표 번역 예시 보기</a></sub>
</p>

<details>
<summary><strong>일괄 번역, 스캔 문서 OCR, 작업 복구</strong></summary>

- 라이브러리에서 논문을 여러 편 선택하고 [번역할 목록](../../site/public/media/reader/translation-en-US.jpg)을 검토할 수 있습니다. 기본적으로 선택한 형식과 저장 위치에서 빠진 파일만 만들기 때문에 기존 번역본의 주석은 그대로 남습니다.
- 스캔한 페이지는 방향을 바로잡은 다음 OCR을 실행합니다. [고급 설정](https://visterainer.github.io/aidea-zotero/guide/ko/#고급-번역-옵션)에서 표의 레이아웃과 용어집 등을 조정할 수 있습니다.
- 번역을 마쳤지만 저장에 실패했다면 Zotero를 다시 시작한 뒤에도 **Retry save**를 눌러 완성된 파일을 저장할 수 있습니다. 번역 도중 Zotero를 종료하면 작업을 다시 시작해야 할 수 있습니다.

</details>

## 모델과 개인정보

AIdea는 대화 기록과 라이브러리별 메모리를 기기에 저장합니다. 선택한 모델 서비스는 요청에 포함된 내용을 처리하며 여기에는 논문 전문이 포함될 수 있습니다. 서비스에 따라 사용료가 부과될 수 있습니다.

v4.3.1부터 **선택 영역 번역**은 기본적으로 선택한 텍스트만 전송합니다. 문서의 문맥을 함께 보낼지는 모델별로 설정할 수 있습니다.

화면 언어는 **13개 언어** 중에서 선택하고 번역할 언어는 따로 지정할 수 있습니다. 모델이 지원하는 경우 대화, 선택 영역 번역, PDF 전체 번역의 [추론 강도](https://visterainer.github.io/aidea-zotero/guide/ko/#추론-강도와-문맥-한도-답변-지침-설정)를 각각 조정할 수 있습니다.

<details>
<summary><strong>다른 컴퓨터에서 대화 이어가기</strong></summary>

[현재 대화, 특정 논문의 모든 대화 또는 라이브러리 전체의 대화](../../site/public/media/reader/export-en-US.jpg)를 내보낼 수 있습니다. JSON은 텍스트와 인용을 보관하며 ZIP에는 스크린샷과 업로드한 파일도 담을 수 있습니다. 가져올 때 새 메시지를 병합하고 대화의 분기를 유지합니다. 원문 파일은 Zotero로 따로 동기화하세요. 다른 기기에서 문헌과 파일이 일치하면 인용 링크로 원문을 열 수 있습니다.

</details>

## 도움말 및 개발

[프로젝트 웹사이트](https://visterainer.github.io/aidea-zotero/ko/) · [문제 해결](https://visterainer.github.io/aidea-zotero/guide/ko/#오류-해결) · [버그 신고](https://github.com/Visterainer/aidea-zotero/issues/new?template=bug_report.yml) · [기능 제안](https://github.com/Visterainer/aidea-zotero/issues/new?template=feature_request.yml) · [변경 기록](https://github.com/Visterainer/aidea-zotero/releases)

<details>
<summary><strong>소스에서 빌드하고 단위 테스트 실행하기</strong></summary>

Node.js 24와 npm을 사용하여 저장소 루트에서 다음 명령을 실행하세요.

```sh
npm ci
npm run build
npm run test:unit
```

설치 파일은 `.scaffold/build/`에 생성됩니다. [소스 코드](../../src/)와 [테스트](../../test/)도 참고하세요.

</details>

## 스타 수 추이

<p align="center">
  <a href="https://www.star-history.com/?repos=Visterainer%2Faidea-zotero&amp;type=date&amp;legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date&amp;theme=dark" />
      <img src="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date" alt="GitHub에서 AIdea의 스타 수 변화" width="680" />
    </picture>
  </a>
</p>

---

[AGPL-3.0-or-later](../../LICENSE) · Yile Wang의 [llm-for-zotero](https://github.com/yilewang/llm-for-zotero)를 기반으로 개발 · [제3자 고지](../../THIRD_PARTY_NOTICES.md)
