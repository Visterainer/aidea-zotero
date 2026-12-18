/* ---------------------------------------------------------------------------
 * pdfTranslator/translateQueueView.ts  –  Queue and output options in the tab
 *
 * Renders the translation queue (one row per document, with its own actions)
 * and the three options that decide where results go and what a batch skips.
 * The elements are created here rather than in buildUI so the existing tab
 * markup and its IDs stay untouched.
 * -------------------------------------------------------------------------*/

import { createElement } from "../../utils/domHelpers";
import { getPanelLang } from "../contextPanel/i18n";
import { batchCopy } from "./translationBatchStrings";
import { mountTranslateBatchView } from "./translateBatchView";
export { takeTabOverwrite } from "./translateBatchView";
import { getTranslateMenuCopy } from "./menuI18n";
import { getQueueCopy, type QueueCopy } from "./queueI18n";
import {
  getBoolPref,
  isSaveToOutputDirEnabled,
  setBoolPref,
  TRANSLATE_PREFS,
} from "./translatePrefs";
import { pickAttachmentToOpen } from "./translationAttachment";
import type {
  QueueItem,
  QueueState,
  TranslationQueue,
} from "./translationQueue";
import { QUEUE_ERROR_PDF_MISSING } from "./translationQueue";
import { getTranslationQueue } from "./translationQueueService";

declare const Zotero: any;

const QUEUE_ID = "llm-tr-queue";
const OPTIONS_ID = "llm-tr-output-options";

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = createElement(doc, tag, className);
  if (text !== undefined) node.textContent = text;
  return node;
}

function copy(): QueueCopy {
  return getQueueCopy(getPanelLang());
}

/** What one row says under the title. */
export interface QueueRowText {
  /** Wording for a queue error code such as a missing PDF. */
  pdfMissing?: string;
  /** "Finished with N errors". */
  withErrors?: (count: number) => string;
}

/** The first line of a row's failure, with error codes put into words. */
export function queueItemError(item: QueueItem, text: QueueRowText): string {
  if (!item.error) return "";
  if (item.error === QUEUE_ERROR_PDF_MISSING) {
    return text.pdfMissing || "PDF file not found";
  }
  return item.error.split("\n")[0];
}

/** What one row says under the title. */
export function describeQueueItem(
  item: QueueItem,
  strings: QueueCopy,
  text: QueueRowText = {},
): string {
  const label = strings.status[item.status] || item.status;
  const delivery = item.deliveryProgress;
  const cells =
    delivery && delivery.total > 0
      ? `${batchCopy().outputs}: ${delivery.done}/${delivery.total}`
      : "";
  const suffix = cells ? ` · ${cells}` : "";
  if (item.status === "running" && item.filing && cells) return cells;
  if (item.status === "running") {
    const page =
      typeof item.pageCurrent === "number" && item.pageTotal
        ? ` · ${item.pageCurrent}/${item.pageTotal}`
        : "";
    return `${label} ${item.percent}%${page}${suffix}`;
  }
  if (item.status === "failed" && item.error) {
    return `${label}: ${queueItemError(item, text)}${suffix}`;
  }
  if (item.status === "done" && item.warningCount) {
    // The result exists, but parts of it may be untranslated.
    return `${label} · ${
      text.withErrors
        ? text.withErrors(item.warningCount)
        : `${item.warningCount} errors`
    }${suffix}`;
  }
  return label + suffix;
}

/**
 * Everything that decides which rows and buttons exist. While it is
 * unchanged only the running row's text and bar need touching, so progress
 * ticks do not rebuild the list under the user's pointer.
 */
export function queueStructureKey(state: QueueState, lang: string): string {
  return [
    lang,
    state.paused
      ? `paused:${state.pauseKind || ""}:${state.pauseDetail || ""}`
      : "",
    ...state.items.map(
      (item) =>
        `${item.id}:${item.status}:${item.filing ? 1 : 0}:${item.warningCount || 0}:${item.error || ""}:${
          item.resultItemIDs?.length || 0
        }`,
    ),
  ].join("|");
}

export type QueueRowAction = "cancel" | "retry" | "remove" | "open" | "first";

/** The actions a row offers, by status. */
export function queueRowActions(item: QueueItem): QueueRowAction[] {
  switch (item.status) {
    case "running":
      return item.filing ? [] : ["cancel"];
    case "queued":
    case "interrupted":
      return item.pendingDelivery ? ["first"] : ["first", "cancel"];
    case "done":
      return item.resultItemIDs?.length ? ["open", "remove"] : ["remove"];
    case "failed":
      return ["retry", "remove"];
    default:
      return ["remove"];
  }
}

