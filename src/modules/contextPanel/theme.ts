import { config } from "../../../package.json";

import { getPanelDisposeSignal } from "./heightSync";
import { findPanelSkin, syncPanelSkin } from "./skins/registry";

export type BuiltinComposerThemeId =
  | "default"
  | "blue-porcelain"
  | "eye-green"
  | "warm-cream"
  | "premium-gray"
  | "midnight-black"
  | "sakura-pink";

export type ComposerThemeSelection =
  | BuiltinComposerThemeId
  | `custom:${string}`
  | `skin:${string}`;

export type ComposerThemeLabelKey =
  | "composerThemeDefault"
  | "composerThemeBluePorcelain"
  | "composerThemeEyeGreen"
  | "composerThemeWarmCream"
  | "composerThemePremiumGray"
  | "composerThemeMidnightBlack"
  | "composerThemeSakuraPink";

export const BUILTIN_COMPOSER_THEME_OPTIONS: Array<{
  value: BuiltinComposerThemeId;
  labelKey: ComposerThemeLabelKey;
  fallbackName: string;
}> = [
  { value: "default", labelKey: "composerThemeDefault", fallbackName: "默认" },
  {
    value: "blue-porcelain",
    labelKey: "composerThemeBluePorcelain",
    fallbackName: "青花瓷",
  },
  {
    value: "eye-green",
    labelKey: "composerThemeEyeGreen",
    fallbackName: "护眼绿",
  },
  {
    value: "warm-cream",
    labelKey: "composerThemeWarmCream",
    fallbackName: "米白色",
  },
  {
    value: "premium-gray",
    labelKey: "composerThemePremiumGray",
    fallbackName: "高级灰",
  },
  {
    value: "midnight-black",
    labelKey: "composerThemeMidnightBlack",
    fallbackName: "暗夜黑",
  },
  {
    value: "sakura-pink",
    labelKey: "composerThemeSakuraPink",
    fallbackName: "樱花粉",
  },
];

const BUILTIN_THEME_IDS = new Set(
  BUILTIN_COMPOSER_THEME_OPTIONS.map((option) => option.value),
);

const LEGACY_THEME_ALIASES: Record<string, BuiltinComposerThemeId> = {
  "soft-blue": "blue-porcelain",
  "paper-mint": "eye-green",
  porcelain: "warm-cream",
  graphite: "midnight-black",
};

export type ThemeColorMode = "color" | "system" | "transparent";
export type ThemeColorValue = `#${string}` | ThemeColorMode;

export type ThemeColorKey =
  | "chatBg"
  | "text"
  | "mutedText"
  | "border"
  | "shadowColor"
  | "accent"
  | "keyword"
  | "link"
  | "userBubbleBg"
  | "userBubbleText"
  | "userBubbleBorder"
  | "assistantBubbleBg"
  | "assistantBubbleText"
  | "assistantBubbleBorder"
  | "composerBg"
  | "inputBg"
  | "inputText"
  | "inputPlaceholder"
  | "codeBg"
  | "codeText"
  | "menuBg"
  | "chipBg";

export type ComposerThemePalette = Record<ThemeColorKey, ThemeColorValue>;

export type CustomComposerTheme = {
  id: `custom:${string}`;
  name: string;
  palette: ComposerThemePalette;
  createdAt: number;
  updatedAt: number;
};

