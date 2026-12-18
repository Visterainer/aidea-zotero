import { assert } from "chai";

import {
  detectLinkBrand,
  extractUrlsFromText,
  isBlockedPrivateHost,
  isLoginOrChallengePage,
  isSafePublicHttpUrl,
  parseArxivIdFromUrl,
  parseDoiFromUrl,
  parseGithubRepoFromUrl,
  parseWikipediaFromUrl,
} from "../src/modules/webAccess/urlSafety";
import {
  extractHtmlMetadata,
  extractReadableContent,
  fetchBoundedDocument,
  readWebPage,
  resetPageReaderCooldowns,
} from "../src/modules/webAccess/pageReader";
import {
  classifySearchIntent,
  cleanSearchQuery,
  executeWebSearch,
  resetSearchProviderCooldowns,
  searchArxiv,
  searchDuckDuckGoLite,
  searchOpenAlex,
  searchSerper,
  searchWikipedia,
} from "../src/modules/webAccess/searchProviders";
import {
  buildNativeWebSources,
  canUseNativeWebSearch,
  prepareWebGrounding,
} from "../src/modules/webAccess/webGrounding";
import {
  extractUrlCitationsFromResponsesNode,
  isWebSearchToolRejection,
} from "../src/modules/webAccess/nativeSupport";
import {
  clearLinkCardCache,
  resolveLinkCard,
  resolveLinkCardsBatch,
} from "../src/modules/webAccess/cardResolver";
import {
  PANEL_I18N_WEB,
  WEB_ACCESS_SETTINGS_I18N,
} from "../src/modules/webAccess/i18n";
import { UI_LANGUAGE_OPTIONS } from "../src/modules/contextPanel/languages";
import { renderMarkdown, renderMarkdownForNote } from "../src/utils/markdown";
import {
  citationMarkdown,
  exportCitationMarkdown,
} from "../src/modules/contextPanel/citations";
import type { EvidenceRef } from "../src/modules/contextPanel/document/evidence";
import type {
  WebAccessSettings,
  WebFetchLike,
} from "../src/modules/webAccess/types";

function makeResponse(
  body: string,
  init: { status?: number; url?: string; contentType?: string } = {},
): Response {
  const status = init.status ?? 200;
  const headers = new Headers();
  headers.set("content-type", init.contentType ?? "text/html; charset=utf-8");
  const res = new Response(body, { status, headers });
  if (init.url) {
    Object.defineProperty(res, "url", { value: init.url, configurable: true });
  }
  return res;
}

