import type {
  WebAccessMode,
  WebFetchLike,
  WebSearchIntent,
  WebSearchProviderId,
  WebSearchResult,
} from "./types";
import {
  decodeHtmlEntities,
  fetchBoundedDocument,
  getWebFetch,
  normalizeCompactText,
} from "./pageReader";
import {
  getDisplayDomain,
  isLoginOrChallengePage,
  isSafePublicHttpUrl,
  normalizeHttpUrl,
  webUrlKey,
} from "./urlSafety";

const ACADEMIC_TIMEOUT_MS = 6000;
const FREE_WEB_TIMEOUT_MS = 4500;
const PRO_PROVIDER_TIMEOUT_MS = 7000;
const CIRCUIT_BREAKER_COOLDOWN_MS = 10 * 60 * 1000;

const engineCooldownUntil = new Map<string, number>();

export function resetSearchProviderCooldowns(): void {
  engineCooldownUntil.clear();
}

function isEngineCooledDown(name: string): boolean {
  const until = engineCooldownUntil.get(name) || 0;
  return Date.now() < until;
}

function tripEngineCircuit(name: string): void {
  engineCooldownUntil.set(name, Date.now() + CIRCUIT_BREAKER_COOLDOWN_MS);
}

function hasCjk(text: string): boolean {
  return /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(text);
}

/**
 * Clean conversational filler from a user prompt to form a focused search query,
 * without requiring an extra LLM round-trip.
 */
export function cleanSearchQuery(
  question: string,
  paperTitle?: string,
): string {
  let q = String(question || "")
    // Strip URLs so pasted links don't pollute search terms
    .replace(/https?:\/\/\S+/gi, " ")
    // Strip markdown code fences
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Trim common Chinese/English conversational openers (longer alternatives first)
  q = q
    .replace(
      /^(?:请帮我|麻烦帮我|请问|能否|能不能|可以|想要|想了解|请|麻烦|帮我)?(?:联网)?(?:搜索一下|查一下|搜一下|找一下|介绍一下|解释一下|告诉我|搜索|查询|查找|检索|看看)?[：:，,\s]*/i,
      "",
    )
    .replace(
      /^(?:please\s+)?(?:search(?:\s+the\s+web)?(?:\s+for)?|look\s+up|find(?:\s+out)?(?:\s+about)?|tell\s+me\s+about|what\s+is|what\s+are)\s+/i,
      "",
    )
    .replace(/[？?！!。]+$/, "")
    .trim();

  // If the question refers deictically to the current paper, append its title
  const cleanPaper = String(paperTitle || "").trim();
  if (
    cleanPaper &&
    q.length < 140 &&
    /(?:这篇论文|这篇文章|本文|该论文|作者|原文|后续工作|相关工作|this paper|the paper|this article|these authors|follow[- ]?up)/i.test(
      question,
    ) &&
    !q.toLowerCase().includes(cleanPaper.toLowerCase().slice(0, 24))
  ) {
    q = `${cleanPaper.slice(0, 80)} ${q}`.trim();
  }

  return q.slice(0, 180).trim();
}

export function classifySearchIntent(
  question: string,
  options: { inReader?: boolean; mode?: WebAccessMode } = {},
): WebSearchIntent {
  if (options.mode === "academic") return "academic";
  const text = String(question || "");
  const hasAcademicSignal =
    /(?:论文|文献|综述|期刊|会议|引用|被引|实验|基准|数据集|模型架构|算法|公式|定理|预印本|doi|arxiv|pubmed|ieee|acm|neurips|icml|iclr|cvpr|acl|nature|science|paper|papers|literature|survey|citation|citations|benchmark|baseline|methodology|preprint|scholar|study|studies)/i.test(
      text,
    );
  const hasCodeSignal =
    /(?:github|repo|repository|开源|代码仓库|报错|error|exception|install|安装|npm|pip|python|typescript|rust|docker|api|sdk|library|package|框架|插件|cli)/i.test(
      text,
    );
  const hasGeneralSignal =
    /(?:最新|新闻|今天|昨天|今年|价格|发布会|官网|攻略|教程|对比|评测|排行|政策|天气|股价|news|latest|today|price|release notes|official site|vs\.?|compare|tutorial|announcement)/i.test(
      text,
    );

  if (hasAcademicSignal && !hasGeneralSignal) return "academic";
  if (hasCodeSignal && !hasAcademicSignal) return "code";
  if (hasGeneralSignal && !hasAcademicSignal) return "general";
  if (options.inReader && !hasGeneralSignal && !hasCodeSignal)
    return "academic";
  return hasAcademicSignal ? "academic" : "general";
}