export const COMPOSER_THEME_COLOR_CONTROLS: Array<{
  key: ThemeColorKey;
  labelKey: string;
}> = [
  { key: "chatBg", labelKey: "composerThemeCustomChatBg" },
  { key: "text", labelKey: "composerThemeCustomText" },
  { key: "mutedText", labelKey: "composerThemeCustomMutedText" },
  { key: "border", labelKey: "composerThemeCustomBorder" },
  { key: "shadowColor", labelKey: "composerThemeCustomShadow" },
  { key: "accent", labelKey: "composerThemeCustomAccent" },
  { key: "keyword", labelKey: "composerThemeCustomKeyword" },
  { key: "link", labelKey: "composerThemeCustomLink" },
  { key: "userBubbleBg", labelKey: "composerThemeCustomUserBubbleBg" },
  { key: "userBubbleText", labelKey: "composerThemeCustomUserBubbleText" },
  { key: "userBubbleBorder", labelKey: "composerThemeCustomUserBubbleBorder" },
  {
    key: "assistantBubbleBg",
    labelKey: "composerThemeCustomAssistantBubbleBg",
  },
  {
    key: "assistantBubbleText",
    labelKey: "composerThemeCustomAssistantBubbleText",
  },
  {
    key: "assistantBubbleBorder",
    labelKey: "composerThemeCustomAssistantBubbleBorder",
  },
  { key: "composerBg", labelKey: "composerThemeCustomComposerBg" },
  { key: "inputBg", labelKey: "composerThemeCustomInputBg" },
  { key: "inputText", labelKey: "composerThemeCustomInputText" },
  { key: "inputPlaceholder", labelKey: "composerThemeCustomInputPlaceholder" },
  { key: "codeBg", labelKey: "composerThemeCustomCodeBg" },
  { key: "codeText", labelKey: "composerThemeCustomCodeText" },
  { key: "menuBg", labelKey: "composerThemeCustomMenuBg" },
  { key: "chipBg", labelKey: "composerThemeCustomChipBg" },
];

const CSS_VARIABLE_BY_COLOR_KEY: Record<ThemeColorKey, string> = {
  chatBg: "--llm-theme-chat-bg",
  text: "--llm-theme-chat-fg",
  mutedText: "--llm-theme-chat-muted",
  border: "--llm-theme-border",
  shadowColor: "--llm-theme-shadow-color",
  accent: "--llm-theme-accent",
  keyword: "--llm-theme-keyword",
  link: "--llm-theme-link",
  userBubbleBg: "--llm-theme-user-bubble-bg",
  userBubbleText: "--llm-theme-user-bubble-fg",
  userBubbleBorder: "--llm-theme-user-bubble-border",
  assistantBubbleBg: "--llm-theme-assistant-bubble-bg",
  assistantBubbleText: "--llm-theme-assistant-bubble-fg",
  assistantBubbleBorder: "--llm-theme-assistant-bubble-border",
  composerBg: "--llm-theme-composer-bg",
  inputBg: "--llm-theme-input-bg",
  inputText: "--llm-theme-input-fg",
  inputPlaceholder: "--llm-theme-input-placeholder",
  codeBg: "--llm-theme-code-bg",
  codeText: "--llm-theme-code-fg",
  menuBg: "--llm-theme-menu-bg",
  chipBg: "--llm-theme-chip-bg",
};

const THEME_CSS_VARIABLES = Object.values(CSS_VARIABLE_BY_COLOR_KEY);
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export const PLUGIN_THEME_PREF_KEYS = {
  selection: "composerTheme",
  legacyCustom: "composerThemeCustom",
  customList: "composerThemeCustomList",
  builtinOverrides: "composerThemeBuiltinOverrides",
} as const;

export type PluginThemeState = {
  selection: ComposerThemeSelection;
  customThemes: CustomComposerTheme[];
  builtinOverrides: BuiltinComposerThemeOverrides;
  palette: ComposerThemePalette;
  surface: boolean;
};

const palette = (
  values: Record<ThemeColorKey, ThemeColorValue>,
): ComposerThemePalette => values;

// The 3.6.1 palettes let us distinguish colors a user changed from the
// unchanged values in the full-palette overrides written by older versions.
const LEGACY_BUILTIN_COMPOSER_THEME_PALETTES: Record<
  BuiltinComposerThemeId,
  ComposerThemePalette
