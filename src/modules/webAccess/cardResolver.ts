import type { LinkCardMetadata, WebFetchLike, WebSourceRef } from "./types";
import {
  extractHtmlMetadata,
  fetchBoundedDocument,
  fetchStructuredSiteMetadata,
  normalizeCompactText,
} from "./pageReader";
import {
  detectLinkBrand,
  getDisplayDomain,
  isLoginOrChallengePage,
  isSafePublicHttpUrl,
  normalizeHttpUrl,
  webUrlKey,
} from "./urlSafety";

const CARD_CACHE_MAX_ENTRIES = 256;
const CARD_SUCCESS_TTL_MS = 30 * 60 * 1000;
const CARD_FAILURE_TTL_MS = 10 * 60 * 1000;
const CARD_HEAD_MAX_BYTES = 64 * 1024;
const CARD_TIMEOUT_MS = 5000;

type CacheEntry = {
  card: LinkCardMetadata;
  expiresAt: number;
};

const linkCardCache = new Map<string, CacheEntry>();
const inFlightCardRequests = new Map<
  string,
  { signal?: AbortSignal; task: Promise<LinkCardMetadata> }
>();

export function clearLinkCardCache(): void {
  linkCardCache.clear();
  inFlightCardRequests.clear();
}

function getCachedCard(url: string): LinkCardMetadata | null {
  const key = webUrlKey(url);
  const entry = linkCardCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    linkCardCache.delete(key);
    return null;
  }
  // Refresh LRU order
  linkCardCache.delete(key);
  linkCardCache.set(key, entry);
  return entry.card;
}

function setCachedCard(url: string, card: LinkCardMetadata): void {
  const key = webUrlKey(url);
  const ttl = card.degraded ? CARD_FAILURE_TTL_MS : CARD_SUCCESS_TTL_MS;
  linkCardCache.delete(key);
  linkCardCache.set(key, { card, expiresAt: Date.now() + ttl });
  while (linkCardCache.size > CARD_CACHE_MAX_ENTRIES) {
    const oldest = linkCardCache.keys().next().value;
    if (oldest === undefined) break;
    linkCardCache.delete(oldest);
  }
}

function isUrlLikeLabel(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return /^https?:\/\//i.test(trimmed);
}