function reconstructOpenAlexAbstract(
  inverted: Record<string, number[]> | null | undefined,
): string {
  if (!inverted || typeof inverted !== "object") return "";
  const words: string[] = [];
  for (const [word, positions] of Object.entries(inverted)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (Number.isInteger(pos) && pos >= 0 && pos < 1200) {
        words[pos] = word;
      }
    }
  }
  return words.filter(Boolean).join(" ").trim();
}

export async function searchOpenAlex(
  query: string,
  limit = 4,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim()) return [];
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(
    query,
  )}&per-page=${Math.max(1, Math.min(limit, 8))}&mailto=aidea-zotero@users.noreply.github.com`;
  const res = await fetchBoundedDocument(url, {
    providerEndpoint: true,
    maxBytes: 256 * 1024,
    timeoutMs: ACADEMIC_TIMEOUT_MS,
    signal,
    accept: "application/json",
    fetchImpl,
  });
  if (!res.ok || !res.text) return [];
  try {
    const json = JSON.parse(res.text) as {
      results?: Array<Record<string, any>>;
    };
    const out: WebSearchResult[] = [];
    for (const work of json.results || []) {
      const title = normalizeCompactText(work.display_name || work.title || "");
      const doiUrl = typeof work.doi === "string" ? work.doi.trim() : "";
      const landingUrl = String(
        work.primary_location?.landing_page_url ||
          work.open_access?.oa_url ||
          doiUrl ||
          work.id ||
          "",
      ).trim();
      const targetUrl = normalizeHttpUrl(landingUrl);
      if (!title || !targetUrl) continue;
      const authorsList: string[] = Array.isArray(work.authorships)
        ? work.authorships
            .slice(0, 4)
            .map((a: any) =>
              normalizeCompactText(a?.author?.display_name || ""),
            )
            .filter(Boolean)
        : [];
      const authors =
        authorsList.length > 3
          ? `${authorsList.slice(0, 3).join(", ")} et al.`
          : authorsList.join(", ");
      const year = work.publication_year
        ? String(work.publication_year)
        : undefined;
      const venue = normalizeCompactText(
        work.primary_location?.source?.display_name || "",
      );
      const citationCount = Number.isFinite(Number(work.cited_by_count))
        ? Number(work.cited_by_count)
        : undefined;
      const abstract = reconstructOpenAlexAbstract(
        work.abstract_inverted_index,
      );
      const snippet =
        abstract.slice(0, 360) ||
        [authors, venue, year, citationCount ? `Cited ${citationCount}` : ""]
          .filter(Boolean)
          .join(" · ");
      const doi =
        doiUrl.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "") || undefined;
      out.push({
        title,
        url: targetUrl,
        snippet,
        domain: getDisplayDomain(targetUrl),
        source: "OpenAlex",
        kind: "academic",
        authors: authors || undefined,
        year,
        venue: venue || undefined,
        citationCount,
        doi,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchArxiv(
  query: string,
  limit = 3,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim()) return [];
  const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(
    query,
  )}&start=0&max_results=${Math.max(1, Math.min(limit, 6))}`;
  const res = await fetchBoundedDocument(url, {
    providerEndpoint: true,
    maxBytes: 256 * 1024,
    timeoutMs: ACADEMIC_TIMEOUT_MS,
    signal,
    accept: "application/atom+xml,text/xml",
    fetchImpl,
  });
  if (!res.ok || !res.text) return [];
  const out: WebSearchResult[] = [];
  const entryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(res.text)) !== null) {
    const entry = match[1];
    const pick = (tag: string) => {
      const m = entry.match(
        new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"),
      );
      return m ? normalizeCompactText(m[1].replace(/<[^>]+>/g, " ")) : "";
    };
    const title = pick("title");
    const targetUrl = normalizeHttpUrl(pick("id"));
    if (!title || !targetUrl) continue;
    const summary = pick("summary");
    const year = pick("published").slice(0, 4) || undefined;
    const authorsList: string[] = [];
    const authorRe =
      /<author\b[^>]*>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi;
    let am: RegExpExecArray | null;
    while ((am = authorRe.exec(entry)) !== null) {
      const name = normalizeCompactText(am[1]);
      if (name) authorsList.push(name);
      if (authorsList.length >= 4) break;
    }
    const authors =
      authorsList.length > 3
        ? `${authorsList.slice(0, 3).join(", ")} et al.`
        : authorsList.join(", ");
    out.push({
      title,
      url: targetUrl,
      snippet: summary.slice(0, 360),
      domain: "arxiv.org",
      source: "arXiv",
      kind: "academic",
      authors: authors || undefined,
      year,
      venue: "arXiv",
    });
  }
  return out;
}

