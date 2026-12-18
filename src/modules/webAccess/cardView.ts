import type { LinkCardBrand, LinkCardMetadata, WebSourceRef } from "./types";
import {
  buildFallbackLinkCard,
  isReusableCard,
  resolveLinkCardsBatch,
  webSourceToLinkCard,
} from "./cardResolver";
import { extractUrlsFromText, normalizeHttpUrl, webUrlKey } from "./urlSafety";

const XHTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_VISIBLE_CARDS = 2;
const MAX_CARDS_PER_BUBBLE = 8;

export type LinkCardViewLabels = {
  sourcesTitle: (count: number) => string;
  expandAll: (count: number) => string;
  collapse: string;
  preview: string;
  copyLink: string;
  copied: string;
  openInBrowser: string;
  switchToLink: string;
  switchToCard: string;
  loginRequiredHint: string;
};

export type LinkCardInteractionHandlers = {
  onOpenUrl: (url: string) => void;
  onCopyUrl: (url: string) => Promise<boolean> | boolean;
  onPreviewCard?: (card: LinkCardMetadata, anchor: HTMLElement) => void;
};

function createHtmlEl<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const el =
    typeof doc.createElementNS === "function"
      ? (doc.createElementNS(XHTML_NS, tag) as HTMLElementTagNameMap[K])
      : doc.createElement(tag);
  if (className) el.className = className;
  return el;
}

function createBrandIconSvg(doc: Document, brand: LinkCardBrand): Element {
  const svg = doc.createElementNS(SVG_NS, "svg") as Element;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const addPath = (d: string) => {
    const p = doc.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  };
  const addCircle = (cx: string, cy: string, r: string) => {
    const c = doc.createElementNS(SVG_NS, "circle");
    c.setAttribute("cx", cx);
    c.setAttribute("cy", cy);
    c.setAttribute("r", r);
    svg.appendChild(c);
  };

  switch (brand) {
    case "arxiv":
    case "doi":
    case "pubmed":
    case "zotero":
      // Academic document / paper icon
      addPath("M6 3h9l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z");
      addPath("M14 3v5h5M8.5 13h7M8.5 17h5");
      break;
    case "github":
      // Code / repository branches icon
      addCircle("6", "6", "2.5");
      addCircle("18", "6", "2.5");
      addCircle("6", "18", "2.5");
      addPath("M6 8.5v7M18 8.5c0 4-3 5.5-12 5.5");
      break;
    case "wikipedia":
      // Book / encyclopedia icon
      addPath("M3 5.5A2.5 2.5 0 0 1 5.5 3H11v17H5.5A2.5 2.5 0 0 0 3 22V5.5Z");
      addPath(
        "M21 5.5A2.5 2.5 0 0 0 18.5 3H13v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5Z",
      );
      break;
    case "feishu":
      // Crisp feathered doc badge for Feishu / Lark
      addPath("M5 5.5 13.5 3l5.5 5.5-7 12.5L5 14.5V5.5Z");
      addPath("M10 10.5 19 8.5");
      break;
    case "pdf":
      addPath("M6 3h9l5 5v13H6V3Z");
      addPath("M14 3v5h5M9 14h6");
      break;
    default:
      // Globe web icon
      addCircle("12", "12", "9");
      addPath("M3.6 9h16.8M3.6 15h16.8");
      addPath("M12 3a13.5 13.5 0 0 0 0 18M12 3a13.5 13.5 0 0 1 0 18");
      break;
  }
  return svg;
}

function createActionSvg(
  doc: Document,
  kind: "preview" | "copy" | "check" | "link" | "card",
): Element {
  const svg = doc.createElementNS(SVG_NS, "svg") as Element;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const addPath = (d: string) => {
    const p = doc.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  };
  if (kind === "preview") {
    addPath("M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6-10-6-10-6Z");
    const c = doc.createElementNS(SVG_NS, "circle");
    c.setAttribute("cx", "12");
    c.setAttribute("cy", "12");
    c.setAttribute("r", "2.6");
    svg.appendChild(c);
  } else if (kind === "copy") {
    addPath("M9 9h10v11H9z");
    addPath("M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1");
  } else if (kind === "check") {
    addPath("M5 13l4 4L19 7");
  } else if (kind === "link") {
    addPath("M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L10.5 5.4");
    addPath("M14 11a5 5 0 0 0-7.07 0l-2.12 2.12a5 5 0 1 0 7.07 7.07l1.6-1.6");
  } else {
    addPath("M4 6h16v12H4z");
    addPath("M8 10h8M8 14h5");
  }
  return svg;
}