/** "3/12 finished": documents that reached an end, out of those not skipped. */
export function queueProgressCounts(state: QueueState): {
  finished: number;
  total: number;
} {
  const counted = state.items.filter((item) => item.status !== "skipped");
  return {
    finished: counted.filter((item) =>
      ["done", "failed", "cancelled"].includes(item.status),
    ).length,
    total: counted.length,
  };
}

async function openResult(item: QueueItem): Promise<void> {
  const attachments = (item.resultItemIDs || [])
    .map((id) => Zotero.Items.get(id))
    .filter(Boolean);
  const target = pickAttachmentToOpen(attachments);
  if (!target?.id) return;
  try {
    await Zotero.Reader.open(target.id);
  } catch (err) {
    ztoolkit?.log?.("AIdea: failed to open translated PDF", err);
  }
}

function runAction(
  queue: TranslationQueue,
  action: QueueRowAction,
  item: QueueItem,
  doc: Document,
): void {
  const zh = getPanelLang().startsWith("zh");
  if (action === "retry" && item.needsInspection) {
    void queue.reinspect(
      item.id,
      (plan) =>
        !!doc.defaultView?.confirm(
          `${plan.pdfPath}\n${item.modelName} · ${plan.targetLang}\n${zh ? "重新检查后仅生成缺失的译文，保留现有文件。继续吗？" : "Generate missing outputs only and keep existing files?"}`,
        ),
    );
    return;
  }
  if (action === "remove" && item.pendingDelivery) {
    if (
      doc.defaultView?.confirm(
        `${zh ? "放弃补存记录？暂存文件保留在" : "Discard the delivery record? Files will remain in"}\n${item.pendingDelivery.dir}`,
      )
    )
      queue.remove(item.id, true);
    return;
  }
  if (action === "cancel") queue.cancel(item.id);
  else if (action === "retry") queue.retry(item.id);
  else if (action === "remove") queue.remove(item.id);
  else if (action === "first") queue.moveToFront(item.id);
  else void openResult(item);
}

function updateBar(bar: HTMLElement, item: QueueItem): void {
  const delivery = item.deliveryProgress;
  const progress =
    item.filing && delivery?.total
      ? Math.min(99, (100 * delivery.done) / delivery.total)
      : item.percent;
  bar.style.width = `${Math.max(0, Math.min(100, progress))}%`;
}

