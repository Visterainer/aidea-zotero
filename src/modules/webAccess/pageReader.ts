import { fetchPublicPageHop } from "./publicPageTransport";
import type { WebFetchLike } from "./types";
import {
  detectLinkBrand,
  getDisplayDomain,
  isLoginOrChallengePage,
  isSafePublicHttpUrl,
  parseArxivIdFromUrl,
  parseDoiFromUrl,
  parseGithubRepoFromUrl,
  parseWikipediaFromUrl,
} from "./urlSafety";

export type BoundedFetchResult = {
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  text: string;
  truncated: boolean;
  isBinary: boolean;
  error?: string;
};

export type ExtractedHtmlMetadata = {
  title: string;
  description: string;
  siteName: string;
  author?: string;
  publishedTime?: string;
};

export type WebPageReadResult = {
  ok: boolean;
  url: string;
  finalUrl: string;
  domain: string;
  title: string;
  description: string;
  siteName: string;
  content: string;
  authors?: string;
  year?: string;
  venue?: string;
  citationCount?: number;
  doi?: string;
  degraded?: boolean;
  reason?: string;
};

const DEFAULT_HEAD_MAX_BYTES = 64 * 1024;
const DEFAULT_PAGE_MAX_BYTES = 512 * 1024;
const DEFAULT_PAGE_TIMEOUT_MS = 8000;
const JINA_COOLDOWN_MS = 10 * 60 * 1000;

let jinaCooldownUntil = 0;

export function resetPageReaderCooldowns(): void {
  jinaCooldownUntil = 0;
}

export function getWebFetch(override?: WebFetchLike): WebFetchLike {
  if (override) return override;
  const fromGlobal = (globalThis as { fetch?: WebFetchLike }).fetch;
  if (typeof fromGlobal === "function") return fromGlobal.bind(globalThis);
  const fromToolkit =
    typeof ztoolkit !== "undefined"
      ? (ztoolkit?.getGlobal?.("fetch") as WebFetchLike | undefined)
      : undefined;
  if (typeof fromToolkit === "function") return fromToolkit;
  throw new Error("fetch is not available in this runtime");
}

function getAbortControllerCtor(): typeof AbortController {
  const fromGlobal = (
    globalThis as { AbortController?: typeof AbortController }
  ).AbortController;
  if (typeof fromGlobal === "function") return fromGlobal;
  const fromToolkit =
    typeof ztoolkit !== "undefined"
      ? (ztoolkit?.getGlobal?.("AbortController") as
          typeof AbortController | undefined)
      : undefined;
  if (typeof fromToolkit === "function") return fromToolkit;
  return AbortController;
}

export function decodeHtmlEntities(input: string): string {
  if (!input) return "";
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    });
}