export function renderLinkCardElement(
  doc: Document,
  card: LinkCardMetadata,
  labels: LinkCardViewLabels,
  handlers: LinkCardInteractionHandlers,
  options?: { onTogglePlainLink?: () => void },
): HTMLDivElement {
  const root = createHtmlEl(doc, "div", "llm-link-card");
  root.dataset.brand = card.brand;
  root.dataset.cardUrl = card.url;
  if (card.degraded) root.dataset.degraded = "true";
  root.setAttribute("role", "button");
  root.tabIndex = 0;
  root.title = `${card.title}\n${card.url}`;

  const iconWrap = createHtmlEl(doc, "div", "llm-link-card-icon");
  iconWrap.appendChild(createBrandIconSvg(doc, card.brand));

  const bodyWrap = createHtmlEl(doc, "div", "llm-link-card-body");
  const titleEl = createHtmlEl(doc, "div", "llm-link-card-title");
  titleEl.textContent = card.title || card.domain || card.url;
  bodyWrap.appendChild(titleEl);

  const subtext =
    card.description ||
    [card.authors, card.venue, card.year].filter(Boolean).join(" · ") ||
    (card.degraded && card.brand === "feishu" ? labels.loginRequiredHint : "");
  if (subtext) {
    const descEl = createHtmlEl(doc, "div", "llm-link-card-desc");
    descEl.textContent = subtext;
    bodyWrap.appendChild(descEl);
  }

  const metaRow = createHtmlEl(doc, "div", "llm-link-card-meta");
  if (card.badge) {
    const badgeEl = createHtmlEl(doc, "span", "llm-link-card-badge");
    badgeEl.textContent = card.badge;
    metaRow.appendChild(badgeEl);
  }
  if (card.domain) {
    const domainEl = createHtmlEl(doc, "span", "llm-link-card-domain");
    domainEl.textContent = card.domain;
    metaRow.appendChild(domainEl);
  }
  bodyWrap.appendChild(metaRow);

  const actionsWrap = createHtmlEl(doc, "div", "llm-link-card-actions");

  const hasPreview = Boolean(
    handlers.onPreviewCard && (card.excerpt || card.description),
  );
  if (hasPreview) {
    const previewBtn = createHtmlEl(doc, "button", "llm-link-card-action-btn");
    previewBtn.type = "button";
    previewBtn.title = labels.preview;
    previewBtn.setAttribute("aria-label", labels.preview);
    previewBtn.appendChild(createActionSvg(doc, "preview"));
    previewBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      handlers.onPreviewCard?.(card, previewBtn);
    });
    actionsWrap.appendChild(previewBtn);
  }

  const copyBtn = createHtmlEl(doc, "button", "llm-link-card-action-btn");
  copyBtn.type = "button";
  copyBtn.title = labels.copyLink;
  copyBtn.setAttribute("aria-label", labels.copyLink);
  copyBtn.appendChild(createActionSvg(doc, "copy"));
  copyBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const ok = await handlers.onCopyUrl(card.url);
    if (!ok) return;
    copyBtn.textContent = "";
    copyBtn.appendChild(createActionSvg(doc, "check"));
    copyBtn.title = labels.copied;
    copyBtn.classList.add("copied");
    doc.defaultView?.setTimeout(() => {
      copyBtn.textContent = "";
      copyBtn.appendChild(createActionSvg(doc, "copy"));
      copyBtn.title = labels.copyLink;
      copyBtn.classList.remove("copied");
    }, 1400);
  });
  actionsWrap.appendChild(copyBtn);

  if (options?.onTogglePlainLink) {
    const toggleBtn = createHtmlEl(doc, "button", "llm-link-card-action-btn");
    toggleBtn.type = "button";
    toggleBtn.title = labels.switchToLink;
    toggleBtn.setAttribute("aria-label", labels.switchToLink);
    toggleBtn.appendChild(createActionSvg(doc, "link"));
    toggleBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      options.onTogglePlainLink?.();
    });
    actionsWrap.appendChild(toggleBtn);
  }

  root.append(iconWrap, bodyWrap, actionsWrap);

  const open = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    handlers.onOpenUrl(card.url);
  };
  root.addEventListener("click", open);
  root.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.target === root && (e.key === "Enter" || e.key === " ")) {
      open(e);
    }
  });

  return root;
}