describe("webAccess module", function () {
  beforeEach(function () {
    clearLinkCardCache();
    resetSearchProviderCooldowns();
    resetPageReaderCooldowns();
  });

  describe("urlSafety & SSRF protection", function () {
    it("blocks localhost, RFC1918, link-local, private IPv6, and non-HTTP schemes", function () {
      const blocked = [
        "http://localhost:8080/secret",
        "http://127.0.0.1/admin",
        "http://10.0.0.1/internal",
        "http://192.168.1.10/router",
        "http://172.16.0.5/private",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]:3000/",
        "http://[fc00::1]/",
        "http://[fe80::1]/",
        "http://[::ffff:127.0.0.1]/",
        "http://2130706433/",
        "http://intranet/wiki",
        "http://printer.local/",
        "https://user:pass@example.com/",
        "file:///etc/passwd",
        "javascript:alert(1)",
      ];
      for (const url of blocked) {
        assert.isFalse(isSafePublicHttpUrl(url), `expected blocked: ${url}`);
      }
      assert.isTrue(isBlockedPrivateHost("localhost"));
      assert.isTrue(isSafePublicHttpUrl("https://arxiv.org/abs/1706.03762"));
      assert.isTrue(isSafePublicHttpUrl("https://my.feishu.cn/docx/abc123"));
    });

    it("extracts URLs outside code spans while preserving balanced parentheses", function () {
      const text = [
        "请看这篇论文 https://arxiv.org/abs/1706.03762，以及百科：",
        "https://en.wikipedia.org/wiki/Attention_(machine_learning)。",
        "`https://ignored-inline.example.com/`",
        "```\nhttps://ignored-fenced.example.com/\n```",
        "(参考 https://github.com/Visterainer/aidea-zotero)",
      ].join("\n");
      const urls = extractUrlsFromText(text, 5);
      assert.deepEqual(urls, [
        "https://arxiv.org/abs/1706.03762",
        "https://en.wikipedia.org/wiki/Attention_(machine_learning)",
        "https://github.com/Visterainer/aidea-zotero",
      ]);
    });

    it("detects Feishu, arXiv, DOI, GitHub, Wikipedia, and PDF brands accurately", function () {
      assert.equal(
        detectLinkBrand("https://team.feishu.cn/docx/doxcn123").badge,
        "飞书文档",
      );
      assert.equal(
        detectLinkBrand("https://team.feishu.cn/wiki/wikcn123").badge,
        "飞书知识库",
      );
      assert.equal(
        detectLinkBrand("https://team.feishu.cn/base/bascn123").badge,
        "飞书多维表格",
      );
      assert.equal(
        detectLinkBrand("https://org.larksuite.com/sheets/sht123").badge,
        "Lark Sheet",
      );
      assert.equal(
        detectLinkBrand("https://arxiv.org/abs/2401.00001").brand,
        "arxiv",
      );
      assert.equal(
        detectLinkBrand("https://doi.org/10.1038/s41586-021-03819-2").brand,
        "doi",
      );
      assert.equal(
        detectLinkBrand("https://example.com/paper.pdf").brand,
        "pdf",
      );
      assert.equal(
        parseArxivIdFromUrl("https://arxiv.org/pdf/1706.03762v7.pdf"),
        "1706.03762v7",
      );
      assert.equal(
        parseDoiFromUrl("https://doi.org/10.1145/1234567.1234568"),
        "10.1145/1234567.1234568",
      );
      assert.deepEqual(
        parseGithubRepoFromUrl("https://github.com/Visterainer/aidea-zotero"),
        { owner: "Visterainer", repo: "aidea-zotero" },
      );
      assert.deepEqual(
        parseWikipediaFromUrl("https://zh.wikipedia.org/wiki/Transformer"),
        { lang: "zh", title: "Transformer" },
      );
    });

    it("identifies login redirects and anti-bot challenge pages", function () {
      assert.isTrue(
        isLoginOrChallengePage({
          initialUrl: "https://team.feishu.cn/docx/secret",
          finalUrl: "https://accounts.feishu.cn/accounts/page/login",
          title: "登录 - 飞书",
          status: 200,
        }),
      );
      assert.isTrue(
        isLoginOrChallengePage({
          title: "Just a moment...",
          status: 403,
        }),
      );
      assert.isFalse(
        isLoginOrChallengePage({
          initialUrl: "https://example.com/post",
          finalUrl: "https://example.com/post",
          title: "Attention Mechanisms Explained",
          status: 200,
        }),
      );
    });
  });

  describe("pageReader", function () {
    it("extracts HTML metadata and clean main article text without scripts/nav", function () {
      const html = `<!doctype html><html><head>
        <title>Fallback Title</title>
        <meta property="og:title" content="Graph RAG &amp; Retrieval" />
        <meta property="og:description" content="A concise guide to graph retrieval." />
        <meta property="og:site_name" content="Research Blog" />
      </head><body>
        <nav>Home | Pricing | Login</nav>
        <script>window.evil = true;</script>
        <article>
          <h1>Graph RAG &amp; Retrieval</h1>
          <p>Graph-based retrieval improves multi-hop reasoning across scientific literature.</p>
          <p>This paragraph explains evaluation benchmarks and latency trade-offs clearly.</p>
        </article>
        <footer>Copyright 2026</footer>
      </body></html>`;
      const meta = extractHtmlMetadata(
        html,
        "https://blog.example.com/graph-rag",
      );
      assert.equal(meta.title, "Graph RAG & Retrieval");
      assert.equal(meta.description, "A concise guide to graph retrieval.");
      assert.equal(meta.siteName, "Research Blog");

      const body = extractReadableContent(html, 2000);
      assert.include(
        body,
        "Graph-based retrieval improves multi-hop reasoning",
      );
      assert.notInclude(body, "window.evil");
      assert.notInclude(body, "Home | Pricing");
    });

    it("rejects redirects to private hosts and skips binary PDFs", async function () {
      const redirectFetch: WebFetchLike = async () =>
        makeResponse("secret", { url: "http://127.0.0.1:9000/secret" });
      const blocked = await fetchBoundedDocument("https://example.com/redir", {
        fetchImpl: redirectFetch,
      });
      assert.isFalse(blocked.ok);
      assert.include(blocked.error || "", "private");

      const pdfFetch: WebFetchLike = async () =>
        makeResponse("%PDF-1.7...", {
          url: "https://example.com/file.pdf",
          contentType: "application/pdf",
        });
      const pdfRes = await fetchBoundedDocument(
        "https://example.com/file.pdf",
        {
          fetchImpl: pdfFetch,
        },
      );
      assert.isTrue(pdfRes.isBinary);
      assert.equal(pdfRes.text, "");
    });

    it("validates destinations before following each public page redirect and limits loops", async function () {
      const visited: string[] = [];
      const fetchImpl: WebFetchLike = async (input, init) => {
        visited.push(String(input));
        assert.equal(init?.redirect, "manual");
        return new Response(null, {
          status: 302,
          headers: {
            Location: visited.length === 1 ? "/next" : "http://localhost/",
          },
        });
      };
      const result = await fetchBoundedDocument("https://example.com/start", {
        fetchImpl,
      });
      assert.isFalse(result.ok);
      assert.deepEqual(visited, [
        "https://example.com/start",
        "https://example.com/next",
      ]);
      let requests = 0;
      const loop = await fetchBoundedDocument("https://example.com/start", {
        fetchImpl: async () => {
          requests++;
          return new Response(null, {
            status: 301,
            headers: { location: "/start" },
          });
        },
      });
      assert.isFalse(loop.ok);
      assert.equal(requests, 6);
    });

    it("never forwards a configured search endpoint's redirects", async function () {
      let requests = 0;
      const result = await fetchBoundedDocument("http://localhost/search", {
        allowPrivateHost: true,
        fetchImpl: async (_input, init) => {
          assert.equal(init?.redirect, "error");
          requests++;
          return new Response(null, {
            status: 307,
            headers: { location: "https://example.com/" },
          });
        },
      });
      assert.isFalse(result.ok);
      assert.equal(requests, 1);
    });

    it("uses optional r.jina.ai fallback only when enabled on empty SPA pages", async function () {
      const calls: string[] = [];
      const mockFetch: WebFetchLike = async (input) => {
        const url = String(input);
        calls.push(url);
        if (url.startsWith("https://r.jina.ai/")) {
          return makeResponse(
            "Title: Dynamic Docs\n\nThis is the full rendered markdown content from a single page application for testing.",
            { url, contentType: "text/plain" },
          );
        }
        return makeResponse(
          "<html><head><title>App</title></head><body><div id='root'></div></body></html>",
          { url },
        );
      };

      const withoutJina = await readWebPage("https://spa.example.com/docs", {
        jinaFallback: false,
        fetchImpl: mockFetch,
      });
      assert.notInclude(calls.join(","), "r.jina.ai");
      assert.equal(withoutJina.title, "App");

      calls.length = 0;
      const withJina = await readWebPage("https://spa.example.com/docs", {
        jinaFallback: true,
        fetchImpl: mockFetch,
      });
      assert.isTrue(withJina.ok);
      assert.include(withJina.content, "full rendered markdown content");
      assert.isTrue(calls.some((u) => u.startsWith("https://r.jina.ai/")));
    });
  });

  describe("searchProviders & intent routing", function () {
    it("cleans conversational queries and disambiguates current-paper references", function () {
      assert.equal(
        cleanSearchQuery("请帮我联网搜索一下 Attention Is All You Need？"),
        "Attention Is All You Need",
      );
      assert.equal(
        cleanSearchQuery("这篇论文的后续工作有哪些？", "FlashAttention-2"),
        "FlashAttention-2 这篇论文的后续工作有哪些",
      );
      assert.equal(
        classifySearchIntent("Find recent survey papers on RAG benchmarks"),
        "academic",
      );
      assert.equal(
        classifySearchIntent("TypeScript github repository for PDF parsing"),
        "code",
      );
      assert.equal(
        classifySearchIntent("今天有什么最新科技新闻", { mode: "auto" }),
        "general",
      );
      assert.equal(
        classifySearchIntent("今天有什么最新科技新闻", { mode: "academic" }),
        "academic",
      );
    });

    it("parses OpenAlex, arXiv, Wikipedia, Serper, and trips circuit breaker on DDG 202", async function () {
      const openAlexFetch: WebFetchLike = async () =>
        makeResponse(
          JSON.stringify({
            results: [
              {
                display_name: "Attention Is All You Need",
                doi: "https://doi.org/10.48550/arXiv.1706.03762",
                publication_year: 2017,
                cited_by_count: 130000,
                primary_location: {
                  landing_page_url: "https://arxiv.org/abs/1706.03762",
                  source: { display_name: "NeurIPS" },
                },
                authorships: [{ author: { display_name: "Ashish Vaswani" } }],
                abstract_inverted_index: {
                  Transformers: [0],
                  replace: [1],
                  recurrence: [2],
                },
              },
            ],
          }),
          { contentType: "application/json" },
        );
      const oa = await searchOpenAlex("attention", 2, undefined, openAlexFetch);
      assert.lengthOf(oa, 1);
      assert.equal(oa[0].title, "Attention Is All You Need");
      assert.equal(oa[0].snippet, "Transformers replace recurrence");
      assert.equal(oa[0].citationCount, 130000);

      const arxivFetch: WebFetchLike = async () =>
        makeResponse(
          `<feed><entry><id>https://arxiv.org/abs/2401.00001</id><title>Test Paper</title><summary>Great summary.</summary><published>2024-01-02T00:00:00Z</published><author><name>Jane Doe</name></author></entry></feed>`,
          { contentType: "application/atom+xml" },
        );
      const ax = await searchArxiv("test", 2, undefined, arxivFetch);
      assert.lengthOf(ax, 1);
      assert.equal(ax[0].authors, "Jane Doe");
      assert.equal(ax[0].year, "2024");

      const wikiFetch: WebFetchLike = async () =>
        makeResponse(
          JSON.stringify({
            query: {
              search: [
                {
                  title: "Transformer",
                  snippet: "A <span>deep learning</span> model.",
                },
              ],
            },
          }),
          { contentType: "application/json" },
        );
      const wk = await searchWikipedia("Transformer", 1, undefined, wikiFetch);
      assert.lengthOf(wk, 1);
      assert.equal(wk[0].source, "Wikipedia");
      assert.equal(wk[0].snippet, "A deep learning model.");

      const serperFetch: WebFetchLike = async (url) => {
        assert.equal(String(url), "https://google.serper.dev/scholar");
        return makeResponse(
          JSON.stringify({
            organic: [
              {
                title: "Scholar Hit",
                link: "https://scholar.example.org/paper",
                snippet: "Scholar snippet",
                year: 2025,
                citedBy: 42,
              },
            ],
          }),
          { contentType: "application/json" },
        );
      };
      const sp = await searchSerper(
        "rag",
        "key-123",
        { scholar: true },
        undefined,
        serperFetch,
      );
      assert.lengthOf(sp, 1);
      assert.equal(sp[0].source, "Google Scholar");
      assert.equal(sp[0].citationCount, 42);

      let ddgCalls = 0;
      const ddgChallengeFetch: WebFetchLike = async () => {
        ddgCalls += 1;
        return makeResponse("anomaly-modal", { status: 202 });
      };
      const first = await searchDuckDuckGoLite(
        "test",
        3,
        undefined,
        ddgChallengeFetch,
      );
      const second = await searchDuckDuckGoLite(
        "test",
        3,
        undefined,
        ddgChallengeFetch,
      );
      assert.lengthOf(first, 0);
      assert.lengthOf(second, 0);
      assert.equal(ddgCalls, 1, "circuit breaker should prevent repeat hits");
    });

    it("degrades gracefully without throwing when all search sources fail", async function () {
      const failingFetch: WebFetchLike = async () => {
        throw new Error("network down");
      };
      const res = await executeWebSearch({
        question: "latest LLM benchmarks",
        mode: "auto",
        fetchImpl: failingFetch,
      });
      assert.isTrue(res.degraded);
      assert.deepEqual(res.results, []);
    });
  });

  describe("nativeSupport & webGrounding", function () {
    const baseSettings: WebAccessSettings = {
      mode: "auto",
      provider: "auto",
      apiKey: "",
      searxngUrl: "",
      linkCardsEnabled: true,
      readPastedUrls: true,
      jinaFallbackEnabled: false,
    };

    it("enables native web_search only on Codex/Responses endpoints in zero-config auto mode", function () {
      assert.isTrue(
        canUseNativeWebSearch({
          apiBase: "oauth://openai-codex",
          model: "gpt-5.4",
          settings: baseSettings,
        }),
      );
      assert.isTrue(
        canUseNativeWebSearch({
          apiBase: "https://api.openai.com/v1/responses",
          model: "gpt-5",
          settings: baseSettings,
        }),
      );
      assert.isFalse(
        canUseNativeWebSearch({
          apiBase: "https://api.deepseek.com/v1",
          model: "deepseek-chat",
          settings: baseSettings,
        }),
      );
      assert.isFalse(
        canUseNativeWebSearch({
          apiBase: "oauth://openai-codex",
          model: "gpt-5.4",
          settings: { ...baseSettings, mode: "academic" },
        }),
      );
      assert.isFalse(
        canUseNativeWebSearch({
          apiBase: "oauth://openai-codex",
          model: "gpt-5.4",
          settings: { ...baseSettings, provider: "serper", apiKey: "k" },
        }),
      );
      const unsupported = new Set(["oauth://openai-codex"]);
      assert.isFalse(
        canUseNativeWebSearch({
          apiBase: "oauth://openai-codex",
          model: "gpt-5.4",
          settings: baseSettings,
          unsupportedCache: unsupported,
        }),
      );
    });

    it("extracts Responses API url_citation annotations and detects tool rejection", function () {
      const citations = extractUrlCitationsFromResponsesNode({
        type: "response.output_text.annotation.added",
        annotation: {
          type: "url_citation",
          url: "https://arxiv.org/abs/1706.03762",
          title: "Attention Is All You Need",
          start_index: 10,
          end_index: 30,
        },
      });
      assert.lengthOf(citations, 1);
      const sources = buildNativeWebSources(citations);
      assert.lengthOf(sources, 1);
      assert.equal(sources[0].domain, "arxiv.org");

      assert.isTrue(
        isWebSearchToolRejection(
          400,
          "Tool type 'web_search' is not supported",
        ),
      );
      assert.isFalse(
        isWebSearchToolRejection(500, "web_search internal error"),
      );
      assert.isFalse(
        isWebSearchToolRejection(400, "Invalid reasoning effort level"),
      );
    });

    it("grounds pasted URLs and search hits into bounded EvidenceRef citations", async function () {
      const mockFetch: WebFetchLike = async (input) => {
        const url = String(input);
        if (url.includes("export.arxiv.org")) {
          return makeResponse(
            `<feed><entry><id>https://arxiv.org/abs/1706.03762</id><title>Attention Is All You Need</title><summary>We propose the Transformer architecture based solely on attention mechanisms.</summary><published>2017-06-12T00:00:00Z</published><author><name>Ashish Vaswani</name></author></entry></feed>`,
            { contentType: "application/atom+xml" },
          );
        }
        return makeResponse(
          JSON.stringify({ results: [], query: { search: [] } }),
          {
            contentType: "application/json",
          },
        );
      };

      const grounded = await prepareWebGrounding({
        question: "请总结这篇论文 https://arxiv.org/abs/1706.03762",
        settings: { ...baseSettings, mode: "academic" },
        tokenBudget: 1200,
        fetchImpl: mockFetch,
      });
      assert.isFalse(grounded.degraded);
      assert.equal(grounded.readUrlCount, 1);
      assert.isAtLeast(grounded.evidenceRefs.length, 1);
      assert.equal(grounded.evidenceRefs[0].kind, "web");
      assert.include(
        grounded.contextText,
        `[[cite:${grounded.evidenceRefs[0].id}]]`,
      );
      assert.include(grounded.contextText, "Attention Is All You Need");
    });
  });

  describe("cardResolver & Feishu downgrade", function () {
    it("gracefully downgrades Feishu login wall to a brand card without login title", async function () {
      const feishuLoginFetch: WebFetchLike = async () =>
        makeResponse(
          "<html><head><title>登录 - 飞书</title></head><body>请先登录</body></html>",
          {
            status: 200,
            url: "https://accounts.feishu.cn/accounts/page/login?redirect_uri=x",
          },
        );

      const card = await resolveLinkCard(
        "https://acme.feishu.cn/docx/doxcn123456",
        {
          fallbackTitle: "Q4 论文阅读计划",
          fetchImpl: feishuLoginFetch,
        },
      );
      assert.equal(card.brand, "feishu");
      assert.equal(card.badge, "飞书文档");
      assert.equal(card.title, "Q4 论文阅读计划");
      assert.notInclude(card.title, "登录");
      assert.isTrue(card.degraded);
    });

    it("keeps case-sensitive resources distinct in caches and native citations", async function () {
      const urls = [
        "https://example.com/Case?id=A",
        "https://example.com/case?id=a",
      ];
      const fetchImpl: WebFetchLike = async (url) =>
        makeResponse("<title>" + new URL(String(url)).pathname + "</title>");
      for (const url of urls)
        assert.equal((await resolveLinkCard(url, { fetchImpl })).url, url);
      assert.deepEqual(
        buildNativeWebSources(urls.map((url) => ({ url }))).map((s) => s.url),
        urls,
      );
    });

    it("replaces a 503 placeholder with current metadata without fetching, and retries expired failures only when online", async function () {
      let count = 0;
      const url = "https://papers.example.org/synthetic";
      const card = await resolveLinkCard(url, {
        fetchImpl: async () => makeResponse("", { status: 503 }),
      });
      assert.isTrue(card.degraded);
      const fetchImpl = async () => {
        count++;
        return makeResponse("<title>Live</title>");
      };
      const options = { cachedCards: [card], fetchImpl };
      clearLinkCardCache();
      assert.isTrue((await resolveLinkCard(url, options)).degraded);
      card.fetchedAt = Date.now() - 24 * 60 * 60000;
      const second = await resolveLinkCard(url, {
        ...options,
        webSources: [
          {
            url,
            title: "Correct title",
            domain: "papers.example.org",
            source: "OpenAlex",
          },
        ],
      });
      assert.equal(second.title, "Correct title");
      assert.isFalse(second.degraded);
      clearLinkCardCache();
      const g = globalThis as any,
        prior = g.Services;
      try {
        g.Services = { io: { offline: true } };
        assert.isTrue((await resolveLinkCard(url, options)).degraded);
        assert.equal(count, 0);
        g.Services.io.offline = false;
        assert.equal((await resolveLinkCard(url, options)).title, "Live");
        assert.equal(count, 1);
      } finally {
        g.Services = prior;
        clearLinkCardCache();
      }
    });

    it("reuses persisted linkCards and webSources with zero network fetches", async function () {
      let fetchCount = 0;
      const countingFetch: WebFetchLike = async () => {
        fetchCount += 1;
        return makeResponse("<html><head><title>Live</title></head></html>");
      };
      const cards = await resolveLinkCardsBatch(
        [
          { url: "https://cached.example.com/a" },
          { url: "https://sourced.example.com/b" },
        ],
        {
          cachedCards: [
            {
              url: "https://cached.example.com/a",
              title: "Cached Card A",
              domain: "cached.example.com",
              brand: "web",
              badge: "Web",
            },
          ],
          webSources: [
            {
              url: "https://sourced.example.com/b",
              title: "Grounded Paper B",
              domain: "sourced.example.com",
              source: "OpenAlex",
              year: "2025",
              citationCount: 88,
            },
          ],
          fetchImpl: countingFetch,
        },
      );
      assert.equal(fetchCount, 0);
      assert.lengthOf(cards, 2);
      assert.equal(cards[0].title, "Cached Card A");
      assert.equal(cards[1].title, "Grounded Paper B");
      assert.include(cards[1].badge || "", "2025");
    });
  });

  describe("markdown bare URLs & web citation export", function () {
    it("auto-links bare URLs cleanly without touching code, math, or trailing punctuation", function () {
      const html = renderMarkdown(
        "查看 https://example.com/a?x=1&y=2。另见 `https://code.example.com` 和 [官网](https://docs.example.com)。",
      );
      assert.include(
        html,
        '<a href="https://example.com/a?x=1&amp;y=2" target="_blank" rel="noopener">https://example.com/a?x=1&amp;y=2</a>。',
      );
      assert.include(html, "<code>https://code.example.com</code>");
      assert.include(
        html,
        '<a href="https://docs.example.com" target="_blank" rel="noopener">官网</a>',
      );

      const noteHtml = renderMarkdownForNote(
        "Ref: https://en.wikipedia.org/wiki/Attention_(machine_learning)",
      );
      assert.include(
        noteHtml,
        'href="https://en.wikipedia.org/wiki/Attention_(machine_learning)"',
      );
    });

    it("renders and exports citation destinations with parentheses", async function () {
      const url = "https://en.wikipedia.org/wiki/Attention_(machine_learning)";
      const refs: EvidenceRef[] = [
        { id: "w1", itemId: 0, kind: "web", title: "Attention", text: "", url },
      ];
      const encoded =
        "https://en.wikipedia.org/wiki/Attention_%28machine_learning%29";
      assert.include(
        renderMarkdown(citationMarkdown("[[cite:w1]]", refs)),
        'href="' + encoded + '"',
      );
      assert.include(
        await exportCitationMarkdown("[[cite:w1]]", refs),
        encoded,
      );
    });

    it("exports web EvidenceRef citations as standard markdown links", async function () {
      const refs: EvidenceRef[] = [
        {
          id: "w1_abc123",
          itemId: 0,
          title: "Attention Is All You Need",
          kind: "web",
          url: "https://arxiv.org/abs/1706.03762",
          domain: "arxiv.org",
          source: "arXiv",
          text: "Transformer summary",
        },
      ];
      const uiMd = citationMarkdown("See [[cite:w1_abc123]].", refs, false);
      assert.equal(
        uiMd,
        "See [Attention Is All You Need · arxiv.org](https://arxiv.org/abs/1706.03762).",
      );
      const exported = await exportCitationMarkdown(
        "See [[cite:w1_abc123]].",
        refs,
      );
      assert.equal(
        exported,
        "See [Attention Is All You Need](https://arxiv.org/abs/1706.03762).",
      );
    });
  });

  describe("13-language web access i18n coverage", function () {
    it("provides non-empty web panel and settings copy for every supported language", function () {
      for (const { uiCode } of UI_LANGUAGE_OPTIONS) {
        const panel = PANEL_I18N_WEB[uiCode];
        const settings = WEB_ACCESS_SETTINGS_I18N[uiCode];
        assert.isObject(panel, uiCode);
        assert.isObject(settings, uiCode);
        assert.isAbove(panel.webAccessTitle.trim().length, 0, uiCode);
        assert.isAbove(panel.webFoundSources(3).trim().length, 0, uiCode);
        assert.isAbove(panel.webSourcesTitle(2).trim().length, 0, uiCode);
        assert.isAbove(settings.sectionTitle.trim().length, 0, uiCode);
        assert.isAbove(settings.providerAuto.trim().length, 0, uiCode);
      }
    });
  });
});
