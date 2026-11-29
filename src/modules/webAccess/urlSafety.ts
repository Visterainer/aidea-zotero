import type { LinkCardBrand } from "./types";

const MAX_EXTRACTED_URLS_DEFAULT = 4;

const TRAILING_PUNCTUATION = /[.,;:!?'"""''`~，。！？；：、》」』】）]+$/;

export function stripUrlTrailingNoise(raw: string): string {
  let out = raw.trim();
  while (out.length > 0) {
    const next = out.replace(TRAILING_PUNCTUATION, "");
    if (next !== out) {
      out = next;
      continue;
    }
    // Trim unmatched closing brackets/parens while preserving balanced ones
    // like https://en.wikipedia.org/wiki/Attention_(machine_learning)
    const last = out[out.length - 1];
    if (last === ")") {
      const opens = (out.match(/\(/g) || []).length;
      const closes = (out.match(/\)/g) || []).length;
      if (closes > opens) {
        out = out.slice(0, -1);
        continue;
      }
    }
    if (last === "]") {
      const opens = (out.match(/\[/g) || []).length;
      const closes = (out.match(/\]/g) || []).length;
      if (closes > opens) {
        out = out.slice(0, -1);
        continue;
      }
    }
    if (last === ">") {
      out = out.slice(0, -1);
      continue;
    }
    break;
  }
  return out;
}

export function normalizeHttpUrl(raw: string): string | null {
  const cleaned = stripUrlTrailingNoise(String(raw || ""));
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/** URL parsing already canonicalizes scheme and host. Preserve resource identity. */
export function webUrlKey(url: string): string {
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
}

function parseIpv4Octets(
  hostname: string,
): [number, number, number, number] | null {
  // Reject integer/hex/octal single-number IPv4 forms like 2130706433 or 0x7f000001
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(hostname)) {
    const num = Number(hostname);
    if (Number.isFinite(num) && num >= 0 && num <= 0xffffffff) {
      return [
        (num >>> 24) & 0xff,
        (num >>> 16) & 0xff,
        (num >>> 8) & 0xff,
        num & 0xff,
      ];
    }
  }
  const parts = hostname.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!part) return null;
    const value = /^0x/i.test(part)
      ? Number.parseInt(part, 16)
      : /^0\d+$/.test(part)
        ? Number.parseInt(part, 8)
        : /^\d+$/.test(part)
          ? Number.parseInt(part, 10)
          : Number.NaN;
    if (!Number.isInteger(value) || value < 0 || value > 255) return null;
    octets.push(value);
  }
  return octets as [number, number, number, number];
}

function isPrivateIpv4(octets: [number, number, number, number]): boolean {
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (
    a === 192 &&
    ((b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))
  )
    return true;
  if (
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  )
    return true;
  if (a >= 224) return true; // multicast / reserved
  return false;
}

/**
 * Block localhost, link-local, RFC1918 private networks, and private IPv6 ranges
 * to prevent SSRF against local services from untrusted links or model output.
 */
export function isBlockedPrivateHost(hostname: string): boolean {
  const host = String(hostname || "")
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/\.+$/, "");
  if (!host) return true;

  if (
    host === "localhost" ||
    host === "ip6-localhost" ||
    host === "ip6-loopback" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }

  const ipv4 = parseIpv4Octets(host);
  if (ipv4) return isPrivateIpv4(ipv4);

  if (host.includes(":")) {
    const normalized = host.split("%")[0];
    if (normalized === "::" || normalized === "::1") return true;
    // IPv4-mapped IPv6 addresses: ::ffff:127.0.0.1 or ::ffff:7f00:1
    const mappedV4 = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mappedV4) {
      const octets = parseIpv4Octets(mappedV4[1]);
      return octets ? isPrivateIpv4(octets) : true;
    }
    const mappedHex = normalized.match(
      /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i,
    );
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      return isPrivateIpv4([
        (hi >> 8) & 0xff,
        hi & 0xff,
        (lo >> 8) & 0xff,
        lo & 0xff,
      ]);
    }
    // Only globally routed unicast, excluding documentation and transition ranges.
    const first = Number.parseInt(normalized.split(":")[0], 16);
    return (
      !(first >= 0x2000 && first <= 0x3fff) ||
      /^(?:2001:(?:0:|:|db8:)|2002:)/i.test(normalized)
    );
  }

  // Reject bare single-label hostnames (e.g. http://intranet/secret)
  if (!host.includes(".")) return true;
  return false;
}

export function isSafePublicHttpUrl(raw: string): boolean {
  const normalized = normalizeHttpUrl(raw);
  if (!normalized) return false;
  try {
    const url = new URL(normalized);
    if (url.username || url.password) return false;
    return !isBlockedPrivateHost(url.hostname);
  } catch {
    return false;
  }
}