/**
 * Safely render user message text with clickable public HTTP(S) links
 * using pure DOM nodes (no innerHTML).
 */
export function renderUserTextWithLinks(
  doc: Document,
  target: HTMLElement,
  text: string,
  onOpenUrl: (url: string) => void,
): string[] {
  target.textContent = "";
  const urls = extractUrlsFromText(text, MAX_CARDS_PER_BUBBLE);
  if (!urls.length) {
    target.textContent = text;
    return [];
  }

  const urlRegex =
    /https?:\/\/[^\s<>"{}|\\^`[\]，。！？；：、（）【】《》「」『』]+/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      target.appendChild(
        doc.createTextNode(text.slice(lastIndex, match.index)),
      );
    }
    const raw = match[0];
    const normalized = normalizeHttpUrl(raw);
    if (normalized) {
      // Split out any trailing punctuation trimmed by normalizeHttpUrl
      const cleanLen = Math.min(raw.length, normalized.length);
      let visibleUrl = raw;
      let trailing = "";
      if (raw.length > cleanLen) {
        const trimmedPrefix = raw.slice(0, cleanLen);
        if (normalizeHttpUrl(trimmedPrefix) === normalized) {
          visibleUrl = trimmedPrefix;
          trailing = raw.slice(cleanLen);
        }
      }
      const anchor = createHtmlEl(doc, "a", "llm-user-inline-link");
      anchor.href = normalized;
      anchor.textContent = visibleUrl;
      anchor.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onOpenUrl(normalized);
      });
      target.appendChild(anchor);
      if (trailing) {
        target.appendChild(doc.createTextNode(trailing));
      }
    } else {
      target.appendChild(doc.createTextNode(raw));
    }
    lastIndex = match.index + raw.length;
  }
  if (lastIndex < text.length) {
    target.appendChild(doc.createTextNode(text.slice(lastIndex)));
  }
  return urls;
}

function mountCollapsibleCardsSection(params: {
  doc: Document;
  container: HTMLElement;
  cards: LinkCardMetadata[];
  labels: LinkCardViewLabels;
  handlers: LinkCardInteractionHandlers;
  showHeader: boolean;
  extraClassName?: string;
}): HTMLDivElement {
  const {
    doc,
    container,
    cards,
    labels,
    handlers,
    showHeader,
    extraClassName,
  } = params;
  const section = createHtmlEl(
    doc,
    "div",
    `llm-web-sources-section${extraClassName ? ` ${extraClassName}` : ""}`,
  );
  if (showHeader) {
    const header = createHtmlEl(doc, "div", "llm-web-sources-header");
    header.textContent = labels.sourcesTitle(cards.length);
    section.appendChild(header);
  }

  const list = createHtmlEl(doc, "div", "llm-link-cards-list");
  for (const card of cards.slice(0, DEFAULT_VISIBLE_CARDS)) {
    list.appendChild(renderLinkCardElement(doc, card, labels, handlers));
  }
  if (cards.length > DEFAULT_VISIBLE_CARDS) {
    let extraCards: HTMLDivElement[] | undefined;
    const moreBtn = createHtmlEl(doc, "button", "llm-link-cards-more-btn");
    moreBtn.type = "button";
    moreBtn.textContent = labels.expandAll(cards.length);
    moreBtn.setAttribute("aria-expanded", "false");
    moreBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const expand = moreBtn.getAttribute("aria-expanded") === "false";
      if (expand) {
        extraCards ??= cards
          .slice(DEFAULT_VISIBLE_CARDS)
          .map((card) => renderLinkCardElement(doc, card, labels, handlers));
        moreBtn.before(...extraCards);
      } else {
        extraCards?.forEach((card) => card.remove());
      }
      moreBtn.setAttribute("aria-expanded", String(expand));
      moreBtn.textContent = expand
        ? labels.collapse
        : labels.expandAll(cards.length);
    });
    list.appendChild(moreBtn);
  }
  section.appendChild(list);
  container.appendChild(section);
  return section;
}

