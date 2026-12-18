import { config, version } from "../../package.json";
import { createElement } from "../utils/domHelpers";
import { getPanelLang } from "./contextPanel/i18n";
import { getUiLanguageOption } from "./contextPanel/languages";
import { UPDATE_NOTICE_COPY } from "./updateNoticeCopy";

export const NOTICE_ID = "v4.3.1-translation-privacy-v1";
const noticePref = `${config.prefsPrefix}.updateNoticeSeen`;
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
  const copy = UPDATE_NOTICE_COPY[language.uiCode];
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
  const close = createElement(doc, "button", "", {
    type: "button",
    id: "aidea-update-close",
    textContent: "×",
  });
  close.setAttribute("aria-label", copy.close);
  if (Zotero.isMac) header.classList.add("notice-mac");
  const caption = createElement(doc, "span", "notice-caption");
  caption.setAttribute("aria-hidden", "true");
  const title = createElement(doc, "h2", "", { id: "aidea-update-title" });
  for (const heading of [title, caption]) {
    // Keep the product name and version together in right-to-left languages.
    heading.append(
      createElement(doc, "bdi", "", {
        dir: "ltr",
        textContent: `AIdea v${version}`,
      }),
      ` · ${copy.subject}`,
    );
  }
  header.append(close, caption);

  const content = createElement(doc, "div", "notice-content");
  const eyebrow = createElement(doc, "div", "notice-eyebrow", {
    textContent: copy.eyebrow,
  });
  const lead = createElement(doc, "p", "", {
    id: "aidea-update-lead",
    textContent: copy.lead,
  });
  const changes = createElement(doc, "section", "notice-changes");
  changes.append(createElement(doc, "h3", "", { textContent: copy.alsoLabel }));
  const separator = /^(zh|ja|ko)/.test(language.uiCode)
    ? "："
    : language.uiCode === "fr-FR"
      ? " : "
      : ": ";
  for (const item of copy.items) {
    const row = createElement(doc, "p");
    row.append(
      createElement(doc, "strong", "", { textContent: item.label + separator }),
    );
    // Keep English action names readable even in right-to-left paragraphs.
    const parts = item.text.split(/(Retry (?:local )?save)/);
    parts.forEach((text, index) => {
      row.append(
        index % 2
          ? createElement(doc, "bdi", "", { dir: "ltr", textContent: text })
          : text,
      );
    });
    changes.append(row);
  }
  const restart = createElement(doc, "p", "", {
    id: "aidea-update-restart",
    textContent: copy.restart,
  });
  content.append(eyebrow, title, lead, changes, restart);

  const footer = createElement(doc, "footer", "notice-actions");
  const confirm = createElement(doc, "button", "", {
    id: "aidea-update-confirm",
    type: "button",
    textContent: copy.confirm,
    autofocus: true,
  });
  footer.append(confirm);
  dialog.setAttribute("aria-labelledby", title.id);
  dialog.setAttribute("aria-describedby", `${lead.id} ${restart.id}`);
  dialog.append(stylesheet, header, content, footer);

  const dismiss = () => {
    if (active !== dialog) return;
    try {
      Zotero.Prefs.set(noticePref, NOTICE_ID, true);
    } finally {
      closeUpdateNotice(win);
    }
  };
  confirm.addEventListener("click", dismiss);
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