export async function searchCrossref(
  query: string,
  limit = 3,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim()) return [];
  const url = `https://api.crossref.org/works?rows=${Math.max(
    1,
    Math.min(limit, 5),
  )}&query=${encodeURIComponent(query)}`;
  const res = await fetchBoundedDocument(url, {
    providerEndpoint: true,
    maxBytes: 256 * 1024,
    timeoutMs: ACADEMIC_TIMEOUT_MS,
    signal,
    accept: "application/json",
    fetchImpl,
  });
  if (!res.ok || !res.text) return [];
  try {
    const json = JSON.parse(res.text) as {
      message?: { items?: Array<Record<string, any>> };
    };
    const out: WebSearchResult[] = [];
    for (const item of json.message?.items || []) {
      const title = normalizeCompactText(
        Array.isArray(item.title) ? item.title[0] : item.title || "",
      );
      const doi = typeof item.DOI === "string" ? item.DOI.trim() : "";
      const targetUrl = normalizeHttpUrl(
        item.URL || (doi ? `https://doi.org/${doi}` : ""),
      );
      if (!title || !targetUrl) continue;
      const authorsList: string[] = Array.isArray(item.author)
        ? item.author
            .slice(0, 4)
            .map((a: any) =>
              normalizeCompactText(
                [a?.given, a?.family].filter(Boolean).join(" ") ||
                  a?.name ||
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
        item.published?.["date-parts"]?.[0]?.[0] ||
          item.issued?.["date-parts"]?.[0]?.[0] ||
          "",
      );
      const venue = normalizeCompactText(
        Array.isArray(item["container-title"])
          ? item["container-title"][0]
          : item["container-title"] || "",
      );
      const abstract = normalizeCompactText(
        String(item.abstract || "").replace(/<[^>]+>/g, " "),
      );
      const citationCount = Number.isFinite(
        Number(item["is-referenced-by-count"]),
      )
        ? Number(item["is-referenced-by-count"])
        : undefined;
      out.push({
        title,
        url: targetUrl,
        snippet:
          abstract.slice(0, 360) ||
          [authors, venue, year].filter(Boolean).join(" · "),
        domain: getDisplayDomain(targetUrl),
        source: "Crossref",
        kind: "academic",
        authors: authors || undefined,
        year: year || undefined,
        venue: venue || undefined,
        citationCount,
        doi: doi || undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchWikipedia(
  query: string,
  limit = 2,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim()) return [];
  const langs = hasCjk(query) ? ["zh", "en"] : ["en"];
  const results: WebSearchResult[] = [];
  for (const lang of langs) {
    if (results.length >= limit) break;
    const perLang = Math.max(1, limit - results.length);
    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1&srlimit=${perLang}&srsearch=${encodeURIComponent(
      query,
    )}`;
    const res = await fetchBoundedDocument(url, {
      providerEndpoint: true,
      maxBytes: 128 * 1024,
      timeoutMs: ACADEMIC_TIMEOUT_MS,
      signal,
      accept: "application/json",
      fetchImpl,
    });
    if (!res.ok || !res.text) continue;
    try {
      const json = JSON.parse(res.text) as {
        query?: { search?: Array<{ title?: string; snippet?: string }> };
      };
      for (const hit of json.query?.search || []) {
        const title = normalizeCompactText(hit.title || "");
        if (!title) continue;
        const pageUrl = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(
          title.replace(/ /g, "_"),
        )}`;
        const snippet = normalizeCompactText(
          String(hit.snippet || "").replace(/<[^>]+>/g, " "),
        );
        results.push({
          title,
          url: pageUrl,
          snippet: snippet.slice(0, 320),
          domain: `${lang}.wikipedia.org`,
          source: "Wikipedia",
          kind: "encyclopedia",
        });
      }
    } catch {
      /* ignore */
    }
  }
  return results.slice(0, limit);
}

export async function searchGitHubRepos(
  query: string,
  limit = 3,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim() || isEngineCooledDown("github")) return [];
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(
    query,
  )}&sort=stars&order=desc&per_page=${Math.max(1, Math.min(limit, 5))}`;
  const res = await fetchBoundedDocument(url, {
    providerEndpoint: true,
    maxBytes: 192 * 1024,
    timeoutMs: ACADEMIC_TIMEOUT_MS,
    signal,
    accept: "application/vnd.github+json",
    fetchImpl,
  });
  if (res.status === 403 || res.status === 429) {
    tripEngineCircuit("github");
    return [];
  }
  if (!res.ok || !res.text) return [];
  try {
    const json = JSON.parse(res.text) as { items?: Array<Record<string, any>> };
    const out: WebSearchResult[] = [];
    for (const repo of json.items || []) {
      const title = String(repo.full_name || "").trim();
      const targetUrl = normalizeHttpUrl(repo.html_url || "");
      if (!title || !targetUrl) continue;
      const stars = Number(repo.stargazers_count) || 0;
      const lang = String(repo.language || "").trim();
      const desc = normalizeCompactText(repo.description || "");
      const venue = [
        lang,
        stars > 0 ? `★ ${stars.toLocaleString("en-US")}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      out.push({
        title,
        url: targetUrl,
        snippet: [desc, venue].filter(Boolean).join(" — ").slice(0, 320),
        domain: "github.com",
        source: "GitHub",
        kind: "code",
        venue: venue || undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function unwrapDuckDuckGoUrl(rawHref: string): string | null {
  const decoded = decodeHtmlEntities(rawHref).trim();
  if (!decoded) return null;
  try {
    const full = decoded.startsWith("//")
      ? `https:${decoded}`
      : decoded.startsWith("/")
        ? `https://duckduckgo.com${decoded}`
        : decoded;
    const parsed = new URL(full);
    const uddg = parsed.searchParams.get("uddg");
    if (uddg) {
      return normalizeHttpUrl(uddg);
    }
    return normalizeHttpUrl(full);
  } catch {
    return null;
  }
}

export async function searchDuckDuckGoLite(
  query: string,
  limit = 4,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim() || isEngineCooledDown("ddg")) return [];
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetchBoundedDocument(url, {
    providerEndpoint: true,
    maxBytes: 256 * 1024,
    timeoutMs: FREE_WEB_TIMEOUT_MS,
    signal,
    accept: "text/html",
    fetchImpl,
  });
  if (
    !res.ok ||
    isLoginOrChallengePage({
      initialUrl: url,
      finalUrl: res.finalUrl,
      status: res.status,
      textSample: res.text.slice(0, 800),
    })
  ) {
    if (res.status === 202 || res.status === 403 || res.status === 429) {
      tripEngineCircuit("ddg");
    }
    return [];
  }

  const results: WebSearchResult[] = [];
  const linkRegex =
    /<a\b[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex =
    /<(?:a|div|span)\b[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/gi;
  const snippets: string[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = snippetRegex.exec(res.text)) !== null) {
    snippets.push(normalizeCompactText(sm[1].replace(/<[^>]+>/g, " ")));
  }

  let lm: RegExpExecArray | null;
  let index = 0;
  while ((lm = linkRegex.exec(res.text)) !== null && results.length < limit) {
    const targetUrl = unwrapDuckDuckGoUrl(lm[1]);
    const title = normalizeCompactText(lm[2].replace(/<[^>]+>/g, " "));
    const snippet = snippets[index] || "";
    index += 1;
    if (!targetUrl || !title || !isSafePublicHttpUrl(targetUrl)) continue;
    results.push({
      title,
      url: targetUrl,
      snippet: snippet.slice(0, 320),
      domain: getDisplayDomain(targetUrl),
      source: "DuckDuckGo",
      kind: "web",
    });
  }
  return results;
}

export async function searchBingWeb(
  query: string,
  limit = 4,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim() || isEngineCooledDown("bing")) return [];
  const langParam = hasCjk(query) ? "&setlang=zh-Hans" : "&setlang=en-US";
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}${langParam}`;
  const res = await fetchBoundedDocument(url, {
    providerEndpoint: true,
    maxBytes: 320 * 1024,
    timeoutMs: FREE_WEB_TIMEOUT_MS,
    signal,
    accept: "text/html",
    fetchImpl,
  });
  if (
    !res.ok ||
    isLoginOrChallengePage({
      initialUrl: url,
      finalUrl: res.finalUrl,
      status: res.status,
      textSample: res.text.slice(0, 800),
    })
  ) {
    if (res.status === 202 || res.status === 403 || res.status === 429) {
      tripEngineCircuit("bing");
    }
    return [];
  }

  const results: WebSearchResult[] = [];
  const blockRegex =
    /<li\b[^>]*class="[^"]*\bb_algo\b[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
  let bm: RegExpExecArray | null;
  while ((bm = blockRegex.exec(res.text)) !== null && results.length < limit) {
    const block = bm[1];
    const linkMatch = block.match(
      /<h2[^>]*>[\s\S]*?<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i,
    );
    if (!linkMatch) continue;
    const targetUrl = normalizeHttpUrl(decodeHtmlEntities(linkMatch[1]));
    const title = normalizeCompactText(linkMatch[2].replace(/<[^>]+>/g, " "));
    if (!targetUrl || !title || !isSafePublicHttpUrl(targetUrl)) continue;
    const pMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const snippet = pMatch
      ? normalizeCompactText(pMatch[1].replace(/<[^>]+>/g, " "))
      : "";
    results.push({
      title,
      url: targetUrl,
      snippet: snippet.slice(0, 320),
      domain: getDisplayDomain(targetUrl),
      source: "Bing",
      kind: "web",
    });
  }
  return results;
}

async function postJsonWithTimeout(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<Record<string, any> | null> {
  if (signal?.aborted) {
    const err = new Error("Aborted");
    err.name = "AbortError";
    throw err;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PRO_PROVIDER_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await getWebFetch(fetchImpl)(url, {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, any>;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function searchSerper(
  query: string,
  apiKey: string,
  options: { scholar?: boolean; limit?: number } = {},
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim() || !apiKey.trim()) return [];
  const endpoint = options.scholar
    ? "https://google.serper.dev/scholar"
    : "https://google.serper.dev/search";
  const json = await postJsonWithTimeout(
    endpoint,
    { "X-API-KEY": apiKey.trim() },
    { q: query, num: options.limit ?? 5 },
    signal,
    fetchImpl,
  );
  if (!json || !Array.isArray(json.organic)) return [];
  const out: WebSearchResult[] = [];
  for (const row of json.organic as Array<Record<string, any>>) {
    const targetUrl = normalizeHttpUrl(row.link || "");
    const title = normalizeCompactText(row.title || "");
    if (!targetUrl || !title) continue;
    const citationCount = Number.isFinite(Number(row.citedBy))
      ? Number(row.citedBy)
      : undefined;
    out.push({
      title,
      url: targetUrl,
      snippet: normalizeCompactText(
        row.snippet || row.publicationInfo || "",
      ).slice(0, 360),
      domain: getDisplayDomain(targetUrl),
      source: options.scholar ? "Google Scholar" : "Google (Serper)",
      kind: options.scholar ? "academic" : "web",
      year: row.year ? String(row.year) : undefined,
      venue: row.publicationInfo
        ? normalizeCompactText(String(row.publicationInfo)).slice(0, 120)
        : undefined,
      citationCount,
    });
  }
  return out;
}

export async function searchTavily(
  query: string,
  apiKey: string,
  limit = 5,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim() || !apiKey.trim()) return [];
  const json = await postJsonWithTimeout(
    "https://api.tavily.com/search",
    {},
    {
      api_key: apiKey.trim(),
      query,
      max_results: limit,
      search_depth: "basic",
      include_answer: false,
    },
    signal,
    fetchImpl,
  );
  if (!json || !Array.isArray(json.results)) return [];
  return (json.results as Array<Record<string, any>>)
    .map((row): WebSearchResult | null => {
      const targetUrl = normalizeHttpUrl(row.url || "");
      const title = normalizeCompactText(row.title || "");
      if (!targetUrl || !title) return null;
      return {
        title,
        url: targetUrl,
        snippet: normalizeCompactText(row.content || "").slice(0, 420),
        domain: getDisplayDomain(targetUrl),
        source: "Tavily",
        kind: "web",
      };
    })
    .filter((item): item is WebSearchResult => Boolean(item));
}

export async function searchBocha(
  query: string,
  apiKey: string,
  limit = 5,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim() || !apiKey.trim()) return [];
  const json = await postJsonWithTimeout(
    "https://api.bochaai.com/v1/web-search",
    { Authorization: `Bearer ${apiKey.trim()}` },
    { query, count: limit, summary: true },
    signal,
    fetchImpl,
  );
  const pages = json?.data?.webPages?.value;
  if (!Array.isArray(pages)) return [];
  return pages
    .map((row: Record<string, any>): WebSearchResult | null => {
      const targetUrl = normalizeHttpUrl(row.url || "");
      const title = normalizeCompactText(row.name || row.title || "");
      if (!targetUrl || !title) return null;
      return {
        title,
        url: targetUrl,
        snippet: normalizeCompactText(row.summary || row.snippet || "").slice(
          0,
          420,
        ),
        domain: getDisplayDomain(targetUrl),
        source: "Bocha",
        kind: "web",
      };
    })
    .filter((item): item is WebSearchResult => Boolean(item));
}

export async function searchBrave(
  query: string,
  apiKey: string,
  limit = 5,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  if (!query.trim() || !apiKey.trim()) return [];
  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(
    query,
  )}&count=${Math.max(1, Math.min(limit, 8))}`;
  const res = await fetchBoundedDocument(url, {
    providerEndpoint: true,
    maxBytes: 256 * 1024,
    timeoutMs: PRO_PROVIDER_TIMEOUT_MS,
    signal,
    accept: "application/json",
    headers: { "X-Subscription-Token": apiKey.trim() },
    fetchImpl,
  });
  if (!res.ok || !res.text) return [];
  try {
    const json = JSON.parse(res.text) as {
      web?: { results?: Array<Record<string, any>> };
    };
    return (json.web?.results || [])
      .map((row): WebSearchResult | null => {
        const targetUrl = normalizeHttpUrl(row.url || "");
        const title = normalizeCompactText(row.title || "");
        if (!targetUrl || !title) return null;
        return {
          title,
          url: targetUrl,
          snippet: normalizeCompactText(row.description || "").slice(0, 360),
          domain: getDisplayDomain(targetUrl),
          source: "Brave",
          kind: "web",
        };
      })
      .filter((item): item is WebSearchResult => Boolean(item));
  } catch {
    return [];
  }
}

export async function searchSearxng(
  query: string,
  baseUrl: string,
  limit = 5,
  signal?: AbortSignal,
  fetchImpl?: WebFetchLike,
): Promise<WebSearchResult[]> {
  const cleanBase = normalizeHttpUrl(baseUrl);
  if (!query.trim() || !cleanBase) return [];
  const endpoint = `${cleanBase.replace(/\/+$/, "")}/search?q=${encodeURIComponent(
    query,
  )}&format=json`;
  // Self-hosted SearXNG instances often run on localhost or LAN; allow user-configured host.
  const res = await fetchBoundedDocument(endpoint, {
    maxBytes: 256 * 1024,
    timeoutMs: PRO_PROVIDER_TIMEOUT_MS,
    signal,
    accept: "application/json",
    allowPrivateHost: true,
    fetchImpl,
  });
  if (!res.ok || !res.text) return [];
  try {
    const json = JSON.parse(res.text) as {
      results?: Array<Record<string, any>>;
    };
    return (json.results || [])
      .slice(0, limit)
      .map((row): WebSearchResult | null => {
        const targetUrl = normalizeHttpUrl(row.url || "");
        const title = normalizeCompactText(row.title || "");
        if (!targetUrl || !title) return null;
        return {
          title,
          url: targetUrl,
          snippet: normalizeCompactText(row.content || "").slice(0, 360),
          domain: getDisplayDomain(targetUrl),
          source: "SearXNG",
          kind: "web",
        };
      })
      .filter((item): item is WebSearchResult => Boolean(item));
  } catch {
    return [];
  }
}

function dedupeResults(
  buckets: WebSearchResult[][],
  maxTotal: number,
): WebSearchResult[] {
  const out: WebSearchResult[] = [];
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  for (const bucket of buckets) {
    for (const item of bucket) {
      if (out.length >= maxTotal) return out;
      if (!isSafePublicHttpUrl(item.url)) continue;
      const urlKey = webUrlKey(item.url);
      const titleKey = item.title
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "")
        .slice(0, 48);
      if (
        seenUrls.has(urlKey) ||
        (titleKey.length >= 12 && seenTitles.has(titleKey))
      ) {
        continue;
      }
      seenUrls.add(urlKey);
      if (titleKey.length >= 12) seenTitles.add(titleKey);
      out.push(item);
    }
  }
  return out;
}