function upgradeStandaloneParagraphLinks(params: {
  doc: Document;
  bubble: HTMLElement;
  cardsByKey: Map<string, LinkCardMetadata>;
  labels: LinkCardViewLabels;
  handlers: LinkCardInteractionHandlers;
}): Set<string> {
  const { doc, bubble, cardsByKey, labels, handlers } = params;
  const upgradedKeys = new Set<string>();
  const paragraphs = Array.from(bubble.querySelectorAll("p")) as Element[];

  for (const p of paragraphs) {
    if (p.closest(".llm-web-sources-section, .llm-link-card")) continue;
    const links = Array.from(p.querySelectorAll("a[href]")) as Element[];
    if (links.length !== 1) continue;
    const link = links[0] as HTMLAnchorElement;
    if (link.classList.contains("llm-citation-marker")) continue;
    const href = link.getAttribute("href") || "";
    if (!/^https?:\/\//i.test(href)) continue;
    // Only upgrade when the entire paragraph is essentially just this single link
    const fullText = (p.textContent || "").trim();
    const linkText = (link.textContent || "").trim();
    if (!linkText || fullText !== linkText) continue;

    const normalized = normalizeHttpUrl(href);
    if (!normalized) continue;
    const key = webUrlKey(normalized);
    const card =
      cardsByKey.get(key) ||
      buildFallbackLinkCard(normalized, {
        fallbackTitle: linkText,
        degraded: false,
      });

    const host = createHtmlEl(doc, "div", "llm-standalone-link-card-host");
    const plainWrap = createHtmlEl(doc, "span", "llm-standalone-plain-link");
    plainWrap.style.display = "none";
    const clonedLink = link.cloneNode(true) as HTMLAnchorElement;
    const toCardBtn = createHtmlEl(doc, "button", "llm-link-inline-switch-btn");
    toCardBtn.type = "button";
    toCardBtn.title = labels.switchToCard;
    toCardBtn.setAttribute("aria-label", labels.switchToCard);
    toCardBtn.appendChild(createActionSvg(doc, "card"));

    const cardEl = renderLinkCardElement(doc, card, labels, handlers, {
      onTogglePlainLink: () => {
        cardEl.style.display = "none";
        plainWrap.style.display = "inline-flex";
      },
    });
    toCardBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const current = host.querySelector<HTMLElement>(".llm-link-card");
      if (current) current.style.display = "";
      plainWrap.style.display = "none";
    });
    plainWrap.append(clonedLink, toCardBtn);
    host.append(cardEl, plainWrap);
    p.replaceWith(host);
    upgradedKeys.add(key);
  }

  return upgradedKeys;
}

/**
 * Post-render enhancer for both user and assistant bubbles.
 * Runs ONLY for finalized (non-streaming) messages to guarantee zero jitter.
 */