> = {
  default: palette({
    chatBg: "transparent",
    text: "system",
    mutedText: "system",
    border: "system",
    shadowColor: "transparent",
    accent: "system",
    keyword: "system",
    link: "system",
    userBubbleBg: "system",
    userBubbleText: "#ffffff",
    userBubbleBorder: "system",
    assistantBubbleBg: "transparent",
    assistantBubbleText: "system",
    assistantBubbleBorder: "transparent",
    composerBg: "system",
    inputBg: "system",
    inputText: "system",
    inputPlaceholder: "system",
    codeBg: "system",
    codeText: "system",
    menuBg: "system",
    chipBg: "transparent",
  }),
  "blue-porcelain": palette({
    chatBg: "transparent",
    text: "#1f3342",
    mutedText: "#64727c",
    border: "#cbdde8",
    shadowColor: "#6a8da3",
    accent: "#2d6f88",
    keyword: "#1f7896",
    link: "#1f7a9a",
    userBubbleBg: "#2d6f88",
    userBubbleText: "#ffffff",
    userBubbleBorder: "#2d6f88",
    assistantBubbleBg: "#ffffff",
    assistantBubbleText: "#1f3342",
    assistantBubbleBorder: "#d9e6ee",
    composerBg: "#edf5f8",
    inputBg: "#fbfdfe",
    inputText: "system",
    inputPlaceholder: "system",
    codeBg: "#edf4f7",
    codeText: "#213847",
    menuBg: "#ffffff",
    chipBg: "#edf4f7",
  }),
  "eye-green": palette({
    chatBg: "transparent",
    text: "#26342b",
    mutedText: "#66766a",
    border: "#d5e3d4",
    shadowColor: "#6f9279",
    accent: "#2f7d5a",
    keyword: "#2f7d5a",
    link: "#1f7a64",
    userBubbleBg: "#2f7d5a",
    userBubbleText: "#ffffff",
    userBubbleBorder: "#2f7d5a",
    assistantBubbleBg: "#fffdf8",
    assistantBubbleText: "#26342b",
    assistantBubbleBorder: "#d9e7d7",
    composerBg: "#edf6eb",
    inputBg: "#fbfff9",
    inputText: "system",
    inputPlaceholder: "system",
    codeBg: "#eef5ec",
    codeText: "#25392c",
    menuBg: "#fffdf8",
    chipBg: "#eef5ec",
  }),
  "warm-cream": palette({
    chatBg: "transparent",
    text: "#312c24",
    mutedText: "#746a5f",
    border: "#e4d8c6",
    shadowColor: "#9b835f",
    accent: "#74684d",
    keyword: "#8a6840",
    link: "#5f6f87",
    userBubbleBg: "#6f6a5a",
    userBubbleText: "#ffffff",
    userBubbleBorder: "#6f6a5a",
    assistantBubbleBg: "#fffdf8",
    assistantBubbleText: "#312c24",
    assistantBubbleBorder: "#eadfcd",
    composerBg: "#f2ecdf",
    inputBg: "#fffdf8",
    inputText: "system",
    inputPlaceholder: "system",
    codeBg: "#f1eadc",
    codeText: "#3b3328",
    menuBg: "#fffdf8",
    chipBg: "#f1eadc",
  }),
  "premium-gray": palette({
    chatBg: "transparent",
    text: "#25282a",
    mutedText: "#6e7376",
    border: "#d7dadd",
    shadowColor: "#737b80",
    accent: "#4d6675",
    keyword: "#4d6675",
    link: "#2c7280",
    userBubbleBg: "#465864",
    userBubbleText: "#ffffff",
    userBubbleBorder: "#465864",
    assistantBubbleBg: "#ffffff",
    assistantBubbleText: "#25282a",
    assistantBubbleBorder: "#dde0e2",
    composerBg: "#edeff0",
    inputBg: "#fbfbfa",
    inputText: "system",
    inputPlaceholder: "system",
    codeBg: "#eceeef",
    codeText: "#2b2f31",
    menuBg: "#ffffff",
    chipBg: "#eceeef",
  }),
  "midnight-black": palette({
    chatBg: "transparent",
    text: "#e7e4dc",
    mutedText: "#a8ada8",
    border: "#3a403d",
    shadowColor: "#000000",
    accent: "#2f7d6d",
    keyword: "#7ed6c5",
    link: "#86d6c9",
    userBubbleBg: "#2f7d6d",
    userBubbleText: "#f8fbf8",
    userBubbleBorder: "#3a9a87",
    assistantBubbleBg: "#222426",
    assistantBubbleText: "#e7e4dc",
    assistantBubbleBorder: "#3a403d",
    composerBg: "#202322",
    inputBg: "#2a2e2c",
    inputText: "#eef3ee",
    inputPlaceholder: "#9ba59f",
    codeBg: "#111716",
    codeText: "#dce7df",
    menuBg: "#202223",
    chipBg: "#24302d",
  }),
  "sakura-pink": palette({
    chatBg: "transparent",
    text: "#33282e",
    mutedText: "#7a6870",
    border: "#ead5df",
    shadowColor: "#b9839c",
    accent: "#b8547a",
    keyword: "#b8547a",
    link: "#8663a8",
    userBubbleBg: "#b8547a",
    userBubbleText: "#ffffff",
    userBubbleBorder: "#b8547a",
    assistantBubbleBg: "#ffffff",
    assistantBubbleText: "#33282e",
    assistantBubbleBorder: "#efdce5",
    composerBg: "#faedf2",
    inputBg: "#fff8fb",
    inputText: "system",
    inputPlaceholder: "system",
    codeBg: "#f8edf2",
    codeText: "#3b2b32",
    menuBg: "#ffffff",
    chipBg: "#f8edf2",
  }),
};