export function getDisplayDomain(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Extract unique public HTTP(S) URLs from prose/markdown while ignoring fenced
 * and inline code spans.
 */
export function extractUrlsFromText(
  text: string,
  maxUrls: number = MAX_EXTRACTED_URLS_DEFAULT,
): string[] {
  if (!text || !text.trim() || maxUrls <= 0) return [];
  const urls: string[] = [];
  const seen = new Set<string>();

  // Strip fenced code blocks and inline code spans first
  const stripped = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]+`/g, " ");

  const urlRegex =
    /https?:\/\/[^\s<>"{}|\\^`[\]，。！？；：、（）【】《》「」『』]+/gi;
  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(stripped)) !== null) {
    const normalized = normalizeHttpUrl(match[0]);
    if (!normalized || !isSafePublicHttpUrl(normalized)) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    urls.push(normalized);
    if (urls.length >= maxUrls) break;
  }
  return urls;
}

export type BrandDetectionResult = {
  brand: LinkCardBrand;
  siteName: string;
  badge: string;
  domain: string;
};

export function detectLinkBrand(rawUrl: string): BrandDetectionResult {
  const trimmed = String(rawUrl || "").trim();
  if (/^zotero:/i.test(trimmed)) {
    return {
      brand: "zotero",
      siteName: "Zotero",
      badge: "Zotero",
      domain: "zotero",
    };
  }
  const domain = getDisplayDomain(trimmed);
  let pathname: string;
  try {
    pathname = new URL(trimmed).pathname.toLowerCase();
  } catch {
    pathname = "";
  }

  if (domain === "arxiv.org" || domain.endsWith(".arxiv.org")) {
    return {
      brand: "arxiv",
      siteName: "arXiv",
      badge: "arXiv",
      domain,
    };
  }
  if (domain === "doi.org" || domain === "dx.doi.org") {
    return {
      brand: "doi",
      siteName: "DOI",
      badge: "DOI",
      domain,
    };
  }
  if (domain === "github.com" || domain.endsWith(".github.com")) {
    return {
      brand: "github",
      siteName: "GitHub",
      badge: "GitHub",
      domain,
    };
  }
  if (domain === "wikipedia.org" || domain.endsWith(".wikipedia.org")) {
    return {
      brand: "wikipedia",
      siteName: "Wikipedia",
      badge: "Wikipedia",
      domain,
    };
  }
  if (
    domain === "pubmed.ncbi.nlm.nih.gov" ||
    domain === "pmc.ncbi.nlm.nih.gov" ||
    domain === "europepmc.org"
  ) {
    return {
      brand: "pubmed",
      siteName: "PubMed",
      badge: "PubMed",
      domain,
    };
  }
  if (
    domain === "feishu.cn" ||
    domain.endsWith(".feishu.cn") ||
    domain === "larksuite.com" ||
    domain.endsWith(".larksuite.com") ||
    domain === "larkoffice.com" ||
    domain.endsWith(".larkoffice.com")
  ) {
    const isLark = domain.includes("lark");
    let badge = isLark ? "Lark Doc" : "飞书文档";
    if (pathname.includes("/sheets/"))
      badge = isLark ? "Lark Sheet" : "飞书表格";
    else if (pathname.includes("/base/"))
      badge = isLark ? "Lark Base" : "飞书多维表格";
    else if (pathname.includes("/wiki/"))
      badge = isLark ? "Lark Wiki" : "飞书知识库";
    else if (pathname.includes("/slides/"))
      badge = isLark ? "Lark Slides" : "飞书幻灯片";
    else if (pathname.includes("/minutes/"))
      badge = isLark ? "Lark Minutes" : "飞书妙记";
    else if (pathname.includes("/mindnotes/"))
      badge = isLark ? "Lark Mindnote" : "飞书思维笔记";
    return {
      brand: "feishu",
      siteName: isLark ? "Lark" : "飞书",
      badge,
      domain,
    };
  }
  if (/\.pdf(?:$|[?#])/i.test(pathname)) {
    return {
      brand: "pdf",
      siteName: domain || "PDF",
      badge: "PDF",
      domain,
    };
  }
  return {
    brand: "web",
    siteName: domain || "Web",
    badge: "Web",
    domain,
  };
}

const LOGIN_URL_PATTERNS = [
  /\/(?:login|signin|sign-in|passport|sso|oauth|auth\/|accounts\/)/i,
  /^accounts\./i,
  /^passport\./i,
  /^login\./i,
  /^sso\./i,
  /^id\./i,
];

const LOGIN_OR_CHALLENGE_TITLE_PATTERNS = [
  /just a moment/i,
  /attention required/i,
  /verify you are human/i,
  /access denied/i,
  /robot check/i,
  /captcha/i,
  /are you a robot/i,
  /security check/i,
  /安全验证/,
  /人机验证/,
  /环境异常/,
  /请先登录/,
  /扫码登录/,
  /账号登录/,
  /^(?:登录|登入|注册|sign in|log in)\b/i,
  /\b(?:登录|sign in|log in)\s*[-–—|·]\s*(?:飞书|feishu|lark|知乎|notion|微信|github|google)/i,
  /^(?:飞书|feishu|lark)\s*[-–—|·]?\s*(?:登录|sign in|log in)?$/i,
];

export function isLoginOrChallengePage(params: {
  initialUrl?: string;
  finalUrl?: string;
  title?: string;
  textSample?: string;
  status?: number;
}): boolean {
  const { status, initialUrl, finalUrl, title, textSample } = params;
  if (status === 202 || status === 401 || status === 403 || status === 429) {
    return true;
  }

  if (finalUrl && initialUrl && finalUrl !== initialUrl) {
    try {
      const init = new URL(initialUrl);
      const fin = new URL(finalUrl);
      if (
        fin.hostname !== init.hostname &&
        LOGIN_URL_PATTERNS.some((re) => re.test(fin.hostname))
      ) {
        return true;
      }
      if (LOGIN_URL_PATTERNS.some((re) => re.test(fin.pathname))) {
        return true;
      }
    } catch {
      /* ignore */
    }
  } else if (finalUrl) {
    try {
      const fin = new URL(finalUrl);
      if (
        LOGIN_URL_PATTERNS.some((re) => re.test(fin.hostname)) &&
        /\/(?:login|signin|passport|auth)/i.test(fin.pathname)
      ) {
        return true;
      }
    } catch {
      /* ignore */
    }
  }

  const cleanTitle = String(title || "").trim();
  if (
    cleanTitle &&
    LOGIN_OR_CHALLENGE_TITLE_PATTERNS.some((re) => re.test(cleanTitle))
  ) {
    return true;
  }

  const sample = String(textSample || "").slice(0, 600);
  if (
    sample &&
    (/enable javascript and cookies to continue/i.test(sample) ||
      /checking your browser before accessing/i.test(sample) ||
      /unusual traffic from your computer/i.test(sample) ||
      /anomaly-modal|ddg-captcha|cf-challenge/i.test(sample))
  ) {
    return true;
  }

  return false;
}

export function parseArxivIdFromUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (!/(?:^|\.)arxiv\.org$/i.test(url.hostname)) return null;
    const match = url.pathname.match(
      /^\/(?:abs|pdf|html)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?)(?:\.pdf)?$/i,
    );
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function parseDoiFromUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (!/^(?:dx\.)?doi\.org$/i.test(url.hostname)) return null;
    const path = decodeURIComponent(url.pathname.replace(/^\/+/, "")).trim();
    return /^10\.\d{4,9}\/\S+$/i.test(path) ? path : null;
  } catch {
    return null;
  }
}