export type WebSearchExecutionResult = {
  query: string;
  intent: WebSearchIntent;
  results: WebSearchResult[];
  usedProviders: string[];
  degraded: boolean;
};

export async function executeWebSearch(params: {
  question: string;
  mode: WebAccessMode;
  provider?: WebSearchProviderId;
  apiKey?: string;
  searxngUrl?: string;
  paperTitle?: string;
  inReader?: boolean;
  maxResults?: number;
  signal?: AbortSignal;
  fetchImpl?: WebFetchLike;
}): Promise<WebSearchExecutionResult> {
  const query = cleanSearchQuery(params.question, params.paperTitle);
  const intent = classifySearchIntent(params.question, {
    inReader: params.inReader,
    mode: params.mode,
  });
  const maxResults = params.maxResults ?? 6;
  if (!query || params.mode === "off") {
    return { query, intent, results: [], usedProviders: [], degraded: false };
  }

  const provider = params.provider || "auto";
  const apiKey = (params.apiKey || "").trim();
  const searxngUrl = (params.searxngUrl || "").trim();
  const tasks: Array<{ name: string; promise: Promise<WebSearchResult[]> }> =
    [];

  const runProGeneral = (): {
    name: string;
    promise: Promise<WebSearchResult[]>;
  } | null => {
    if (provider === "serper" && apiKey) {
      return {
        name: "Serper",
        promise: searchSerper(
          query,
          apiKey,
          { scholar: params.mode === "academic", limit: 5 },
          params.signal,
          params.fetchImpl,
        ),
      };
    }
    if (provider === "tavily" && apiKey) {
      return {
        name: "Tavily",
        promise: searchTavily(
          query,
          apiKey,
          5,
          params.signal,
          params.fetchImpl,
        ),
      };
    }
    if (provider === "bocha" && apiKey) {
      return {
        name: "Bocha",
        promise: searchBocha(query, apiKey, 5, params.signal, params.fetchImpl),
      };
    }
    if (provider === "brave" && apiKey) {
      return {
        name: "Brave",
        promise: searchBrave(query, apiKey, 5, params.signal, params.fetchImpl),
      };
    }
    if (provider === "searxng" && searxngUrl) {
      return {
        name: "SearXNG",
        promise: searchSearxng(
          query,
          searxngUrl,
          5,
          params.signal,
          params.fetchImpl,
        ),
      };
    }
    return null;
  };

  if (params.mode === "academic") {
    if (provider === "serper" && apiKey) {
      tasks.push({
        name: "Google Scholar",
        promise: searchSerper(
          query,
          apiKey,
          { scholar: true, limit: 4 },
          params.signal,
          params.fetchImpl,
        ),
      });
    }
    tasks.push(
      {
        name: "OpenAlex",
        promise: searchOpenAlex(query, 3, params.signal, params.fetchImpl),
      },
      {
        name: "arXiv",
        promise: searchArxiv(query, 2, params.signal, params.fetchImpl),
      },
      {
        name: "Crossref",
        promise: searchCrossref(query, 2, params.signal, params.fetchImpl),
      },
      {
        name: "Wikipedia",
        promise: searchWikipedia(query, 1, params.signal, params.fetchImpl),
      },
    );
  } else {
    // Auto balanced mode: combine academic/knowledge stability with broad web reach.
    const proTask = runProGeneral();
    if (proTask) {
      tasks.push(proTask);
      if (intent === "academic") {
        tasks.push(
          {
            name: "OpenAlex",
            promise: searchOpenAlex(query, 3, params.signal, params.fetchImpl),
          },
          {
            name: "arXiv",
            promise: searchArxiv(query, 2, params.signal, params.fetchImpl),
          },
        );
      } else {
        tasks.push({
          name: "Wikipedia",
          promise: searchWikipedia(query, 1, params.signal, params.fetchImpl),
        });
      }
    } else if (intent === "academic") {
      tasks.push(
        {
          name: "OpenAlex",
          promise: searchOpenAlex(query, 3, params.signal, params.fetchImpl),
        },
        {
          name: "arXiv",
          promise: searchArxiv(query, 2, params.signal, params.fetchImpl),
        },
        {
          name: "Crossref",
          promise: searchCrossref(query, 2, params.signal, params.fetchImpl),
        },
        {
          name: "Wikipedia",
          promise: searchWikipedia(query, 1, params.signal, params.fetchImpl),
        },
        {
          name: "DuckDuckGo",
          promise: searchDuckDuckGoLite(
            query,
            2,
            params.signal,
            params.fetchImpl,
          ),
        },
      );
    } else if (intent === "code") {
      tasks.push(
        {
          name: "GitHub",
          promise: searchGitHubRepos(query, 3, params.signal, params.fetchImpl),
        },
        {
          name: "DuckDuckGo",
          promise: searchDuckDuckGoLite(
            query,
            3,
            params.signal,
            params.fetchImpl,
          ),
        },
        {
          name: "Bing",
          promise: searchBingWeb(query, 3, params.signal, params.fetchImpl),
        },
        {
          name: "Wikipedia",
          promise: searchWikipedia(query, 1, params.signal, params.fetchImpl),
        },
      );
    } else {
      tasks.push(
        {
          name: "DuckDuckGo",
          promise: searchDuckDuckGoLite(
            query,
            3,
            params.signal,
            params.fetchImpl,
          ),
        },
        {
          name: "Bing",
          promise: searchBingWeb(query, 3, params.signal, params.fetchImpl),
        },
        {
          name: "Wikipedia",
          promise: searchWikipedia(query, 2, params.signal, params.fetchImpl),
        },
        {
          name: "OpenAlex",
          promise: searchOpenAlex(query, 2, params.signal, params.fetchImpl),
        },
      );
    }
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.promise));
  if (params.signal?.aborted) {
    const err = new Error("Aborted");
    err.name = "AbortError";
    throw err;
  }

  const buckets: WebSearchResult[][] = [];
  const usedProviders: string[] = [];
  for (let i = 0; i < settled.length; i++) {
    const outcome = settled[i];
    if (outcome.status === "fulfilled" && outcome.value.length > 0) {
      buckets.push(outcome.value);
      usedProviders.push(tasks[i].name);
    }
  }

  const results = dedupeResults(buckets, maxResults);
  return {
    query,
    intent,
    results,
    usedProviders,
    degraded: results.length === 0,
  };
}