export const BUILTIN_COMPOSER_THEME_PALETTES: Record<
  BuiltinComposerThemeId,
  ComposerThemePalette
> = {
  default: LEGACY_BUILTIN_COMPOSER_THEME_PALETTES.default,
  "blue-porcelain": palette({
    ...LEGACY_BUILTIN_COMPOSER_THEME_PALETTES["blue-porcelain"],
    inputText: "#1f3342",
    inputPlaceholder: "#657985",
  }),
  "eye-green": palette({
    ...LEGACY_BUILTIN_COMPOSER_THEME_PALETTES["eye-green"],
    chatBg: "#f4f7f2",
    text: "#26342c",
    mutedText: "#607168",
    border: "#cfdbd0",
    shadowColor: "#405e4b",
    accent: "#3e6f57",
    keyword: "#356b50",
    link: "#2d6d5a",
    userBubbleBg: "#3e6f57",
    userBubbleBorder: "#3e6f57",
    assistantBubbleBg: "#fffefd",
    assistantBubbleText: "#26342c",
    assistantBubbleBorder: "#d7e0d4",
    composerBg: "#e9f0e9",
    inputBg: "#ffffff",
    inputText: "#26342c",
    inputPlaceholder: "#68796d",
    codeBg: "#e9f0e9",
    codeText: "#263a2d",
    menuBg: "#fffefd",
    chipBg: "#edf3eb",
  }),
  "warm-cream": palette({
    ...LEGACY_BUILTIN_COMPOSER_THEME_PALETTES["warm-cream"],
    chatBg: "#f7f4ed",
    text: "#383128",
    mutedText: "#746b5e",
    border: "#dfd6c7",
    shadowColor: "#665840",
    accent: "#765b42",
    keyword: "#765b42",
    link: "#526878",
    userBubbleBg: "#765b42",
    userBubbleBorder: "#765b42",
    assistantBubbleBg: "#fffefa",
    assistantBubbleText: "#383128",
    assistantBubbleBorder: "#e7decf",
    composerBg: "#f0e9dc",
    inputBg: "#fffdf8",
    inputText: "#383128",
    inputPlaceholder: "#807466",
    codeBg: "#efe8dc",
    codeText: "#40372d",
    menuBg: "#fffefa",
    chipBg: "#f3ecdf",
  }),
  "premium-gray": palette({
    ...LEGACY_BUILTIN_COMPOSER_THEME_PALETTES["premium-gray"],
    chatBg: "#f4f5f6",
    text: "#252d33",
    mutedText: "#65717a",
    border: "#d4dbe0",
    shadowColor: "#3d4b55",
    accent: "#455e6b",
    keyword: "#455e6b",
    link: "#315f72",
    userBubbleBg: "#455e6b",
    userBubbleBorder: "#455e6b",
    assistantBubbleText: "#252d33",
    assistantBubbleBorder: "#dce1e4",
    composerBg: "#e9edef",
    inputBg: "#ffffff",
    inputText: "#252d33",
    inputPlaceholder: "#6d7980",
    codeBg: "#eceff1",
    codeText: "#2b3338",
    chipBg: "#eef1f2",
  }),
  "midnight-black": palette({
    ...LEGACY_BUILTIN_COMPOSER_THEME_PALETTES["midnight-black"],
    chatBg: "#151d22",
    text: "#e8eef0",
    mutedText: "#a9b9c0",
    border: "#35444b",
    shadowColor: "#05090b",
    accent: "#176d72",
    keyword: "#88d6d0",
    link: "#8ad8d6",
    userBubbleBg: "#176d72",
    userBubbleText: "#ffffff",
    userBubbleBorder: "#31868a",
    assistantBubbleBg: "#202a30",
    assistantBubbleText: "#e8eef0",
    assistantBubbleBorder: "#35444b",
    composerBg: "#1d272d",
    inputBg: "#28353b",
    inputText: "#edf4f5",
    inputPlaceholder: "#aabac0",
    codeBg: "#111b20",
    codeText: "#e1edef",
    menuBg: "#202a30",
    chipBg: "#28363b",
  }),
  "sakura-pink": palette({
    ...LEGACY_BUILTIN_COMPOSER_THEME_PALETTES["sakura-pink"],
    chatBg: "#fbf6f7",
    text: "#382e33",
    mutedText: "#796a70",
    border: "#e7d9dd",
    shadowColor: "#8a6673",
    accent: "#9d536c",
    keyword: "#98536b",
    link: "#79566f",
    userBubbleBg: "#9d536c",
    userBubbleBorder: "#9d536c",
    assistantBubbleText: "#382e33",
    assistantBubbleBorder: "#ecdee2",
    composerBg: "#f5ecef",
    inputBg: "#fffbfc",
    inputText: "#382e33",
    inputPlaceholder: "#85747b",
    codeBg: "#f7f0f2",
    codeText: "#403139",
    chipBg: "#f8f0f2",
  }),
};