export function enhanceBubbleLinkCards(params: {
  doc: Document;
  bubble: HTMLElement;
  isUser: boolean;
  urls: Array<{ url: string; fallbackTitle?: string }>;
  webSources?: WebSourceRef[];
  cachedCards?: LinkCardMetadata[];
  labels: LinkCardViewLabels;
  handlers: LinkCardInteractionHandlers;
  signal?: AbortSignal;
  onCardsPersisted?: (cards: LinkCardMetadata[]) => void;
}): void {
  const {
    doc,
    bubble,
    isUser,
    urls,
    webSources,
    cachedCards,
    labels,
    handlers,
    signal,
    onCardsPersisted,
  } = params;

  const entryList: Array<{ url: string; fallbackTitle?: string }> = [];
  const seen = new Set<string>();
  const addEntry = (url: string, fallbackTitle?: string) => {
    const normalized = normalizeHttpUrl(url);
    if (!normalized) return;
    const key = webUrlKey(normalized);
    if (seen.has(key)) return;
    seen.add(key);
    entryList.push({ url: normalized, fallbackTitle });
  };

  for (const src of webSources || []) {
    addEntry(src.url, src.title);
  }
  for (const u of urls) {
    addEntry(u.url, u.fallbackTitle);
    if (entryList.length >= MAX_CARDS_PER_BUBBLE) break;
  }

  if (!entryList.length) return;

  const buildInitialMap = (cards: LinkCardMetadata[]) => {
    const map = new Map<string, LinkCardMetadata>();
    for (const c of cards) {
      map.set(webUrlKey(c.url), c);
    }
    return map;
  };

  const persistedMap = buildInitialMap(cachedCards || []);
  const sourceMap = new Map<string, LinkCardMetadata>();
  for (const src of webSources || []) {
    const card = webSourceToLinkCard(src);
    sourceMap.set(webUrlKey(card.url), card);
  }

  const initialCards: LinkCardMetadata[] = [];
  const missingEntries: Array<{ url: string; fallbackTitle?: string }> = [];
  for (const entry of entryList) {
    const key = webUrlKey(entry.url);
    const saved = persistedMap.get(key);
    const known =
      saved && !saved.degraded
        ? saved
        : sourceMap.get(key) || (isReusableCard(saved) ? saved : undefined);
    if (known) {
      initialCards.push(known);
    } else {
      initialCards.push(
        buildFallbackLinkCard(entry.url, {
          fallbackTitle: entry.fallbackTitle,
          degraded: true,
        }),
      );
      missingEntries.push(entry);
    }
  }

  const renderCardsIntoBubble = (cards: LinkCardMetadata[]) => {
    // Remove previous tray if re-rendering after async metadata arrives
    for (const old of Array.from(
      bubble.querySelectorAll(":scope > .llm-web-sources-section"),
    ) as Element[]) {
      old.remove();
    }
    const cardsByKey = buildInitialMap(cards);

    let upgradedStandalone = new Set<string>();
    if (!isUser) {
      // Update any existing standalone cards or upgrade fresh standalone link paragraphs
      const existingHosts = Array.from(
        bubble.querySelectorAll(".llm-standalone-link-card-host"),
      ) as Element[];
      if (existingHosts.length) {
        for (const host of existingHosts) {
          const cardNode = host.querySelector(
            ".llm-link-card",
          ) as HTMLElement | null;
          const cardUrl = cardNode?.dataset.cardUrl || "";
          const key = webUrlKey(cardUrl);
          if (!key) continue;
          upgradedStandalone.add(key);
          const updated = cardsByKey.get(key);
          if (updated && cardNode) {
            const plainWrap = host.querySelector<HTMLElement>(
              ".llm-standalone-plain-link",
            );
            const replacement = renderLinkCardElement(
              doc,
              updated,
              labels,
              handlers,
              plainWrap
                ? {
                    onTogglePlainLink: () => {
                      replacement.style.display = "none";
                      plainWrap.style.display = "inline-flex";
                    },
                  }
                : undefined,
            );
            replacement.style.display = cardNode.style.display;
            cardNode.replaceWith(replacement);
          }
        }
      } else {
        upgradedStandalone = upgradeStandaloneParagraphLinks({
          doc,
          bubble,
          cardsByKey,
          labels,
          handlers,
        });
      }
    }

    const webSourceKeys = new Set(
      (webSources || []).map((s) => webUrlKey(s.url)),
    );
    const trayCards = isUser
      ? cards
      : cards.filter((card) => {
          const key = webUrlKey(card.url);
          // Keep grounded webSources in the footer tray even if also shown standalone;
          // avoid duplicating pure standalone links that aren't webSources.
          return webSourceKeys.has(key) || !upgradedStandalone.has(key);
        });

    if (!trayCards.length) return;
    mountCollapsibleCardsSection({
      doc,
      container: bubble,
      cards: trayCards,
      labels,
      handlers,
      showHeader: !isUser,
      extraClassName: isUser ? "llm-web-sources-section--user" : undefined,
    });
  };

  // Immediate render from persisted/source/fallback data (zero layout block)
  renderCardsIntoBubble(initialCards);

  if (!missingEntries.length) return;

  // Async bounded metadata enrichment, cancelled automatically if panel/view changes
  void resolveLinkCardsBatch(missingEntries, {
    concurrency: 3,
    cachedCards,
    webSources,
    signal,
  })
    .then((resolved) => {
      if (signal?.aborted || !bubble.isConnected || !resolved.length) return;
      const mergedMap = buildInitialMap(initialCards);
      for (const card of resolved) {
        mergedMap.set(webUrlKey(card.url), card);
      }
      const mergedCards = entryList
        .map((e) => mergedMap.get(webUrlKey(e.url)))
        .filter((c): c is LinkCardMetadata => Boolean(c));
      renderCardsIntoBubble(mergedCards);
      const valid = mergedCards.filter((card) => !card.degraded);
      if (valid.length) onCardsPersisted?.(valid);
    })
    .catch(() => {
      /* keep graceful initial cards */
    });
}
