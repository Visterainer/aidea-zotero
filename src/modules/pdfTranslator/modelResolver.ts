/* ---------------------------------------------------------------------------
 * pdfTranslator/modelResolver.ts  –  Resolve model → API credentials
 *
 * Maps a selected model name to the OAuth token / API key and endpoint URL
 * required by pdf2zh_next's OpenAI-compatible backend.
 * -------------------------------------------------------------------------*/

import { getModelChoices, getStringPref } from "../contextPanel/prefHelpers";
import { boundChoice, choiceProfile } from "../contextPanel/modelChoices";
import { normalizeModelId } from "../../utils/oauthModelSelection";
import {
  getOAuthProviderPingInfo,
  readProviderOAuthCredential,
  type OAuthProviderId,
} from "../../utils/oauthCli";

/** Credentials needed by the pdf2zh_next translation engine. */
export interface OAuthProxyConfig {
  provider: "openai-codex" | "github-copilot" | "openai-compatible";
  accessToken: string;
  accountId?: string;
  projectId?: string;
  apiBase?: string;
  apiKey?: string;
  supportedEndpoints?: string[];
  /** Codex reasoning effort injected by the bridge; omitted = model default. */
  reasoningEffort?: string;
  reasoningWire?: "reasoning_effort" | "reasoning" | "verbosity";
}

export interface TranslateCredentials {
  providerId?: string;
  /** Model identifier, e.g. "gemini-2.5-pro" */
  modelId: string;
  /** API key / OAuth access_token */
  apiKey: string;
  /**
   * API base URL in OpenAI-compatible format.
   * pdf2zh_next expects the base URL that, when appended with
   * `/chat/completions`, reaches the completions endpoint.
   * e.g. "https://generativelanguage.googleapis.com/v1beta/openai"
   */
  apiUrl: string;
  /**
   * Optional one-shot local proxy metadata.
   * When present, bridge.py starts a temporary local adapter and rewrites
   * config.toml to point pdf2zh_next to that adapter.
   */
  oauthProxy?: OAuthProxyConfig;
}

/**
 * Strip terminal `/chat/completions`, `/v1/chat/completions`, `/responses`,
 * etc. from a URL so we have a clean base URL for pdf2zh_next.
 *
 * pdf2zh_next appends its own path internally, so we only need the base.
 */
function normalizeApiBaseUrl(url: string): string {
  let cleaned = url.trim().replace(/\/+$/, "");
  // Remove trailing endpoint paths
  cleaned = cleaned.replace(/\/chat\/completions$/, "");
  cleaned = cleaned.replace(/\/responses$/, "");
  cleaned = cleaned.replace(/\/embeddings$/, "");
  // Ensure trailing /v1 or /v1beta is preserved (pdf2zh_next needs it)
  return cleaned;
}

const KNOWN_OAUTH_PROVIDERS = new Set<OAuthProviderId>([
  "openai-codex",
  "github-copilot",
]);

type CachedOAuthModelRow = {
  id: string;
  apiBase?: string;
  apiKey?: string;
  supportedEndpoints?: string[];
};

function parseOAuthModelCache(): Partial<
  Record<OAuthProviderId, CachedOAuthModelRow[]>
> {
  const raw = getStringPref("oauthModelListCache").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Partial<
      Record<OAuthProviderId, CachedOAuthModelRow[]>
    >;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getCachedProviderModel(
  provider: OAuthProviderId,
  modelName: string,
  cache: Partial<Record<OAuthProviderId, CachedOAuthModelRow[]>>,
): CachedOAuthModelRow | null {
  const models = cache[provider];
  if (!Array.isArray(models)) return null;
  const normalizedModel = normalizeModelId(modelName);
  return (
    models.find(
      (row) => normalizeModelId(String(row.id || "")) === normalizedModel,
    ) || null
  );
}

function extractBearerToken(headers: Record<string, string>): string {
  const auth = String(headers.Authorization || "").trim();
  if (!auth) return "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : "";
}

async function resolveOAuthProviderCredentials(
  provider: OAuthProviderId,
  modelId: string,
): Promise<TranslateCredentials | null> {
  const credential = await readProviderOAuthCredential(provider);
  if (!credential?.accessToken) return null;

  // OAuth-backed providers need a short-lived local adapter started by bridge.py.
  // This keeps pdf2zh_next on its fixed /chat/completions client while we
  // translate upstream auth and endpoint requirements per provider/model.
  if (provider === "openai-codex") {
    return {
      modelId,
      apiKey: "aidea-oauth-proxy",
      apiUrl: "http://127.0.0.1:1/v1",
      oauthProxy: {
        provider,
        accessToken: credential.accessToken,
        accountId: credential.accountId,
      },
    };
  }

  if (provider === "github-copilot") {
    // The bridge cannot refresh this short-lived token mid-job, so do not
    // start a translation on one that is close to expiring.
    const pingInfo = await getOAuthProviderPingInfo(provider, {
      minRemainingMs: 25 * 60 * 1000,
    });
    if (!pingInfo?.apiBase) return null;
    const tokenFromPing = extractBearerToken(pingInfo.headers || {});
    const token = tokenFromPing || credential.accessToken;
    if (!token) return null;
    const cache = parseOAuthModelCache();
    const cachedModel = getCachedProviderModel(provider, modelId, cache);
    return {
      modelId,
      apiKey: "aidea-oauth-proxy",
      apiUrl: "http://127.0.0.1:1/v1",
      oauthProxy: {
        provider,
        accessToken: token,
        apiBase: normalizeApiBaseUrl(pingInfo.apiBase),
        supportedEndpoints: Array.isArray(cachedModel?.supportedEndpoints)
          ? cachedModel?.supportedEndpoints
          : undefined,
      },
    };
  }

  return null;
}

/** Resolve only through enabled choices. Legacy selections must be unique. */
export async function resolveModelCredentials(
  modelName: string,
  providerId?: string,
  routeStamp?: string,
): Promise<TranslateCredentials | null> {
  if (!modelName) return null;

  const { choices } = getModelChoices();
  const entry = boundChoice(choices, modelName, providerId, routeStamp);
  if (!entry) return null;
  if (KNOWN_OAUTH_PROVIDERS.has(entry.providerId as OAuthProviderId)) {
    const result = await resolveOAuthProviderCredentials(
      entry.providerId as OAuthProviderId,
      entry.model,
    );
    return result && { ...result, providerId: entry.providerId };
  }
  const profile = choiceProfile(entry);
  if (!profile) return null;
  return {
    modelId: profile.model,
    providerId: entry.providerId,
    apiKey: "aidea-oauth-proxy",
    apiUrl: "http://127.0.0.1:1/v1",
    oauthProxy: {
      provider: "openai-compatible",
      accessToken: "",
      apiKey: profile.apiKey.trim(),
      apiBase: normalizeApiBaseUrl(profile.apiBase),
    },
  };
}

/**
 * Convenience: resolve and throw a user-friendly error if credentials are
 * missing.
 */
export async function resolveModelCredentialsOrThrow(
  modelName: string,
  providerId?: string,
  routeStamp?: string,
): Promise<TranslateCredentials> {
  const creds = await resolveModelCredentials(
    modelName,
    providerId,
    routeStamp,
  );
  if (!creds) {
    if (providerId)
      throw new Error(
        `Cannot use the selected provider "${providerId}" for model "${modelName}". Restore its configuration or select a different provider explicitly.`,
      );
    throw new Error(
      `Cannot resolve API credentials for model "${modelName}". Please select an enabled model and provider.`,
    );
  }
  return creds;
}