const normalizeHexColor = (value: string): `#${string}` | null => {
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed)
    ? (trimmed.toLowerCase() as `#${string}`)
    : null;
};

export function normalizeThemeColorValue(
  value: unknown,
  fallback: ThemeColorValue,
): ThemeColorValue {
  if (value === "system" || value === "transparent") return value;
  if (typeof value === "string") {
    const color = normalizeHexColor(value);
    if (color) return color;
  }
  return fallback;
}

export function normalizePalette(
  value: unknown,
  fallback: ComposerThemePalette,
): ComposerThemePalette {
  const source =
    value && typeof value === "object"
      ? (value as Partial<Record<ThemeColorKey, unknown>>)
      : {};
  const result = { ...fallback };
  for (const key of Object.keys(result) as ThemeColorKey[]) {
    result[key] = normalizeThemeColorValue(source[key], fallback[key]);
  }
  return result;
}

export function palettesEqual(
  left: ComposerThemePalette,
  right: ComposerThemePalette,
): boolean {
  return (
    Object.keys(BUILTIN_COMPOSER_THEME_PALETTES.default) as ThemeColorKey[]
  ).every((key) => left[key] === right[key]);
}

export function parseCustomComposerThemes(raw: unknown): CustomComposerTheme[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const themes: CustomComposerTheme[] = [];
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const record = item as Partial<CustomComposerTheme>;
      const rawId = typeof record.id === "string" ? record.id : "";
      const id = rawId.startsWith("custom:")
        ? (rawId as `custom:${string}`)
        : (`custom:${rawId}` as `custom:${string}`);
      const name = typeof record.name === "string" ? record.name.trim() : "";
      const nameKey = name.toLocaleLowerCase();
      if (
        !id ||
        id === "custom:" ||
        !name ||
        seenIds.has(id) ||
        seenNames.has(nameKey)
      ) {
        continue;
      }
      seenIds.add(id);
      seenNames.add(nameKey);
      const createdAt =
        typeof record.createdAt === "number" &&
        Number.isFinite(record.createdAt)
          ? record.createdAt
          : Date.now();
      const updatedAt =
        typeof record.updatedAt === "number" &&
        Number.isFinite(record.updatedAt)
          ? record.updatedAt
          : createdAt;
      themes.push({
        id,
        name,
        palette: normalizePalette(
          record.palette,
          BUILTIN_COMPOSER_THEME_PALETTES["blue-porcelain"],
        ),
        createdAt,
        updatedAt,
      });
    }
    return themes;
  } catch {
    return [];
  }
}