function renderQueue(root: HTMLElement, queue: TranslationQueue): void {
  const doc = root.ownerDocument!;
  const strings = copy();
  const state = queue.getState();
  root.hidden = !state.items.length;
  const { finished, total } = queueProgressCounts(state);
  const rowText: QueueRowText = {
    pdfMissing: getTranslateMenuCopy(getPanelLang()).noPdf,
    withErrors: (count) =>
      getPanelLang().startsWith("zh")
        ? `${count} 条警告或错误，请检查译文`
        : `${count} warning(s) or error(s). Check the translation.`,
  };
  const key = queueStructureKey(state, getPanelLang());
  if (root.dataset.structure === key) {
    // Same rows and buttons: only progress moved.
    for (const item of state.items) {
      if (item.status !== "running") continue;
      const row = root.querySelector(`[data-queue-id="${item.id}"]`);
      const status = row?.querySelector(".llm-tr-queue-item-status");
      const fill = row?.querySelector(
        ".llm-tr-queue-bar-fill",
      ) as HTMLElement | null;
      if (status)
        status.textContent = describeQueueItem(item, strings, rowText);
      if (fill) updateBar(fill, item);
    }
    return;
  }
  root.dataset.structure = key;
  const scrollTop =
    (root.querySelector(".llm-tr-queue-list") as HTMLElement | null)
      ?.scrollTop || 0;
  root.textContent = "";

  const header = el(doc, "div", "llm-tr-queue-header");
  header.append(
    el(doc, "span", "llm-tr-queue-title", strings.title),
    el(
      doc,
      "span",
      "llm-tr-queue-summary",
      total ? strings.summary(finished, total) : "",
    ),
  );
  const headerActions = el(doc, "span", "llm-tr-queue-actions");
  const hasPending = queue.hasPending();
  if (state.paused && hasPending) {
    const resume = el(
      doc,
      "button",
      "llm-tr-btn llm-tr-btn-primary llm-tr-btn-small",
      strings.btnResume,
    );
    resume.type = "button";
    resume.addEventListener("click", () => queue.resume());
    headerActions.appendChild(resume);
  } else if (hasPending) {
    const pause = el(
      doc,
      "button",
      "llm-tr-btn llm-tr-btn-warning llm-tr-btn-small",
      strings.btnPause,
    );
    pause.type = "button";
    pause.addEventListener("click", () => queue.pause());
    headerActions.appendChild(pause);
  }
  if (
    state.items.some(
      (item) => item.status === "failed" && !item.needsInspection,
    )
  ) {
    const retry = el(
      doc,
      "button",
      "llm-tr-btn llm-tr-btn-small",
      batchCopy().retryFailed,
    );
    retry.id = "llm-tr-retry-failed";
    retry.type = "button";
    retry.addEventListener("click", () => queue.retryFailed());
    headerActions.appendChild(retry);
  }
  if (
    state.items.some(
      (item) =>
        ["done", "failed", "cancelled", "skipped"].includes(item.status) &&
        !item.pendingDelivery &&
        !item.retainedDir,
    )
  ) {
    const clear = el(
      doc,
      "button",
      "llm-tr-btn llm-tr-btn-small",
      strings.btnClear,
    );
    clear.type = "button";
    clear.addEventListener("click", () => queue.clearFinished());
    headerActions.appendChild(clear);
  }
  header.appendChild(headerActions);
  root.appendChild(header);

  if (state.paused && hasPending && state.pauseKind) {
    const detail = (state.pauseDetail || "").split("\n")[0];
    const notice = el(
      doc,
      "div",
      "llm-tr-queue-notice",
      strings.pause[state.pauseKind],
    );
    if (detail) notice.title = detail;
    if (state.pauseKind !== "user" && state.pauseKind !== "restored") {
      notice.classList.add("llm-tr-queue-notice-error");
    }
    root.appendChild(notice);
  }

  if (!state.items.length) {
    root.appendChild(el(doc, "div", "llm-tr-queue-empty", strings.empty));
    return;
  }

  const labels: Record<QueueRowAction, string> = {
    cancel: strings.btnCancel,
    retry: strings.btnRetry,
    remove: strings.btnRemove,
    open: strings.btnOpen,
    first: strings.btnFirst,
  };
  const list = el(doc, "div", "llm-tr-queue-list");
  for (const item of state.items) {
    const row = el(doc, "div", "llm-tr-queue-row");
    row.dataset.status = item.status;
    row.dataset.queueId = item.id;
    const text = el(doc, "div", "llm-tr-queue-text");
    const title = el(doc, "div", "llm-tr-queue-item-title", item.title);
    title.title = `${item.title}\n${item.modelName}`;
    const status = el(
      doc,
      "div",
      "llm-tr-queue-item-status",
      describeQueueItem(item, strings, rowText),
    );
    if (item.error) {
      status.title =
        item.error === QUEUE_ERROR_PDF_MISSING
          ? queueItemError(item, rowText)
          : item.error;
    }
    if (item.retainedDir) {
      status.textContent += ` · 📁 ${item.retainedDir}`;
      status.title = item.retainedDir;
    }
    text.append(title, status);
    const reveal = (path: string, label: string) => {
      const button = el(doc, "button", "llm-tr-btn llm-tr-btn-small", label);
      button.type = "button";
      button.addEventListener("click", () => {
        try {
          Zotero.File.pathToFile(path).reveal();
        } catch (err) {
          Zotero.logError(err);
        }
      });
      text.appendChild(button);
    };
    if (item.retainedDir && !item.filing)
      reveal(
        item.retainedDir,
        getPanelLang().startsWith("zh") ? "显示暂存文件" : "Show staged files",
      );
    for (const path of item.savedFiles || []) {
      const saved = el(doc, "div", "llm-tr-queue-saved", path);
      saved.title = path;
      saved.dir = "auto";
      text.append(saved);
      if (/\.glossary\.csv$/i.test(path))
        reveal(
          path,
          getPanelLang().startsWith("zh") ? "显示术语表" : "Show glossary",
        );
    }
    if (item.status === "running") {
      const bar = el(doc, "div", "llm-tr-queue-bar");
      const fill = el(doc, "div", "llm-tr-queue-bar-fill");
      updateBar(fill, item);
      bar.appendChild(fill);
      text.appendChild(bar);
    }
    const actions = el(doc, "div", "llm-tr-queue-row-actions");
    for (const action of queueRowActions(item)) {
      const button = el(
        doc,
        "button",
        "llm-tr-btn llm-tr-btn-small",
        action === "retry" && item.needsInspection
          ? getPanelLang().startsWith("zh")
            ? "重新检查"
            : "Recheck"
          : action === "retry" && item.pendingDelivery
            ? getPanelLang().startsWith("zh")
              ? "补存"
              : "Retry save"
            : labels[action],
      );
      button.type = "button";
      button.addEventListener("click", () =>
        runAction(queue, action, item, doc),
      );
      actions.appendChild(button);
    }
    row.append(text, actions);
    list.appendChild(row);
  }
  root.appendChild(list);
  list.scrollTop = scrollTop;
}