export function normalizeCompactText(input: string): string {
  return decodeHtmlEntities(String(input || ""))
    .replace(/\u00a0/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isBinaryContentType(contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (!ct) return false;
  if (
    ct.includes("text/") ||
    ct.includes("json") ||
    ct.includes("xml") ||
    ct.includes("xhtml")
  ) {
    return false;
  }
  return (
    ct.includes("application/pdf") ||
    ct.includes("image/") ||
    ct.includes("video/") ||
    ct.includes("audio/") ||
    ct.includes("application/octet-stream") ||
    ct.includes("application/zip") ||
    ct.includes("font/")
  );
}

async function readResponseTextBounded(
  res: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<{ text: string; truncated: boolean }> {
  if (res.body && typeof res.body.getReader === "function") {
    const reader =
      res.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
    const decoder = new TextDecoder("utf-8");
    const chunks: string[] = [];
    let totalBytes = 0;
    let truncated = false;
    try {
      while (true) {
        if (signal?.aborted) {
          truncated = true;
          break;
        }
        const { value, done } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        const remaining = maxBytes - totalBytes;
        if (value.byteLength >= remaining) {
          chunks.push(
            decoder.decode(value.subarray(0, remaining), { stream: false }),
          );
          totalBytes += remaining;
          truncated = true;
          break;
        }
        chunks.push(decoder.decode(value, { stream: true }));
        totalBytes += value.byteLength;
      }
      if (!truncated) {
        chunks.push(decoder.decode());
      }
    } finally {
      if (truncated || signal?.aborted) {
        await reader.cancel().catch(() => undefined);
      }
      try {
        reader.releaseLock();
      } catch {
        /* ignore */
      }
    }
    return { text: chunks.join(""), truncated };
  }

  const raw = await res.text();
  if (raw.length > maxBytes) {
    return { text: raw.slice(0, maxBytes), truncated: true };
  }
  return { text: raw, truncated: false };
}

export async function fetchBoundedDocument(
  url: string,
  options: {
    maxBytes?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
    accept?: string;
    headers?: Record<string, string>;
    /** Set only for the configured SearXNG endpoint; redirects are disabled. */
    allowPrivateHost?: boolean;
    /** Only for fixed provider API endpoints constructed by the plugin. */
    providerEndpoint?: boolean;
    fetchImpl?: WebFetchLike;
  } = {},
): Promise<BoundedFetchResult> {
  const publicPage = !options.providerEndpoint && !options.allowPrivateHost;
  if (
    (!options.allowPrivateHost && !isSafePublicHttpUrl(url)) ||
    !/^https?:\/\//i.test(url)
  ) {
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      contentType: "",
      text: "",
      truncated: false,
      isBinary: false,
      error: "Blocked unsafe or private URL",
    };
  }
  if (options.signal?.aborted) {
    const err = new Error("Aborted");
    err.name = "AbortError";
    throw err;
  }

  const AbortCtor = getAbortControllerCtor();
  const controller = new AbortCtor();
  const timeoutMs = options.timeoutMs ?? DEFAULT_PAGE_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_PAGE_MAX_BYTES;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    let current = new URL(url);
    if (current.username || current.password)
      throw new Error("Blocked URL credentials");
    const accept =
      options.accept ||
      "text/html,application/xhtml+xml,application/json,application/xml;q=0.9,*/*;q=0.8";
    let res: Response;
    for (let hop = 0; ; hop++) {
      if (controller.signal.aborted) throw new Error("Aborted");
      if (!options.allowPrivateHost && !isSafePublicHttpUrl(current.href))
        throw new Error("Blocked unsafe or private URL");
      res =
        publicPage && !options.fetchImpl
          ? await fetchPublicPageHop(
              current,
              controller.signal,
              maxBytes,
              accept,
            )
          : await getWebFetch(options.fetchImpl)(current.href, {
              method: "GET",
              redirect: publicPage ? "manual" : "error",
              credentials: "omit",
              signal: controller.signal,
              headers: {
                Accept: accept,
                "User-Agent":
                  "AIdea-Zotero/4.0 (+https://github.com/Visterainer/aidea-zotero)",
                ...options.headers,
              },
            });
      if (![301, 302, 303, 307, 308].includes(res.status)) break;
      await res.body?.cancel?.().catch(() => undefined);
      const location = res.headers.get("location");
      if (!publicPage || !location || hop >= 5)
        throw new Error("Page redirect refused");
      current = new URL(location, current.href);
    }
    const finalUrl = res.url || current.href;
    if (
      (!options.allowPrivateHost && !isSafePublicHttpUrl(finalUrl)) ||
      (options.allowPrivateHost && new URL(finalUrl).origin !== current.origin)
    ) {
      await res.body?.cancel?.().catch(() => undefined);
      return {
        ok: false,
        status: res.status,
        finalUrl,
        contentType: "",
        text: "",
        truncated: false,
        isBinary: false,
        error: "Redirected to blocked or private host",
      };
    }

    const contentType = res.headers?.get?.("content-type") || "";
    if (isBinaryContentType(contentType)) {
      await res.body?.cancel?.().catch(() => undefined);
      return {
        ok: res.ok,
        status: res.status,
        finalUrl,
        contentType,
        text: "",
        truncated: false,
        isBinary: true,
      };
    }

    const { text, truncated } = await readResponseTextBounded(
      res,
      maxBytes,
      controller.signal,
    );
    return {
      ok: res.ok,
      status: res.status,
      finalUrl,
      contentType,
      text,
      truncated,
      isBinary: false,
      error: res.ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err) {
    if (options.signal?.aborted) {
      throw err;
    }
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      contentType: "",
      text: "",
      truncated: false,
      isBinary: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

function getDOMParserCtor(): typeof DOMParser | null {
  const fromGlobal = (globalThis as { DOMParser?: typeof DOMParser }).DOMParser;
  if (typeof fromGlobal === "function") return fromGlobal;
  const fromToolkit =
    typeof ztoolkit !== "undefined"
      ? (ztoolkit?.getGlobal?.("DOMParser") as typeof DOMParser | undefined)
      : undefined;
  return typeof fromToolkit === "function" ? fromToolkit : null;
}

function parseMetaTagsFallback(html: string): Map<string, string> {
  const map = new Map<string, string>();
  const head = html.slice(0, DEFAULT_HEAD_MAX_BYTES);
  const metaRegex = /<meta\s+([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRegex.exec(head)) !== null) {
    const attrs = match[1];
    const keyMatch = attrs.match(
      /(?:property|name)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/i,
    );
    const contentMatch = attrs.match(
      /content\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i,
    );
    const key = (keyMatch?.[1] || keyMatch?.[2] || keyMatch?.[3] || "")
      .trim()
      .toLowerCase();
    const content = (
      contentMatch?.[1] ||
      contentMatch?.[2] ||
      contentMatch?.[3] ||
      ""
    ).trim();
    if (key && content && !map.has(key)) {
      map.set(key, decodeHtmlEntities(content));
    }
  }
  return map;
}

export function extractHtmlMetadata(
  html: string,
  baseUrl: string,
): ExtractedHtmlMetadata {
  const domain = getDisplayDomain(baseUrl);
  const DOMParserCtor = getDOMParserCtor();
  if (DOMParserCtor) {
    try {
      const parser = new DOMParserCtor();
      const doc = parser.parseFromString(
        html.slice(0, DEFAULT_HEAD_MAX_BYTES * 2),
        "text/html",
      );
      const getMeta = (...keys: string[]): string => {
        for (const key of keys) {
          const el =
            doc.querySelector(`meta[property="${key}"]`) ||
            doc.querySelector(`meta[name="${key}"]`);
          const content = el?.getAttribute("content")?.trim();
          if (content) return normalizeCompactText(content);
        }
        return "";
      };
      const title =
        getMeta("og:title", "twitter:title", "citation_title") ||
        normalizeCompactText(doc.querySelector("title")?.textContent || "") ||
        normalizeCompactText(doc.querySelector("h1")?.textContent || "");
      const description = getMeta(
        "og:description",
        "twitter:description",
        "description",
        "citation_abstract",
      );
      const siteName = getMeta("og:site_name", "application-name") || domain;
      const author =
        getMeta("author", "citation_author", "article:author") || undefined;
      const publishedTime =
        getMeta(
          "article:published_time",
          "citation_publication_date",
          "citation_date",
          "pubdate",
        ) || undefined;
      return { title, description, siteName, author, publishedTime };
    } catch {
      /* fall through to regex extractor */
    }
  }

  const metas = parseMetaTagsFallback(html);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const stripTags = (s: string) => s.replace(/<[^>]+>/g, " ");
  const title = normalizeCompactText(
    metas.get("og:title") ||
      metas.get("twitter:title") ||
      metas.get("citation_title") ||
      (titleMatch ? stripTags(titleMatch[1]) : "") ||
      (h1Match ? stripTags(h1Match[1]) : ""),
  );
  const description = normalizeCompactText(
    metas.get("og:description") ||
      metas.get("twitter:description") ||
      metas.get("description") ||
      metas.get("citation_abstract") ||
      "",
  );
  const siteName = normalizeCompactText(
    metas.get("og:site_name") || metas.get("application-name") || domain,
  );
  const author =
    normalizeCompactText(
      metas.get("author") ||
        metas.get("citation_author") ||
        metas.get("article:author") ||
        "",
    ) || undefined;
  const publishedTime =
    normalizeCompactText(
      metas.get("article:published_time") ||
        metas.get("citation_publication_date") ||
        metas.get("citation_date") ||
        "",
    ) || undefined;
  return { title, description, siteName, author, publishedTime };
}

function scoreContainerDom(el: Element): number {
  const paragraphs = Array.from(
    el.querySelectorAll("p, li, pre, blockquote"),
  ) as Element[];
  if (!paragraphs.length) {
    return (el.textContent || "").trim().length * 0.2;
  }
  let score = 0;
  for (const p of paragraphs) {
    const text = (p.textContent || "").trim();
    if (text.length < 25) continue;
    score += Math.min(text.length, 600);
    if (p.tagName === "P") score += 40;
  }
  const anchors = Array.from(el.querySelectorAll("a")) as Element[];
  const linkTextLen = anchors.reduce(
    (sum, a) => sum + (a.textContent || "").trim().length,
    0,
  );
  const totalLen = Math.max(1, (el.textContent || "").trim().length);
  const linkDensity = linkTextLen / totalLen;
  return score * Math.max(0.1, 1 - linkDensity * 0.85);
}

function collectCleanTextFromDom(root: Element): string {
  const blocks: string[] = [];
  const blockNodes = Array.from(
    root.querySelectorAll("h1, h2, h3, h4, p, li, blockquote, pre"),
  ) as Element[];
  if (blockNodes.length > 0) {
    const seen = new Set<string>();
    for (const node of blockNodes) {
      const text = normalizeCompactText(node.textContent || "");
      if (text.length < 2) continue;
      if (seen.has(text)) continue;
      seen.add(text);
      blocks.push(text);
    }
    return blocks.join("\n\n");
  }
  return normalizeCompactText(root.textContent || "");
}

/**
 * Readability-style main content extractor using Zotero's native Gecko DOMParser
 * when available, with a clean structural fallback for headless Node tests.
 */
export function extractReadableContent(html: string, maxChars = 6000): string {
  if (!html || !html.trim()) return "";
  const DOMParserCtor = getDOMParserCtor();
  if (DOMParserCtor) {
    try {
      const parser = new DOMParserCtor();
      const doc = parser.parseFromString(html, "text/html");
      const removeSelectors = [
        "script",
        "style",
        "noscript",
        "iframe",
        "svg",
        "canvas",
        "nav",
        "footer",
        "aside",
        "form",
        "template",
        "[aria-hidden='true']",
        "[role='navigation']",
        "[role='banner']",
        "[role='contentinfo']",
      ];
      for (const el of Array.from(
        doc.querySelectorAll(removeSelectors.join(",")),
      ) as Element[]) {
        el.remove();
      }

      const preferred =
        doc.querySelector("article") ||
        doc.querySelector("main") ||
        doc.querySelector("[role='main']");
      let best: Element | null = preferred;
      if (!best || (best.textContent || "").trim().length < 180) {
        const candidates = (
          Array.from(
            doc.querySelectorAll("article, main, section, div"),
          ) as Element[]
        ).slice(0, 120);
        let bestScore = best ? scoreContainerDom(best) : 0;
        for (const candidate of candidates) {
          const score = scoreContainerDom(candidate);
          if (score > bestScore) {
            bestScore = score;
            best = candidate;
          }
        }
      }
      const target = best || doc.body;
      const text = target ? collectCleanTextFromDom(target) : "";
      return text.slice(0, maxChars).trim();
    } catch {
      /* fall through to regex extractor */
    }
  }

  let body = html;
  const articleMatch =
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
    html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) ||
    html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (articleMatch) {
    body = articleMatch[1];
  }
  const cleaned = body
    .replace(
      /<(script|style|noscript|svg|iframe|nav|footer|aside|form|template)\b[^>]*>[\s\S]*?<\/\1>/gi,
      " ",
    )
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<\/(?:p|div|section|article|h[1-6]|li|blockquote|pre|tr|br)>/gi,
      "\n",
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => normalizeCompactText(line))
    .filter((line) => line.length >= 2);
  return lines.join("\n\n").slice(0, maxChars).trim();
}

export function extractArxivXmlEntry(xml: string): {
  title: string;
  summary: string;
  authors: string;
  year: string;
  url: string;
} | null {
  const entryMatch = xml.match(/<entry\b[^>]*>([\s\S]*?)<\/entry>/i);
  if (!entryMatch) return null;
  const entry = entryMatch[1];
  const pickTag = (tag: string) => {
    const m = entry.match(
      new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"),
    );
    return m ? normalizeCompactText(m[1].replace(/<[^>]+>/g, " ")) : "";
  };
  const title = pickTag("title");
  if (!title) return null;
  const summary = pickTag("summary");
  const published = pickTag("published");
  const year = published.slice(0, 4);
  const url = pickTag("id");
  const authors: string[] = [];
  const authorRegex =
    /<author\b[^>]*>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi;
  let m: RegExpExecArray | null;
  while ((m = authorRegex.exec(entry)) !== null) {
    const name = normalizeCompactText(m[1]);
    if (name) authors.push(name);
    if (authors.length >= 4) break;
  }
  const authorStr =
    authors.length > 3
      ? `${authors.slice(0, 3).join(", ")} et al.`
      : authors.join(", ");
  return { title, summary, authors: authorStr, year, url };
}

export async function fetchStructuredSiteMetadata(
  url: string,
  options: {
    signal?: AbortSignal;
    timeoutMs?: number;
    fetchImpl?: WebFetchLike;
  } = {},
): Promise<WebPageReadResult | null> {
  const timeoutMs = options.timeoutMs ?? 6000;
  const arxivId = parseArxivIdFromUrl(url);
  if (arxivId) {
    const res = await fetchBoundedDocument(
      `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`,
      {
        providerEndpoint: true,
        maxBytes: 128 * 1024,
        timeoutMs,
        signal: options.signal,
        accept: "application/atom+xml,text/xml",
        fetchImpl: options.fetchImpl,
      },
    );
    if (res.ok && res.text) {
      const parsed = extractArxivXmlEntry(res.text);
      if (parsed) {
        return {
          ok: true,
          url,
          finalUrl: parsed.url || url,
          domain: "arxiv.org",
          title: parsed.title,
          description: parsed.summary.slice(0, 320),
          siteName: "arXiv",
          content: parsed.summary,
          authors: parsed.authors || undefined,
          year: parsed.year || undefined,
          venue: "arXiv",
        };
      }
    }
  }

  const doi = parseDoiFromUrl(url);
  if (doi) {
    const res = await fetchBoundedDocument(
      `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
      {
        providerEndpoint: true,
        maxBytes: 128 * 1024,
        timeoutMs,
        signal: options.signal,
        accept: "application/json",
        fetchImpl: options.fetchImpl,
      },
    );
    if (res.ok && res.text) {
      try {
        const json = JSON.parse(res.text) as { message?: Record<string, any> };
        const msg = json.message || {};
        const title = normalizeCompactText(
          Array.isArray(msg.title) ? msg.title[0] : msg.title || "",
        );
        if (title) {
          const rawAbstract = String(msg.abstract || "").replace(
            /<[^>]+>/g,
            " ",
          );
          const abstract = normalizeCompactText(rawAbstract);
          const authorsList: string[] = Array.isArray(msg.author)
            ? msg.author
                .slice(0, 4)
                .map((a: { given?: string; family?: string; name?: string }) =>
                  normalizeCompactText(
                    [a.given, a.family].filter(Boolean).join(" ") ||
                      a.name ||
                      "",
                  ),
                )
                .filter(Boolean)
            : [];
          const authors =
            authorsList.length > 3
              ? `${authorsList.slice(0, 3).join(", ")} et al.`
              : authorsList.join(", ");
          const year = String(
            msg.published?.["date-parts"]?.[0]?.[0] ||
              msg.issued?.["date-parts"]?.[0]?.[0] ||
              "",
          );
          const venue = normalizeCompactText(
            Array.isArray(msg["container-title"])
              ? msg["container-title"][0]
              : msg["container-title"] || "",
          );
          const citationCount = Number.isFinite(
            Number(msg["is-referenced-by-count"]),
          )
            ? Number(msg["is-referenced-by-count"])
            : undefined;
          return {
            ok: true,
            url,
            finalUrl: url,
            domain: "doi.org",
            title,
            description: (
              abstract || [authors, venue, year].filter(Boolean).join(" · ")
            ).slice(0, 320),
            siteName: venue || "DOI",
            content:
              abstract ||
              [title, authors, venue, year].filter(Boolean).join("\n"),
            authors: authors || undefined,
            year: year || undefined,
            venue: venue || undefined,
            citationCount,
            doi,
          };
        }
      } catch {
        /* ignore malformed JSON */
      }
    }
  }

  const gh = parseGithubRepoFromUrl(url);
  if (gh) {
    const res = await fetchBoundedDocument(
      `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}`,
      {
        providerEndpoint: true,
        maxBytes: 128 * 1024,
        timeoutMs,
        signal: options.signal,
        accept: "application/vnd.github+json",
        fetchImpl: options.fetchImpl,
      },
    );
    if (res.ok && res.text) {
      try {
        const repo = JSON.parse(res.text) as Record<string, any>;
        if (repo.full_name) {
          const stars = Number(repo.stargazers_count) || 0;
          const lang = String(repo.language || "").trim();
          const desc = normalizeCompactText(repo.description || "");
          const metaParts = [
            lang,
            stars > 0 ? `★ ${stars.toLocaleString("en-US")}` : "",
          ].filter(Boolean);
          return {
            ok: true,
            url,
            finalUrl: String(repo.html_url || url),
            domain: "github.com",
            title: String(repo.full_name),
            description: desc || metaParts.join(" · "),
            siteName: "GitHub",
            content: [
              `Repository: ${repo.full_name}`,
              desc ? `Description: ${desc}` : "",
              metaParts.length ? `Stats: ${metaParts.join(" · ")}` : "",
              Array.isArray(repo.topics) && repo.topics.length
                ? `Topics: ${repo.topics.slice(0, 8).join(", ")}`
                : "",
            ]
              .filter(Boolean)
              .join("\n"),
            venue: metaParts.join(" · ") || undefined,
          };
        }
      } catch {
        /* ignore */
      }
    }
  }

  const wiki = parseWikipediaFromUrl(url);
  if (wiki) {
    const res = await fetchBoundedDocument(
      `https://${encodeURIComponent(wiki.lang)}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wiki.title.replace(/ /g, "_"))}`,
      {
        providerEndpoint: true,
        maxBytes: 128 * 1024,
        timeoutMs,
        signal: options.signal,
        accept: "application/json",
        fetchImpl: options.fetchImpl,
      },
    );
    if (res.ok && res.text) {
      try {
        const data = JSON.parse(res.text) as Record<string, any>;
        const title = normalizeCompactText(data.title || wiki.title);
        const extract = normalizeCompactText(data.extract || "");
        if (title && extract) {
          return {
            ok: true,
            url,
            finalUrl: String(data.content_urls?.desktop?.page || url),
            domain: `${wiki.lang}.wikipedia.org`,
            title,
            description: extract.slice(0, 320),
            siteName: "Wikipedia",
            content: extract,
          };
        }
      } catch {
        /* ignore */
      }
    }
  }

  return null;
}

export async function readWebPage(
  url: string,
  options: {
    signal?: AbortSignal;
    timeoutMs?: number;
    maxChars?: number;
    jinaFallback?: boolean;
    fetchImpl?: WebFetchLike;
  } = {},
): Promise<WebPageReadResult> {
  const brand = detectLinkBrand(url);
  if (!isSafePublicHttpUrl(url)) {
    return {
      ok: false,
      url,
      finalUrl: url,
      domain: brand.domain,
      title: brand.siteName,
      description: "",
      siteName: brand.siteName,
      content: "",
      degraded: true,
      reason: "Blocked non-public URL",
    };
  }

  // 1. Try clean structured public APIs first (arXiv, DOI, GitHub, Wikipedia)
  const structured = await fetchStructuredSiteMetadata(url, {
    signal: options.signal,
    timeoutMs: Math.min(options.timeoutMs ?? DEFAULT_PAGE_TIMEOUT_MS, 6500),
    fetchImpl: options.fetchImpl,
  });
  if (structured) return structured;

  // 2. Bounded local fetch + Readability-style HTML extraction
  const maxChars = options.maxChars ?? 5000;
  const fetched = await fetchBoundedDocument(url, {
    maxBytes: DEFAULT_PAGE_MAX_BYTES,
    timeoutMs: options.timeoutMs ?? DEFAULT_PAGE_TIMEOUT_MS,
    signal: options.signal,
    fetchImpl: options.fetchImpl,
  });

  if (fetched.isBinary) {
    return {
      ok: false,
      url,
      finalUrl: fetched.finalUrl,
      domain: brand.domain,
      title: brand.siteName,
      description: fetched.contentType || brand.badge,
      siteName: brand.siteName,
      content: "",
      degraded: true,
      reason: "Binary resource skipped",
    };
  }

  const meta = fetched.text
    ? extractHtmlMetadata(fetched.text, fetched.finalUrl)
    : { title: "", description: "", siteName: brand.siteName };
  const content = fetched.text
    ? extractReadableContent(fetched.text, maxChars)
    : "";

  const isWall = isLoginOrChallengePage({
    initialUrl: url,
    finalUrl: fetched.finalUrl,
    title: meta.title,
    textSample: content || fetched.text.slice(0, 600),
    status: fetched.status,
  });

  if (isWall) {
    return {
      ok: false,
      url,
      finalUrl: fetched.finalUrl,
      domain: brand.domain,
      title: "",
      description: "",
      siteName: brand.siteName,
      content: "",
      degraded: true,
      reason: "Login or anti-bot page detected",
    };
  }

  if (fetched.ok && content.length >= 120) {
    return {
      ok: true,
      url,
      finalUrl: fetched.finalUrl,
      domain: getDisplayDomain(fetched.finalUrl) || brand.domain,
      title: meta.title || brand.siteName,
      description: meta.description || content.slice(0, 240),
      siteName: meta.siteName || brand.siteName,
      content,
      authors: meta.author,
      year: meta.publishedTime?.match(/\b(19|20)\d{2}\b/)?.[0],
    };
  }

  // 3. Optional Jina Reader fallback (only when explicitly enabled & not cooled down)
  if (
    options.jinaFallback &&
    fetched.ok &&
    brand.brand !== "feishu" &&
    Date.now() >= jinaCooldownUntil
  ) {
    const jinaRes = await fetchBoundedDocument(`https://r.jina.ai/${url}`, {
      providerEndpoint: true,
      maxBytes: 256 * 1024,
      timeoutMs: options.timeoutMs ?? DEFAULT_PAGE_TIMEOUT_MS,
      signal: options.signal,
      accept: "text/plain, text/markdown",
      fetchImpl: options.fetchImpl,
    });
    if (jinaRes.status === 429 || jinaRes.status === 403) {
      jinaCooldownUntil = Date.now() + JINA_COOLDOWN_MS;
    } else if (jinaRes.ok && jinaRes.text.trim().length >= 80) {
      const cleaned = jinaRes.text.trim().slice(0, maxChars);
      const titleMatch = cleaned.match(/^Title:\s*(.+)$/m);
      return {
        ok: true,
        url,
        finalUrl: fetched.finalUrl || url,
        domain: brand.domain,
        title: normalizeCompactText(
          titleMatch?.[1] || meta.title || brand.siteName,
        ),
        description:
          meta.description || normalizeCompactText(cleaned).slice(0, 240),
        siteName: meta.siteName || brand.siteName,
        content: cleaned,
      };
    }
  }

  if (fetched.ok && (meta.title || meta.description || content)) {
    return {
      ok: true,
      url,
      finalUrl: fetched.finalUrl,
      domain: getDisplayDomain(fetched.finalUrl) || brand.domain,
      title: meta.title || brand.siteName,
      description: meta.description || content.slice(0, 240),
      siteName: meta.siteName || brand.siteName,
      content: content || meta.description,
    };
  }

  return {
    ok: false,
    url,
    finalUrl: fetched.finalUrl || url,
    domain: brand.domain,
    title: meta.title || "",
    description: meta.description || "",
    siteName: meta.siteName || brand.siteName,
    content: "",
    degraded: true,
    reason: fetched.error || "Unable to read page",
  };
}