export function serializeCustomComposerThemes(
  themes: CustomComposerTheme[],
): string {
  return JSON.stringify(
    themes.map((theme) => ({
      id: theme.id,
      name: theme.name.trim(),
      palette: normalizePalette(theme.palette, theme.palette),
      createdAt: theme.createdAt,
      updatedAt: theme.updatedAt,
    })),
  );
}

// Older versions only read the built-in theme ids, so they ignore this key.
const OVERRIDES_FORMAT_KEY = "__v";
const OVERRIDES_FORMAT_VERSION = 2;

export type BuiltinComposerThemeOverrides = Partial<
  Record<BuiltinComposerThemeId, Partial<ComposerThemePalette>>
>;

export function parseBuiltinComposerThemeOverrides(
  raw: unknown,
): BuiltinComposerThemeOverrides {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const record = parsed as Partial<Record<BuiltinComposerThemeId, unknown>>;
    // Written by this format's serializer. Without it, an override that sets
    // every colour is indistinguishable from a 3.6.1 full palette and would
    // lose any colour that happens to equal the old default.
    const isCurrentFormat =
      (parsed as Record<string, unknown>)[OVERRIDES_FORMAT_KEY] ===
      OVERRIDES_FORMAT_VERSION;
    const overrides: BuiltinComposerThemeOverrides = {};
    for (const id of BUILTIN_THEME_IDS) {
      const override = record[id];
      if (!override || typeof override !== "object") continue;
      const source = override as Partial<Record<ThemeColorKey, unknown>>;
      const keys = Object.keys(
        BUILTIN_COMPOSER_THEME_PALETTES[id],
      ) as ThemeColorKey[];
      const isLegacyFullPalette =
        !isCurrentFormat &&
        keys.every((key) => Object.prototype.hasOwnProperty.call(source, key));
      const changed: Partial<ComposerThemePalette> = {};
      for (const key of keys) {
        if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
        const next = normalizeThemeColorValue(
          source[key],
          BUILTIN_COMPOSER_THEME_PALETTES[id][key],
        );
        if (
          isLegacyFullPalette &&
          next === LEGACY_BUILTIN_COMPOSER_THEME_PALETTES[id][key]
        ) {
          continue;
        }
        if (next !== BUILTIN_COMPOSER_THEME_PALETTES[id][key]) {
          changed[key] = next;
        }
      }
      if (Object.keys(changed).length) overrides[id] = changed;
    }
    return overrides;
  } catch {
    return {};
  }
}

export function serializeBuiltinComposerThemeOverrides(
  overrides: BuiltinComposerThemeOverrides,
): string {
  const normalized: BuiltinComposerThemeOverrides = {};
  for (const id of BUILTIN_THEME_IDS) {
    const override = overrides[id];
    if (!override) continue;
    const changed: Partial<ComposerThemePalette> = {};
    for (const key of Object.keys(
      BUILTIN_COMPOSER_THEME_PALETTES[id],
    ) as ThemeColorKey[]) {
      if (!Object.prototype.hasOwnProperty.call(override, key)) continue;
      const next = normalizeThemeColorValue(
        override[key],
        BUILTIN_COMPOSER_THEME_PALETTES[id][key],
      );
      if (next !== BUILTIN_COMPOSER_THEME_PALETTES[id][key]) {
        changed[key] = next;
      }
    }
    if (Object.keys(changed).length) normalized[id] = changed;
  }
  return Object.keys(normalized).length
    ? JSON.stringify({
        [OVERRIDES_FORMAT_KEY]: OVERRIDES_FORMAT_VERSION,
        ...normalized,
      })
    : "";
}

