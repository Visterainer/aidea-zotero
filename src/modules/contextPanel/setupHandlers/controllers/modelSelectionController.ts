import { getStringPref, currentChatChoice } from "../../prefHelpers";
export { getModelChoices } from "../../prefHelpers";
export {
  pickBestDefaultModel,
  boundChoice,
  choiceProfile,
  type ModelChoice,
} from "../../modelChoices";

const LAST_MODEL_NAME_PREF = "lastUsedModelName";
const LAST_MODEL_PROVIDER_PREF = "lastUsedModelProvider";

export function getPersistedModelName(): string {
  return getStringPref(LAST_MODEL_NAME_PREF).trim();
}

export function getPersistedModelProvider(): string {
  return getStringPref(LAST_MODEL_PROVIDER_PREF).trim();
}

export function persistModelName(modelName: string): void {
  try {
    Zotero.Prefs.set(
      `${addon.data.config.prefsPrefix}.${LAST_MODEL_NAME_PREF}`,
      modelName,
      true,
    );
  } catch {
    /* ignore */
  }
}

export function persistModelProvider(
  provider: string,
  routeStamp: string,
): void {
  try {
    Zotero.Prefs.set(
      `${addon.data.config.prefsPrefix}.${LAST_MODEL_PROVIDER_PREF}`,
      provider,
      true,
    );
    Zotero.Prefs.set(
      `${addon.data.config.prefsPrefix}.lastUsedModelRoute`,
      routeStamp,
      true,
    );
  } catch {
    /* ignore */
  }
}

export function getSelectedModelInfo(itemId: number | null) {
  const { choices, entry } = currentChatChoice(itemId);
  return {
    selected: entry?.key || ("primary" as const),
    choices,
    currentModel: entry?.model || "",
    currentProvider: entry?.provider || "",
    currentProviderId: entry?.providerId || "",
  };
}