function checkbox(
  doc: Document,
  id: string,
  label: string,
  prefKey: string | null,
  defaultValue: boolean,
): HTMLLabelElement {
  const wrapper = el(doc, "label", "llm-tr-checkbox-label");
  const input = el(doc, "input", "");
  input.type = "checkbox";
  input.id = id;
  input.checked = prefKey ? getBoolPref(prefKey, defaultValue) : defaultValue;
  if (prefKey)
    input.addEventListener("change", () => setBoolPref(prefKey, input.checked));
  wrapper.append(input, doc.createTextNode(` ${label}`));
  return wrapper;
}

function mountOutputOptions(body: Element): void {
  if (body.querySelector(`#${OPTIONS_ID}`)) return;
  const anchor = body
    .querySelector("#llm-tr-output-dir")
    ?.closest(".llm-tr-path-block");
  if (!anchor?.parentNode) return;
  const doc = body.ownerDocument!;
  const strings = copy();
  const block = el(doc, "div", "llm-tr-output-options");
  block.id = OPTIONS_ID;
  const row = el(doc, "div", "llm-tr-row llm-tr-format-row");
  const attach = checkbox(
    doc,
    "llm-tr-output-attach",
    strings.optAttach,
    TRANSLATE_PREFS.outputAttach,
    true,
  );
  attach.title = strings.storageNote;
  row.append(
    attach,
    checkbox(
      doc,
      "llm-tr-output-save-dir",
      strings.optSaveToDir,
      TRANSLATE_PREFS.outputSaveToDir,
      isSaveToOutputDirEnabled(),
    ),
    checkbox(doc, "llm-tr-overwrite", batchCopy().overwrite, null, false),
  );
  block.append(row, el(doc, "div", "llm-tr-output-note", strings.storageNote));
  anchor.parentNode.insertBefore(block, anchor.nextSibling);
}

/**
 * Add the queue list and the output options to a Translate tab. Safe to call
 * again for the same tab; the list keeps itself current from then on.
 */
export function mountTranslateQueueView(
  body: Element,
  beforeBatchStart?: () => void,
): void {
  mountOutputOptions(body);
  if (body.querySelector(`#${QUEUE_ID}`)) return;
  const executionBody = body.querySelector("#llm-tr-sec-exec-body");
  if (!executionBody) return;
  const root = el(body.ownerDocument!, "div", "llm-tr-queue");
  root.id = QUEUE_ID;
  executionBody.appendChild(root);

  const win = body.ownerDocument?.defaultView;
  if (!win) return;
  const lifecycle = new win.AbortController();
  const queue = getTranslationQueue();
  const unsubscribe = queue.subscribe(() => renderQueue(root, queue));
  lifecycle.signal.addEventListener("abort", unsubscribe, { once: true });
  // A cached host may be detached and remounted. Only disposal or replacing
  // this host's content is terminal, not isConnected === false. Observe the
  // host, never the document, and release both subscriptions even if idle.
  const observer = new win.MutationObserver((records: MutationRecord[]) => {
    if (!body.contains(root) || records.some((r) => r.type === "attributes")) {
      lifecycle.abort();
    }
  });
  observer.observe(body, {
    childList: true,
    attributes: true,
    attributeFilter: ["data-llm-disposed"],
  });
  lifecycle.signal.addEventListener("abort", () => observer.disconnect(), {
    once: true,
  });
  win.addEventListener("unload", () => lifecycle.abort(), {
    once: true,
    signal: lifecycle.signal,
  });
  mountTranslateBatchView(body, lifecycle.signal, beforeBatchStart);
  renderQueue(root, queue);
}