export function createCustomComposerThemeId(): `custom:${string}` {
  return `custom:${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

export function normalizeComposerThemeSelection(
  value: unknown,
  customThemes: CustomComposerTheme[] = [],
): ComposerThemeSelection {
  if (typeof value !== "string") return "default";
  if (value in LEGACY_THEME_ALIASES) return LEGACY_THEME_ALIASES[value];
  if (BUILTIN_THEME_IDS.has(value as BuiltinComposerThemeId)) {
    return value as BuiltinComposerThemeId;
  }
  const skin = findPanelSkin(value);
  if (skin) return skin.id;
  if (value.startsWith("custom:")) {
    return customThemes.some((theme) => theme.id === value)
      ? (value as `custom:${string}`)
      : "default";
  }
  if (value === "custom") {
    return customThemes[0]?.id || "default";
  }
  return "default";
}

export function isBuiltinComposerTheme(
  selection: ComposerThemeSelection,
): selection is BuiltinComposerThemeId {
  return BUILTIN_THEME_IDS.has(selection as BuiltinComposerThemeId);
}

export function getBuiltinComposerThemePalette(
  id: BuiltinComposerThemeId,
  overrides: BuiltinComposerThemeOverrides = {},
): ComposerThemePalette {
  return overrides[id]
    ? normalizePalette(overrides[id], BUILTIN_COMPOSER_THEME_PALETTES[id])
    : { ...BUILTIN_COMPOSER_THEME_PALETTES[id] };
}

export function getEffectiveComposerThemePalette(
  selection: ComposerThemeSelection,
  customThemes: CustomComposerTheme[] = [],
  overrides: BuiltinComposerThemeOverrides = {},
): ComposerThemePalette {
  if (isBuiltinComposerTheme(selection)) {
    return getBuiltinComposerThemePalette(selection, overrides);
  }
  const custom = customThemes.find((theme) => theme.id === selection);
  return custom
    ? normalizePalette(custom.palette, custom.palette)
    : { ...BUILTIN_COMPOSER_THEME_PALETTES.default };
}

export function shouldApplyComposerThemeSurface(
  selection: ComposerThemeSelection,
  paletteValue: ComposerThemePalette,
): boolean {
  if (findPanelSkin(selection)) return false;
  if (selection !== "default") return true;
  return !palettesEqual(paletteValue, BUILTIN_COMPOSER_THEME_PALETTES.default);
}

export function resolvePluginThemeState(
  rawSelection: unknown,
  rawCustomThemes?: unknown,
  rawBuiltinOverrides?: unknown,
): PluginThemeState {
  const customThemes = parseCustomComposerThemes(rawCustomThemes);
  const builtinOverrides =
    parseBuiltinComposerThemeOverrides(rawBuiltinOverrides);
  const selection = normalizeComposerThemeSelection(rawSelection, customThemes);
  const paletteValue = getEffectiveComposerThemePalette(
    selection,
    customThemes,
    builtinOverrides,
  );
  return {
    selection,
    customThemes,
    builtinOverrides,
    palette: paletteValue,
    surface: shouldApplyComposerThemeSurface(selection, paletteValue),
  };
}

function getPluginThemePref(key: string): unknown {
  try {
    return Zotero.Prefs.get(`${config.prefsPrefix}.${key}`, true);
  } catch {
    return "";
  }
}

export function readCurrentPluginThemeState(): PluginThemeState {
  return resolvePluginThemeState(
    getPluginThemePref(PLUGIN_THEME_PREF_KEYS.selection) || "default",
    getPluginThemePref(PLUGIN_THEME_PREF_KEYS.customList),
    getPluginThemePref(PLUGIN_THEME_PREF_KEYS.builtinOverrides),
  );
}

export function applyComposerThemePaletteToRoot(
  root: HTMLElement,
  selection: ComposerThemeSelection,
  paletteValue: ComposerThemePalette,
): void {
  const surface = shouldApplyComposerThemeSurface(selection, paletteValue);
  root.dataset.composerTheme = selection;
  root.dataset.composerThemeSurface = surface ? "true" : "false";
  for (const variable of THEME_CSS_VARIABLES) {
    root.style.removeProperty(variable);
  }
  syncPanelSkin(root, selection);
  if (!surface) return;
  for (const [key, variable] of Object.entries(
    CSS_VARIABLE_BY_COLOR_KEY,
  ) as Array<[ThemeColorKey, string]>) {
    const value = paletteValue[key];
    if (value === "system") continue;
    root.style.setProperty(variable, value);
  }
}

export function applyComposerThemeToRoot(
  root: HTMLElement,
  rawSelection: unknown,
  rawCustomThemes?: unknown,
  rawBuiltinOverrides?: unknown,
): void {
  applyPluginThemeStateToRoot(
    root,
    resolvePluginThemeState(rawSelection, rawCustomThemes, rawBuiltinOverrides),
  );
}

export function applyPluginThemeStateToRoot(
  root: HTMLElement,
  state: PluginThemeState,
): void {
  applyComposerThemePaletteToRoot(root, state.selection, state.palette);
}

export function applyCurrentThemeToRoot(
  root: HTMLElement,
  state = readCurrentPluginThemeState(),
): void {
  applyPluginThemeStateToRoot(root, state);
}

// Reader and library hosts can be detached while their panel is cached.
const panelRoots = new WeakMap<Document, Map<Element, HTMLElement>>();

export function attachPanelTheme(root: HTMLElement): void {
  const doc = root.ownerDocument!;
  const host = root.parentElement!;
  const roots = panelRoots.get(doc) ?? new Map<Element, HTMLElement>();
  panelRoots.set(doc, roots);
  roots.set(host, root);
  getPanelDisposeSignal(root)?.addEventListener(
    "abort",
    () => {
      if (roots.get(host) === root) roots.delete(host);
    },
    { once: true },
  );
  applyCurrentThemeToRoot(root);
}

export function collectOpenPluginThemeDocuments(): Set<Document> {
  const allDocs = new Set<Document>();
  const visitDoc = (doc: Document | null | undefined) => {
    if (!doc || allDocs.has(doc)) return;
    allDocs.add(doc);
    const view = doc.defaultView;
    if (!view) return;
    try {
      for (let i = 0; i < view.frames.length; i += 1) {
        try {
          visitDoc(view.frames[i]?.document || null);
        } catch {
          /* ignore inaccessible frames */
        }
      }
    } catch {
      /* ignore */
    }
  };

  try {
    const wins: Window[] = Zotero.getMainWindows?.() || [];
    for (const win of wins) visitDoc(win?.document);
  } catch {
    /* ignore */
  }
  try {
    const mainWin: Window | null = Zotero.getMainWindow?.() || null;
    visitDoc(mainWin?.document);
  } catch {
    /* ignore */
  }
  try {
    const wm = Cc["@mozilla.org/appshell/window-mediator;1"]?.getService(
      Ci.nsIWindowMediator,
    );
    if (wm) {
      const enumerator = wm.getEnumerator("navigator:browser");
      while (enumerator.hasMoreElements()) {
        const win = enumerator.getNext() as Window;
        visitDoc(win?.document);
      }
    }
  } catch {
    /* ignore */
  }
  return allDocs;
}

export function applyPluginThemeStateToDocument(
  doc: Document,
  state: PluginThemeState,
): void {
  for (const root of panelRoots.get(doc)?.values() ?? []) {
    if (!root.isConnected) applyPluginThemeStateToRoot(root, state);
  }
  doc
    .querySelectorAll(
      "#llm-main, .llm-selection-translate-wrap, .llm-update-notice-body",
    )
    .forEach((root: Element) => {
      applyPluginThemeStateToRoot(root as HTMLElement, state);
    });
}

export function applyPluginThemeStateToAllSurfaces(
  state: PluginThemeState,
): void {
  try {
    for (const doc of collectOpenPluginThemeDocuments()) {
      applyPluginThemeStateToDocument(doc, state);
    }
  } catch {
    /* ignore */
  }
}

export function applyPluginThemePaletteToAllSurfaces(
  selection: ComposerThemeSelection,
  paletteValue: ComposerThemePalette,
): void {
  applyPluginThemeStateToAllSurfaces({
    selection,
    customThemes: [],
    builtinOverrides: {},
    palette: paletteValue,
    surface: shouldApplyComposerThemeSurface(selection, paletteValue),
  });
}

export function applyCurrentThemeToAllSurfaces(): void {
  applyPluginThemeStateToAllSurfaces(readCurrentPluginThemeState());
}
