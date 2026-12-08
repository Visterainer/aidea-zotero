import { config } from "../../package.json";
import { createElement } from "../utils/domHelpers";
import { CHRISTMAS_NOTICE_COPY } from "./christmasNoticeCopy";
import { getPanelLang } from "./contextPanel/i18n";
import { getUiLanguageOption } from "./contextPanel/languages";
import { findPanelSkin } from "./contextPanel/skins/registry";
import {
  applyCurrentThemeToAllSurfaces,
  PLUGIN_THEME_PREF_KEYS,
} from "./contextPanel/theme";

export const NOTICE_ID = "v4.3.0-velvet-ribbon-v1";
const noticePref = `${config.prefsPrefix}.updateNoticeSeen`;
const themePref = `${config.prefsPrefix}.${PLUGIN_THEME_PREF_KEYS.selection}`;
const ribbonId = "skin:christmas-ribbon";
let active: HTMLDialogElement | null = null;

export function closeUpdateNotice(win: Window): void {
  if (!active || active.ownerDocument !== win.document) return;
  const dialog = active;
  active = null;
  dialog.close();
  dialog.remove();
}

export function maybeShowUpdateNotice(win: Window): void {
  if (active?.isConnected || Zotero.Prefs.get(noticePref, true) === NOTICE_ID)
    return;

  const doc = win.document;
  const language = getUiLanguageOption(getPanelLang());
  const copy = CHRISTMAS_NOTICE_COPY[language.uiCode];
  const dialog = createElement(doc, "dialog", "", {
    id: "aidea-update-notice",
    lang: language.uiCode,
    dir: language.dir,
  });
  const stylesheet = createElement(doc, "link", "", {
    rel: "stylesheet",
    href: "chrome://aidea/content/updateNotice.css",
  });
  const header = createElement(doc, "header", "notice-bar");
  const appName = createElement(doc, "span", "notice-app", {
    textContent: "AIdea",
  });
  const close = createElement(doc, "button", "", {
    type: "button",
    id: "aidea-update-close",
    textContent: "×",
  });
  close.setAttribute("aria-label", copy.close);
  header.append(appName, close);

  const content = createElement(doc, "div", "notice-content");
  const title = createElement(doc, "h2", "", {
    id: "aidea-update-title",
    dir: "ltr",
    textContent: "AIdea v4.3.0",
  });
  const greeting = createElement(doc, "p", "", { id: "aidea-update-greeting" });
  const ornament = (textContent: string) => {
    const span = createElement(doc, "span", "ornament", { textContent });
    span.setAttribute("aria-hidden", "true");
    return span;
  };
  greeting.append(
    ornament("🎄 ✨"),
    createElement(doc, "strong", "", {
      id: "aidea-update-wish",
      textContent: copy.greeting,
    }),
    ornament("🎁 ❄️"),
  );
  content.append(title, greeting);

  const skin = findPanelSkin(ribbonId);
  let toggle: HTMLInputElement | undefined;
  if (skin) {
    const option = createElement(doc, "label", "notice-skin");
    const gift = createElement(doc, "img", "", {
      src: "chrome://aidea/content/themes/christmas/progress-gift.svg",
      alt: "",
    });
    const text = createElement(doc, "span", "notice-skin-text");
    const name = createElement(doc, "strong", "", {
      id: "aidea-update-skin-label",
      textContent: copy.label,
    });
    const hint = createElement(doc, "span", "", {
      id: "aidea-update-skin-hint",
      textContent: copy.hint,
    });
    toggle = createElement(doc, "input", "", {
      type: "checkbox",
      id: "aidea-update-skin",
      checked: true,
    });
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-labelledby", name.id);
    toggle.setAttribute("aria-describedby", hint.id);
    option.htmlFor = toggle.id;
    text.append(name, hint);
    option.append(gift, text, toggle);
    content.append(option);
  }

  const restart = createElement(doc, "p", "", {
    id: "aidea-update-restart",
    textContent: copy.restart,
  });
  content.append(restart);

  const footer = createElement(doc, "footer", "notice-actions");
  const confirm = createElement(doc, "button", "", {
    id: "aidea-update-confirm",
    type: "button",
    textContent: copy.confirm,
    autofocus: true,
  });
  footer.append(confirm);
  dialog.setAttribute("aria-labelledby", title.id);
  dialog.setAttribute("aria-describedby", `aidea-update-wish ${restart.id}`);
  dialog.append(stylesheet, header, content, footer);

  const dismiss = () => {
    if (active !== dialog) return;
    Zotero.Prefs.set(noticePref, NOTICE_ID, true);
    closeUpdateNotice(win);
  };
  confirm.addEventListener("click", () => {
    if (active !== dialog) return;
    if (skin && toggle) {
      const enabled = Zotero.Prefs.get(themePref, true) === skin.id;
      if (toggle.checked !== enabled) {
        Zotero.Prefs.set(themePref, toggle.checked ? skin.id : "default", true);
        applyCurrentThemeToAllSurfaces();
      }
    }
    dismiss();
  });
  close.addEventListener("click", dismiss);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    dismiss();
  });
  doc.documentElement!.append(dialog);
  try {
    dialog.showModal();
    active = dialog;
  } catch (error) {
    dialog.remove();
    throw error;
  }
}
