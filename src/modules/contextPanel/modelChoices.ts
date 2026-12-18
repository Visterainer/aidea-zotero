import { fnv1aHex } from "../../utils/hash";
import type { ModelProfileKey } from "./constants";
import type { ApiProfile } from "./types";
import {
  type OAuthProviderId,
  type ProviderModelOption,
} from "../../utils/oauthCli";
import {
  getSelectedProviderModels,
  normalizeModelId,
  parseModelSelectionCache,
} from "../../utils/oauthModelSelection";

function parseOAuthModelCache(
  cacheRaw: string,
): Partial<Record<OAuthProviderId, ProviderModelOption[]>> {
  if (!cacheRaw) return {};
  try {
    const parsed = JSON.parse(cacheRaw) as Partial<
      Record<OAuthProviderId, ProviderModelOption[]>
    >;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export type ModelChoice = {
  key: ModelProfileKey;
  model: string;
  provider?: string;
  /** Raw OAuth provider key (e.g. "github-copilot"), used for cache/persist lookups. */
  providerId?: string;
  /** For custom-endpoint models, the API base URL to use. */
  apiBase?: string;
  /** For custom-endpoint models, the API key to use. */
  apiKey?: string;
};

/** Human-readable labels for known OAuth providers. */
const OAUTH_PROVIDER_LABELS: Record<OAuthProviderId, string> = {
  "openai-codex": "Codex",
  "github-copilot": "Copilot",
};

/**
 * Build the model choices list from a **single source of truth**: the
 * `oauthModelListCache` (plus the `oauthModelSelectionCache` filter).
 *
 * In "custom" connection mode, the base-pref model is also included as a
 * fallback if it is not already present in the cache.
 */
export function availableModels(
  profiles: Record<ModelProfileKey, ApiProfile>,
  mode: string,
  raw: string,
  filter: string,
) {
  const choices: ModelChoice[] = [];
  // Dedup key: normalized-model + stable provider ID
  const seenModels = new Set<string>();
  const modelCache = parseOAuthModelCache(raw);
  const selectionCache = parseModelSelectionCache(filter);

  const profileKeys: ModelProfileKey[] = [
    "primary",
    "secondary",
    "tertiary",
    "quaternary",
  ];
  let slotIdx = 0;

  // ── Single source of truth: modelCache ──
  for (const provider of Object.keys(modelCache) as OAuthProviderId[]) {
    if (!Array.isArray(modelCache[provider])) continue;
    const providerModels = getSelectedProviderModels(
      provider,
      (modelCache[provider] || []).filter(
        (row) => row && typeof row.id === "string",
      ),
      selectionCache,
    );
    const label = OAUTH_PROVIDER_LABELS[provider] || provider;
    for (const row of providerModels) {
      const id = String(row.id || "").trim();
      if (!id) continue;
      const normalized = normalizeModelId(id);
      // Dedup per provider — same model under different providers is allowed
      const dedupKey = `${normalized}\x00${provider}`;
      if (seenModels.has(dedupKey)) continue;
      seenModels.add(dedupKey);
      const key = profileKeys[slotIdx % profileKeys.length] || "primary";
      choices.push({
        key,
        model: id,
        provider: label,
        providerId: provider,
        apiBase: row.apiBase,
        apiKey: row.apiKey,
      });
      slotIdx += 1;
    }
  }

  // ── Custom mode fallback ──
  // When the user is in "custom" connection mode, the base prefs may contain
  // a model that is NOT in any provider's cache.  Include it so the dropdown
  // is never empty in custom mode.
  if (mode === "custom") {
    const customModel = profiles.primary.model.trim();
    if (customModel) {
      const normalized = normalizeModelId(customModel);
      // An unchecked model must not reappear as the legacy custom fallback.
      const alreadyPresent = Object.values(modelCache).some(
        (rows) =>
          Array.isArray(rows) &&
          rows.some(
            (row) => normalizeModelId(String(row?.id || "")) === normalized,
          ),
      );
      if (!alreadyPresent) {
        choices.unshift({
          key: "primary",
          model: customModel,
          provider: "Custom API",
          providerId: "custom-primary",
          apiBase: profiles.primary.apiBase,
          apiKey: profiles.primary.apiKey,
        });
      }
    }
  }

  choices.sort((a, b) => (a.provider || "").localeCompare(b.provider || ""));
  return { profiles, choices };
}

export function pickBestDefaultModel(choices: ModelChoice[]): string {
  const parseGptVersion = (model: string): number | null => {
    const m = model.match(/^gpt-(\d+(?:\.\d+)?)/i);
    if (!m) return null;
    if (!m[1].includes(".") && m[1].length > 1) return null;
    return parseFloat(m[1]);
  };
  const isCodexSuffix = (model: string): boolean =>
    /-(codex|codex-mini|codex-max)$/i.test(model);

  let bestModel = "";
  let bestVersion = -1;
  for (const entry of choices) {
    const version = parseGptVersion(entry.model);
    if (version === null) continue;
    if (isCodexSuffix(entry.model)) continue;
    if (version > bestVersion) {
      bestVersion = version;
      bestModel = entry.model;
    }
  }
  return bestModel || choices[0]?.model || "";
}

/** A non-secret settings change detector. Do not put the endpoint, query
 * parameters or API key in the task queue or in a DOM data attribute. */
export function modelRouteStamp(choice?: ModelChoice): string {
  if (!choice) return "";
  const base = choiceProfile(choice)?.apiBase.replace(/\/+$/, "");
  return base
    ? fnv1aHex(
        JSON.stringify([
          choice.providerId,
          normalizeModelId(choice.model),
          base,
        ]),
      )
    : "";
}

/** A named provider is a constraint. Legacy name-only preferences
 * must be unambiguous among enabled models. */
export function boundChoice(
  choices: ModelChoice[],
  model: string,
  provider = "",
  expectedRoute = "",
) {
  const matches = choices.filter(
    (c) =>
      normalizeModelId(c.model) === normalizeModelId(model) &&
      (!provider || c.providerId === provider),
  );
  if (
    matches.length !== 1 ||
    (expectedRoute && modelRouteStamp(matches[0]) !== expectedRoute)
  )
    return undefined;
  return matches[0];
}

export function choiceProfile(choice?: ModelChoice) {
  if (!choice) return null;
  const provider = choice.providerId;
  const oauth = provider === "openai-codex" || provider === "github-copilot";
  const apiBase = oauth
    ? "oauth://" + provider
    : typeof choice.apiBase === "string"
      ? choice.apiBase.trim()
      : "";
  if (!oauth && !/^https?:\/\//i.test(apiBase)) return null;
  return {
    key: choice.key,
    model: choice.model,
    apiBase,
    apiKey: oauth || typeof choice.apiKey !== "string" ? "" : choice.apiKey,
  };
}
