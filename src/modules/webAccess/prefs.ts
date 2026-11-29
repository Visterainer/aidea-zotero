import { config } from "../../../package.json";
import type {
  WebAccessMode,
  WebAccessSettings,
  WebSearchProviderId,
} from "./types";

const PREF_PREFIX = `${config.prefsPrefix}.webAccess`;

const VALID_MODES = new Set<WebAccessMode>(["off", "auto", "academic"]);
const VALID_PROVIDERS = new Set<WebSearchProviderId>([
  "auto",
  "serper",
  "tavily",
  "bocha",
  "brave",
  "searxng",
]);

function readPrefRaw(suffix: string): unknown {
  try {
    if (typeof Zotero !== "undefined" && Zotero?.Prefs?.get) {
      return Zotero.Prefs.get(`${PREF_PREFIX}.${suffix}`, true);
    }
  } catch {
    /* ignore in tests or early startup */
  }
  return undefined;
}

function writePrefRaw(suffix: string, value: string | boolean): void {
  try {
    if (typeof Zotero !== "undefined" && Zotero?.Prefs?.set) {
      Zotero.Prefs.set(`${PREF_PREFIX}.${suffix}`, value, true);
    }
  } catch {
    /* ignore in tests */
  }
}

function readBoolPref(suffix: string, fallback: boolean): boolean {
  const raw = readPrefRaw(suffix);
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") {
    const normalized = raw.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return fallback;
}

function readStringPref(suffix: string, fallback = ""): string {
  const raw = readPrefRaw(suffix);
  return typeof raw === "string" ? raw.trim() : fallback;
}

export function normalizeWebAccessMode(value: unknown): WebAccessMode {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  return VALID_MODES.has(normalized as WebAccessMode)
    ? (normalized as WebAccessMode)
    : "off";
}

export function normalizeWebSearchProvider(
  value: unknown,
): WebSearchProviderId {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  return VALID_PROVIDERS.has(normalized as WebSearchProviderId)
    ? (normalized as WebSearchProviderId)
    : "auto";
}

export function getWebAccessMode(): WebAccessMode {
  return normalizeWebAccessMode(readStringPref("mode", "off"));
}

export function setWebAccessMode(mode: WebAccessMode): WebAccessMode {
  const normalized = normalizeWebAccessMode(mode);
  writePrefRaw("mode", normalized);
  return normalized;
}

export function getWebAccessSettings(): WebAccessSettings {
  const provider = normalizeWebSearchProvider(
    readStringPref("searchProvider", "auto"),
  );
  return {
    mode: getWebAccessMode(),
    provider,
    apiKey:
      provider === "auto" || provider === "searxng"
        ? ""
        : readStringPref("searchApiKey." + provider),
    searxngUrl: readStringPref("searxngUrl", ""),
    linkCardsEnabled: readBoolPref("linkCardsEnabled", true),
    readPastedUrls: readBoolPref("readPastedUrls", true),
    jinaFallbackEnabled: readBoolPref("jinaFallbackEnabled", false),
  };
}

export function setWebSearchProvider(provider: WebSearchProviderId): void {
  writePrefRaw("searchProvider", normalizeWebSearchProvider(provider));
}

export function setWebSearchApiKey(
  provider: WebSearchProviderId,
  apiKey: string,
): void {
  if (provider === "auto" || provider === "searxng") return;
  writePrefRaw("searchApiKey." + provider, apiKey.trim());
}

export function setWebSearxngUrl(url: string): void {
  writePrefRaw("searxngUrl", String(url || "").trim());
}

export function setWebLinkCardsEnabled(enabled: boolean): void {
  writePrefRaw("linkCardsEnabled", Boolean(enabled));
}

export function setWebReadPastedUrls(enabled: boolean): void {
  writePrefRaw("readPastedUrls", Boolean(enabled));
}

export function setWebJinaFallbackEnabled(enabled: boolean): void {
  writePrefRaw("jinaFallbackEnabled", Boolean(enabled));
}
