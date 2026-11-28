export type WebAccessMode = "off" | "auto" | "academic";

export type WebSearchProviderId =
  "auto" | "serper" | "tavily" | "bocha" | "brave" | "searxng";

export type WebSearchIntent = "academic" | "code" | "general";

export type WebSourceKind =
  "academic" | "encyclopedia" | "code" | "web" | "url" | "native";

export type LinkCardBrand =
  | "arxiv"
  | "doi"
  | "github"
  | "wikipedia"
  | "feishu"
  | "pubmed"
  | "zotero"
  | "pdf"
  | "web";

export type WebSearchResult = {
  title: string;
  url: string;
  snippet: string;
  domain: string;
  source: string;
  kind: WebSourceKind;
  authors?: string;
  year?: string;
  venue?: string;
  citationCount?: number;
  doi?: string;
  fullText?: string;
};

export type WebSourceRef = {
  id?: string;
  title: string;
  url: string;
  domain: string;
  source?: string;
  kind?: WebSourceKind;
  snippet?: string;
  authors?: string;
  year?: string;
  venue?: string;
  citationCount?: number;
  doi?: string;
};

export type LinkCardMetadata = {
  url: string;
  normalizedUrl?: string;
  title: string;
  description?: string;
  siteName?: string;
  domain: string;
  brand: LinkCardBrand;
  badge?: string;
  authors?: string;
  year?: string;
  venue?: string;
  citationCount?: number;
  excerpt?: string;
  degraded?: boolean;
  fetchedAt?: number;
};

export type WebAccessSettings = {
  mode: WebAccessMode;
  provider: WebSearchProviderId;
  apiKey: string;
  searxngUrl: string;
  linkCardsEnabled: boolean;
  readPastedUrls: boolean;
  jinaFallbackEnabled: boolean;
};

export type NativeWebCitation = {
  url: string;
  title?: string;
  startIndex?: number;
  endIndex?: number;
};

export type WebFetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;