export function parseGithubRepoFromUrl(
  rawUrl: string,
): { owner: string; repo: string } | null {
  try {
    const url = new URL(rawUrl);
    if (!/^(?:www\.)?github\.com$/i.test(url.hostname)) return null;
    const segments = url.pathname
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.length < 2) return null;
    const [owner, repoRaw] = segments;
    const reserved = new Set([
      "features",
      "topics",
      "explore",
      "marketplace",
      "pricing",
      "login",
      "signup",
      "settings",
      "notifications",
      "issues",
      "pulls",
      "orgs",
      "search",
    ]);
    if (reserved.has(owner.toLowerCase())) return null;
    const repo = repoRaw.replace(/\.git$/i, "");
    if (!owner || !repo) return null;
    // Only treat root repo pages (or tree/blob root) as repo metadata cards
    if (segments.length > 2) return null;
    return { owner, repo };
  } catch {
    return null;
  }
}

export function parseWikipediaFromUrl(
  rawUrl: string,
): { lang: string; title: string } | null {
  try {
    const url = new URL(rawUrl);
    const hostMatch = url.hostname.match(/^([a-z-]+)\.wikipedia\.org$/i);
    if (!hostMatch) return null;
    const pathMatch = url.pathname.match(/^\/wiki\/([^#?]+)$/);
    if (!pathMatch) return null;
    const title = decodeURIComponent(pathMatch[1]).replace(/_/g, " ").trim();
    if (!title || title.includes(":")) return null;
    return { lang: hostMatch[1].toLowerCase(), title };
  } catch {
    return null;
  }
}
