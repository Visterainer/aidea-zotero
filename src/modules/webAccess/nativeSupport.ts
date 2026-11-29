import { webUrlKey } from "./urlSafety";
import type { NativeWebCitation } from "./types";

export class NativeWebSearchUnsupportedError extends Error {
  readonly code = "NATIVE_WEB_SEARCH_UNSUPPORTED";
  constructor(
    message = "Native web search tool is not supported by this endpoint",
  ) {
    super(message);
    this.name = "NativeWebSearchUnsupportedError";
  }
}

export function isNativeWebSearchUnsupportedError(
  error: unknown,
): error is NativeWebSearchUnsupportedError {
  return (
    error instanceof NativeWebSearchUnsupportedError ||
    (Boolean(error) &&
      typeof error === "object" &&
      (error as { code?: unknown }).code === "NATIVE_WEB_SEARCH_UNSUPPORTED")
  );
}

/**
 * Detect HTTP 400/422 errors indicating that the endpoint rejected the
 * `{ type: "web_search" }` tool declaration so callers can fall back cleanly.
 */
export function isWebSearchToolRejection(
  status: number,
  errorText: string,
): boolean {
  if (status !== 400 && status !== 422 && status !== 404) return false;
  const text = String(errorText || "").toLowerCase();
  if (!text) return false;
  return (
    text.includes("web_search") ||
    (text.includes("tool") &&
      (text.includes("unsupported") ||
        text.includes("not supported") ||
        text.includes("invalid") ||
        text.includes("unknown") ||
        text.includes("not allowed")))
  );
}

/**
 * Extract `url_citation` annotations from OpenAI Responses API events/items.
 */
export function extractUrlCitationsFromResponsesNode(
  node: unknown,
  out: NativeWebCitation[] = [],
  seen = new Set<string>(),
): NativeWebCitation[] {
  if (!node || typeof node !== "object") return out;
  const obj = node as Record<string, any>;

  const pushAnnotation = (ann: unknown) => {
    if (!ann || typeof ann !== "object") return;
    const typed = ann as Record<string, any>;
    const rawUrl =
      typeof typed.url === "string"
        ? typed.url.trim()
        : typeof typed.url_citation?.url === "string"
          ? typed.url_citation.url.trim()
          : "";
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return;
    const key = webUrlKey(rawUrl);
    if (seen.has(key)) return;
    seen.add(key);
    const title =
      typeof typed.title === "string"
        ? typed.title.trim()
        : typeof typed.url_citation?.title === "string"
          ? typed.url_citation.title.trim()
          : undefined;
    const startIndex = Number.isFinite(Number(typed.start_index))
      ? Number(typed.start_index)
      : undefined;
    const endIndex = Number.isFinite(Number(typed.end_index))
      ? Number(typed.end_index)
      : undefined;
    out.push({ url: rawUrl, title: title || undefined, startIndex, endIndex });
  };

  if (obj.type === "url_citation" || obj.url_citation) {
    pushAnnotation(obj);
  }
  if (obj.annotation) {
    pushAnnotation(obj.annotation);
  }
  if (Array.isArray(obj.annotations)) {
    for (const ann of obj.annotations) pushAnnotation(ann);
  }
  if (Array.isArray(obj.content)) {
    for (const part of obj.content) {
      extractUrlCitationsFromResponsesNode(part, out, seen);
    }
  }
  if (Array.isArray(obj.output)) {
    for (const item of obj.output) {
      extractUrlCitationsFromResponsesNode(item, out, seen);
    }
  }
  if (obj.item && typeof obj.item === "object") {
    extractUrlCitationsFromResponsesNode(obj.item, out, seen);
  }
  if (obj.response && typeof obj.response === "object") {
    extractUrlCitationsFromResponsesNode(obj.response, out, seen);
  }
  return out;
}

/** Per-session cache of endpoints known not to support native web_search. */
export const nativeWebSearchUnsupportedCache = new Set<string>();