function friendlyPathTitle(url: string, fallback: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname
      .split("/")
      .map((s) => decodeURIComponent(s).trim())
      .filter(Boolean);
    const last = segments[segments.length - 1];
    if (last && last.length >= 3 && !/^[0-9a-f]{16,}$/i.test(last)) {
      return last.replace(/[-_]+/g, " ").slice(0, 90);
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

export function buildFallbackLinkCard(
  rawUrl: string,
  options: { fallbackTitle?: string; degraded?: boolean } = {},
): LinkCardMetadata {
  const url = normalizeHttpUrl(rawUrl) || rawUrl.trim();
  const brand = detectLinkBrand(url);
  const cleanFallback =
    options.fallbackTitle && !isUrlLikeLabel(options.fallbackTitle)
      ? normalizeCompactText(options.fallbackTitle).slice(0, 120)
      : "";

  let title = cleanFallback;
  if (!title) {
    if (brand.brand === "feishu") {
      title = brand.badge;
    } else {
      title = friendlyPathTitle(url, brand.siteName || brand.domain || url);
    }
  }

  return {
    url,
    normalizedUrl: url,
    title,
    description: brand.brand === "feishu" ? brand.domain : undefined,
    siteName: brand.siteName,
    domain: brand.domain,
    brand: brand.brand,
    badge: brand.badge,
    degraded: options.degraded ?? true,
    fetchedAt: Date.now(),
  };
}

export function webSourceToLinkCard(source: WebSourceRef): LinkCardMetadata {
  const url = normalizeHttpUrl(source.url) || source.url;
  const brand = detectLinkBrand(url);
  const badgeParts: string[] = [];
  if (brand.brand === "arxiv") {
    badgeParts.push("arXiv");
  } else if (source.source && source.source !== "Web Search") {
    badgeParts.push(source.source);
  } else {
    badgeParts.push(brand.badge);
  }
  if (source.year) badgeParts.push(source.year);
  if (source.citationCount && source.citationCount > 0) {
    badgeParts.push(`Cited ${source.citationCount.toLocaleString("en-US")}`);
  }

  const academicSummary = [source.authors, source.venue, source.year]
    .filter(Boolean)
    .join(" · ");
  const description = (source.snippet || academicSummary || "").slice(0, 220);

  return {
    url,
    normalizedUrl: url,
    title: normalizeCompactText(source.title || brand.siteName || url),
    description: description || undefined,
    siteName: source.source || brand.siteName,
    domain: source.domain || brand.domain,
    brand: brand.brand,
    badge: badgeParts.join(" · "),
    authors: source.authors,
    year: source.year,
    venue: source.venue,
    citationCount: source.citationCount,
    excerpt: source.snippet || academicSummary || undefined,
    degraded: false,
    fetchedAt: Date.now(),
  };
}

function buildBadgeForStructured(
  brandBadge: string,
  meta: { year?: string; venue?: string; citationCount?: number },
): string {
  const parts = [brandBadge];
  if (meta.year && !brandBadge.includes(meta.year)) parts.push(meta.year);
  if (meta.citationCount && meta.citationCount > 0) {
    parts.push(`Cited ${meta.citationCount.toLocaleString("en-US")}`);
  } else if (meta.venue && brandBadge === "GitHub") {
    parts.push(meta.venue);
  }
  return parts.join(" · ");
}

export function isReusableCard(
  card?: LinkCardMetadata,
): card is LinkCardMetadata {
  if (!card) return false;
  if (!card.degraded) return true;
  const age = Date.now() - Number(card.fetchedAt);
  return age >= 0 && age < CARD_FAILURE_TTL_MS;
}

function isOffline(): boolean {
  try {
    return typeof Services !== "undefined" && Boolean(Services.io?.offline);
  } catch {
    return false;
  }
}

export async function resolveLinkCard(
  rawUrl: string,
  options: {
    fallbackTitle?: string;
    cachedCards?: LinkCardMetadata[];
    webSources?: WebSourceRef[];
    signal?: AbortSignal;
    fetchImpl?: WebFetchLike;
  } = {},
): Promise<LinkCardMetadata> {
  const trimmed = String(rawUrl || "").trim();
  const normalized = normalizeHttpUrl(trimmed);

  // Local Zotero links never touch the network
  if (/^zotero:/i.test(trimmed)) {
    return buildFallbackLinkCard(trimmed, {
      fallbackTitle: options.fallbackTitle || "Zotero Item",
      degraded: false,
    });
  }

  if (!normalized || !isSafePublicHttpUrl(normalized)) {
    return buildFallbackLinkCard(trimmed, {
      fallbackTitle: options.fallbackTitle,
      degraded: true,
    });
  }

  const targetKey = webUrlKey(normalized);

  // Level 1a: Persisted message-level linkCards cache
  const fromPersisted = options.cachedCards?.find(
    (card) => card?.url && webUrlKey(card.url) === targetKey,
  );
  if (fromPersisted && !fromPersisted.degraded) return fromPersisted;

  // Level 1b: Grounded webSources from this message (zero extra requests!)
  const fromSource = options.webSources?.find(
    (src) => src?.url && webUrlKey(src.url) === targetKey,
  );
  if (fromSource) {
    const card = webSourceToLinkCard(fromSource);
    setCachedCard(normalized, card);
    return card;
  }

  // Level 1c: Session LRU cache
  const fromMemory = getCachedCard(normalized);
  if (fromMemory) return fromMemory;
  if (isReusableCard(fromPersisted)) return fromPersisted;
  if (isOffline() || options.signal?.aborted)
    return buildFallbackLinkCard(normalized, {
      fallbackTitle: options.fallbackTitle,
      degraded: true,
    });

  // Deduplicate concurrent requests for the same URL
  const existingFlight = inFlightCardRequests.get(targetKey);
  if (existingFlight && existingFlight.signal === options.signal)
    return existingFlight.task;

  const task = (async (): Promise<LinkCardMetadata> => {
    const brand = detectLinkBrand(normalized);

    // Level 2: Structured public APIs (arXiv, DOI, GitHub, Wikipedia)
    const structured = await fetchStructuredSiteMetadata(normalized, {
      signal: options.signal,
      timeoutMs: CARD_TIMEOUT_MS,
      fetchImpl: options.fetchImpl,
    });
    if (structured) {
      const card: LinkCardMetadata = {
        url: normalized,
        normalizedUrl: structured.finalUrl || normalized,
        title: structured.title || brand.siteName,
        description: structured.description || undefined,
        siteName: structured.siteName || brand.siteName,
        domain: structured.domain || brand.domain,
        brand: brand.brand,
        badge: buildBadgeForStructured(brand.badge, {
          year: structured.year,
          venue: structured.venue,
          citationCount: structured.citationCount,
        }),
        authors: structured.authors,
        year: structured.year,
        venue: structured.venue,
        citationCount: structured.citationCount,
        excerpt:
          structured.content?.slice(0, 600) ||
          structured.description ||
          undefined,
        degraded: false,
        fetchedAt: Date.now(),
      };
      setCachedCard(normalized, card);
      return card;
    }

    // Level 3: Bounded 64KB HTML <head> metadata fetch
    const fetched = await fetchBoundedDocument(normalized, {
      maxBytes: CARD_HEAD_MAX_BYTES,
      timeoutMs: CARD_TIMEOUT_MS,
      signal: options.signal,
      accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
      fetchImpl: options.fetchImpl,
    });

    if (fetched.isBinary) {
      const isPdf = /pdf/i.test(fetched.contentType) || brand.brand === "pdf";
      const binaryCard = buildFallbackLinkCard(normalized, {
        fallbackTitle: options.fallbackTitle,
        degraded: false,
      });
      if (isPdf) {
        binaryCard.brand = "pdf";
        binaryCard.badge = "PDF";
      }
      setCachedCard(normalized, binaryCard);
      return binaryCard;
    }

    const meta = fetched.text
      ? extractHtmlMetadata(fetched.text, fetched.finalUrl)
      : { title: "", description: "", siteName: brand.siteName };

    // Level 4: Login-wall / anti-bot graceful downgrade (Feishu, WeChat, etc.)
    const isWall = isLoginOrChallengePage({
      initialUrl: normalized,
      finalUrl: fetched.finalUrl,
      title: meta.title,
      textSample: fetched.text.slice(0, 600),
      status: fetched.status,
    });

    if (!fetched.ok || isWall || !meta.title) {
      const degraded = buildFallbackLinkCard(normalized, {
        fallbackTitle: options.fallbackTitle,
        degraded: true,
      });
      setCachedCard(normalized, degraded);
      return degraded;
    }

    const finalBrand = detectLinkBrand(fetched.finalUrl || normalized);
    const card: LinkCardMetadata = {
      url: normalized,
      normalizedUrl: fetched.finalUrl || normalized,
      title: meta.title.slice(0, 140),
      description: meta.description
        ? meta.description.slice(0, 240)
        : undefined,
      siteName: meta.siteName || finalBrand.siteName,
      domain: getDisplayDomain(fetched.finalUrl || normalized) || brand.domain,
      brand: finalBrand.brand !== "web" ? finalBrand.brand : brand.brand,
      badge: finalBrand.brand !== "web" ? finalBrand.badge : brand.badge,
      authors: meta.author,
      year: meta.publishedTime?.match(/\b(19|20)\d{2}\b/)?.[0],
      excerpt: meta.description ? meta.description.slice(0, 600) : undefined,
      degraded: false,
      fetchedAt: Date.now(),
    };
    setCachedCard(normalized, card);
    return card;
  })();

  inFlightCardRequests.set(targetKey, { signal: options.signal, task });
  try {
    return await task;
  } finally {
    if (inFlightCardRequests.get(targetKey)?.task === task)
      inFlightCardRequests.delete(targetKey);
  }
}

export async function resolveLinkCardsBatch(
  entries: Array<{ url: string; fallbackTitle?: string }>,
  options: {
    concurrency?: number;
    cachedCards?: LinkCardMetadata[];
    webSources?: WebSourceRef[];
    signal?: AbortSignal;
    fetchImpl?: WebFetchLike;
  } = {},
): Promise<LinkCardMetadata[]> {
  const unique: Array<{ url: string; fallbackTitle?: string }> = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const normalized = normalizeHttpUrl(entry.url);
    if (!normalized || !isSafePublicHttpUrl(normalized)) continue;
    const key = webUrlKey(normalized);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ url: normalized, fallbackTitle: entry.fallbackTitle });
  }
  if (!unique.length) return [];

  const concurrency = Math.max(1, Math.min(options.concurrency ?? 3, 5));
  const results = new Array<LinkCardMetadata>(unique.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < unique.length) {
      if (options.signal?.aborted) return;
      const idx = cursor++;
      const entry = unique[idx];
      try {
        results[idx] = await resolveLinkCard(entry.url, {
          fallbackTitle: entry.fallbackTitle,
          cachedCards: options.cachedCards,
          webSources: options.webSources,
          signal: options.signal,
          fetchImpl: options.fetchImpl,
        });
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        results[idx] = buildFallbackLinkCard(entry.url, {
          fallbackTitle: entry.fallbackTitle,
          degraded: true,
        });
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, unique.length) }, () =>
      worker(),
    ),
  );
  return results.filter(Boolean);
}
