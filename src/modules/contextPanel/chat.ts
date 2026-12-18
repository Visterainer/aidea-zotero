import { prepareChatAttachments } from "./attachmentContext";
import type { MentionSnapshot } from "./mentionSources";
import { fnv1aHex as mentionHash } from "../../utils/hash";
import {
  generateConversationTitleOnce,
  getConversationCitationsEnabled,
} from "../../utils/chatStore";
import { webUrlKey } from "../webAccess/urlSafety";
import { isGlobalChatKey } from "../../utils/chatTransfer";
import { fileEvidence } from "./fileEvidence";
import {
  clearConversationDraft,
  clearAllComposeDrafts,
  getComposeHistoryGeneration,
} from "./setupHandlers/controllers/composeDraftController";
import { checkpointMatches } from "./summaryCheckpoint";
import {
  estimateTokens,
  sliceToTokens,
  resolveInputBudget,
  fitHistory,
  historyTokens,
} from "../../utils/contextBudget";
import {
  CITATIONS_ON,
  CITATIONS_OFF,
  formatDocumentContext,
  resolveSystemPrompt,
} from "../../utils/llmPrompts";
import {
  buildReadingContext,
  buildMetadataReadingContext,
  retrievalQuestion,
  CITATION_GUIDANCE,
} from "./document/readingContext";
import {
  withoutCitations,
  exportCitationMarkdown,
  citedEvidence,
  navigateCitation,
  mapCitationText,
} from "./citations";
import type {
  EvidenceRef,
  SummaryCheckpoint,
  DocumentCoverage,
  DocumentContextResult,
} from "./document/evidence";
import { getModelContextWindow } from "../../utils/modelContextWindow";
import { renderAnswer } from "./citationDisplay";
import { renderMarkdownForNote } from "../../utils/markdown";
import { getZoteroItem } from "../../utils/zoteroItems";
import { COMPACTION_SYSTEM_PROMPT } from "../../utils/llmPrompts";
import {
  findAssistantBubbleByMessageId,
  patchStreamingBubble,
  finalizeStreamingBubble,
  createQueuedStreamingPatch,
  createStreamingAutoScroller,
} from "./streamingUpdate";
import {
  appendMessageNode,
  createSiblingBranch,
  loadConversationPath,
  loadConversationTree,
  withChatHistoryRequest,
  historyClearInProgressMessage,
  onConversationRemoved,
  onChatHistoryCleared,
  setActiveChild as setStoredActiveChild,
  updateMessageNode,
  StoredChatMessage,
  ContextRefsJson,
} from "../../utils/chatStore";
import {
  callLLMStream,
  callLLM,
  ChatFileAttachment,
  ChatMessage,
} from "../../utils/llmClient";
import {
  PERSISTED_HISTORY_LIMIT,
  MAX_SELECTED_IMAGES,
  MAX_SELECTED_PAPER_CONTEXTS,
  RECENT_TURNS_PROTECTED,
} from "./constants";
import type {
  Message,
  AdvancedModelParams,
  ChatAttachment,
  SelectedTextSource,
  PaperContextRef,
} from "./types";
import {
  chatHistory,
  loadedConversationKeys,
  loadingConversationTasks,
  beginPanelRequest,
  isPanelRequestCancelled,
  getPanelAbortController,
  attachPanelAbortController,
  finishPanelRequest,
  isPanelGenerating,
  nextRequestId,
  setResponseMenuTarget,
  setPromptMenuTarget,
  conversationContextPool,
  activeGlobalConversationByLibrary,
  activePaperConversationByItem,
  ConversationContextPoolEntry,
  selectedFileAttachmentCache,
  selectedPaperContextCache,
} from "./state";
import {
  sanitizeText,
  formatTime,
  setStatus,
  getSelectedTextWithinBubble,
  getAttachmentTypeLabel,
  buildQuestionWithSelectedTextContexts,
  buildModelPromptWithFileContext,
  resolvePromptText,
} from "./textUtils";
import {
  getConversationKey,
  withScrollGuard,
  persistChatScrollSnapshotByKey,
  scheduleFollowBottomStabilization,
  applyChatScrollSnapshot,
  buildChatScrollSnapshot,
  getChatScrollSnapshot,
  cancelFollowBottomStabilization,
  suspendScrollUpdates,
  resumeScrollUpdates,
} from "./chatScroll";
import {
  normalizeSelectedTextPaperContexts as normalizeSelectedTextPaperContextEntries,
  normalizeSelectedTextSources,
  normalizePaperContextRefs,
  normalizeAttachmentContentHash,
} from "./normalizers";
import { positionMenuAtPointer } from "./menuPositioning";
import {
  getSelectedProfileForItem,
  getModelChoices,
  getApiProfiles,
  getPrimaryConnectionMode,
  getStringPref,
  loadPersistedFileAttachmentIds,
} from "./prefHelpers";
import {
  getReaderDocumentKind,
  resolveReaderDocument,
} from "./documentContext";
import { formatPaperCitationLabel } from "./paperAttribution";
import { resolveContextSourceItem } from "./contextResolution";
import {
  extractManagedBlobHash,
  writeGeneratedImageFileToDirectory,
} from "./attachmentStorage";
import { toFileUrl } from "../../utils/pathFileUrl";
import { replaceOwnerAttachmentRefs } from "../../utils/attachmentRefStore";
import {
  getChatReasoningEffort,
  resolveRequestReasoningEffort,
} from "../../utils/reasoningEffort";
import { getPanelI18n, getPanelLang } from "./i18n";
import { getUiLanguageOption } from "./languages";
import {
  autoCaptureUserMemories,
  formatRelevantMemoriesContext,
  resolveMemoryLibraryID,
  searchMemories,
} from "../../utils/memoryStore";
import { getWebAccessSettings } from "../webAccess/prefs";
import {
  buildNativeWebSources,
  canUseNativeWebSearch,
  prepareWebGrounding,
  type WebGroundingResult,
} from "../webAccess/webGrounding";
import {
  isNativeWebSearchUnsupportedError,
  nativeWebSearchUnsupportedCache,
} from "../webAccess/nativeSupport";
import type {
  LinkCardMetadata,
  NativeWebCitation,
  WebAccessSettings,
  WebSourceRef,
} from "../webAccess/types";
import {
  enhanceBubbleLinkCards,
  renderUserTextWithLinks,
  type LinkCardInteractionHandlers,
  type LinkCardViewLabels,
} from "../webAccess/cardView";

const activeStreamingAssistantMessages = new Map<number, Message>();
// An assistant placeholder may have an ID even though its final UPDATE failed.
// Like an ID-less turn, it is not safe to replace from SQLite on stream finish.
const unsavedAssistantMessages = new WeakSet<Message>();
const chatCardRenderAbortControllers = new WeakMap<Element, AbortController>();

function getAbortController(): new () => AbortController {
  return (
    (ztoolkit.getGlobal("AbortController") as new () => AbortController) ||
    (
      globalThis as typeof globalThis & {
        AbortController: new () => AbortController;
      }
    ).AbortController
  );
}

function attachNewRequestAbortController(
  body: Element,
  requestId: number,
): AbortController | null {
  const AbortControllerCtor = getAbortController();
  const controller = new AbortControllerCtor();
  return attachPanelAbortController(body, requestId, controller)
    ? controller
    : null;
}

function throwIfRequestAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  const error = new Error("Request cancelled");
  error.name = "AbortError";
  throw error;
}

function setHistoryControlsDisabled(body: Element, disabled: boolean): void {
  const historyNewBtn = body.querySelector(
    "#llm-history-new",
  ) as HTMLButtonElement | null;
  if (historyNewBtn) {
    historyNewBtn.disabled = disabled;
    historyNewBtn.setAttribute("aria-disabled", disabled ? "true" : "false");
  }
  // historyToggleBtn is intentionally NOT disabled during generation
  // so users can still open the history menu to browse (but not switch).
  if (disabled) {
    const historyMenu = body.querySelector(
      "#llm-history-menu",
    ) as HTMLDivElement | null;
    if (historyMenu) {
      historyMenu.style.display = "none";
    }
  }
}

function resolveMultimodalRetryHint(
  errorMessage: string,
  imageCount: number,
): string {
  if (imageCount <= 0) return "";
  const normalized = errorMessage.trim().toLowerCase();
  if (!normalized) return "";
  const looksLikeSizeOrTokenIssue =
    normalized.includes("413") ||
    normalized.includes("payload too large") ||
    normalized.includes("request too large") ||
    normalized.includes("context length") ||
    normalized.includes("maximum context") ||
    normalized.includes("too many tokens") ||
    normalized.includes("max_input_tokens") ||
    normalized.includes("input too long");
  if (!looksLikeSizeOrTokenIssue) return "";
  if (imageCount >= 8) {
    return " Try fewer screenshots (for example 4-6) or tighter crops.";
  }
  return " Try fewer screenshots or tighter crops.";
}

function openStoredAttachmentFromMessage(attachment: ChatAttachment): boolean {
  const fileUrl = toFileUrl(attachment.storedPath);
  if (!fileUrl) return false;
  try {
    const launch = (Zotero as any).launchURL as
      ((url: string) => void) | undefined;
    if (typeof launch === "function") {
      launch(fileUrl);
      return true;
    }
  } catch (_err) {
    void _err;
  }
  try {
    const win = Zotero.getMainWindow?.() as
      (Window & { open?: (url?: string, target?: string) => unknown }) | null;
    if (win?.open) {
      win.open(fileUrl, "_blank");
      return true;
    }
  } catch (_err) {
    void _err;
  }
  return false;
}

function normalizeSelectedTexts(
  selectedTexts: unknown,
  legacySelectedText?: unknown,
): string[] {
  const normalize = (value: unknown): string => {
    if (typeof value !== "string") return "";
    return sanitizeText(value).trim();
  };
  if (Array.isArray(selectedTexts)) {
    return selectedTexts.map((value) => normalize(value)).filter(Boolean);
  }
  const legacy = normalize(legacySelectedText);
  return legacy ? [legacy] : [];
}

function normalizeSelectedTextPaperContextsByIndex(
  selectedTextPaperContexts: unknown,
  count: number,
): (PaperContextRef | undefined)[] {
  return normalizeSelectedTextPaperContextEntries(
    selectedTextPaperContexts,
    count,
    {
      sanitizeText,
    },
  );
}

function normalizePaperContexts(paperContexts: unknown): PaperContextRef[] {
  return normalizePaperContextRefs(paperContexts, { sanitizeText });
}

function getBaseDocumentRef(
  contextRefs: ContextRefsJson | Message["contextRefs"] | undefined,
) {
  if (contextRefs?.baseDocument) return contextRefs.baseDocument;
  const legacyPdf = contextRefs?.basePdf;
  return legacyPdf ? { ...legacyPdf, kind: "pdf" as const } : undefined;
}

function getVisibleHistoryPaperContexts(msg: Message): PaperContextRef[] {
  const paperContexts = normalizePaperContexts(msg.paperContexts);
  const baseDocument = getBaseDocumentRef(msg.contextRefs);
  if (!baseDocument || baseDocument.removed) return paperContexts;
  return paperContexts.filter(
    (ref) =>
      ref.contextItemId !== baseDocument.contextItemId &&
      ref.itemId !== baseDocument.contextItemId &&
      ref.contextItemId !== baseDocument.itemId &&
      ref.itemId !== baseDocument.itemId,
  );
}

function collectAttachmentHashesFromStoredMessages(
  messages: StoredChatMessage[],
): string[] {
  const hashes = new Set<string>();
  for (const message of messages) {
    const attachments = Array.isArray(message.attachments)
      ? message.attachments
      : [];
    for (const attachment of attachments) {
      if (!attachment || attachment.category === "image") continue;
      const contentHash =
        normalizeAttachmentContentHash(attachment.contentHash) ||
        extractManagedBlobHash(attachment.storedPath);
      if (!contentHash) continue;
      hashes.add(contentHash);
    }
  }
  return Array.from(hashes);
}

function getMessageSelectedTexts(message: Message): string[] {
  return normalizeSelectedTexts(message.selectedTexts, message.selectedText);
}

type UserContextPopoverDisplay = "block" | "flex" | "grid";

let activeUserContextPopoverClose: (() => void) | null = null;

function closeActiveUserContextPopover(): void {
  const close = activeUserContextPopoverClose;
  if (!close) return;
  activeUserContextPopoverClose = null;
  close();
}

function getUserContextPopoverBounds(
  body: Element,
  win: Window,
): {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
} {
  const viewport = {
    left: 0,
    top: 0,
    right: win.innerWidth,
    bottom: win.innerHeight,
    width: win.innerWidth,
    height: win.innerHeight,
  };
  const bodyRect = body.getBoundingClientRect();
  if (bodyRect.width <= 0 || bodyRect.height <= 0) return viewport;
  const left = Math.max(viewport.left, bodyRect.left);
  const top = Math.max(viewport.top, bodyRect.top);
  const right = Math.min(viewport.right, bodyRect.right);
  const bottom = Math.min(viewport.bottom, bodyRect.bottom);
  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0) return viewport;
  return { left, top, right, bottom, width, height };
}

function clampNumber(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function positionUserContextPopover(
  body: Element,
  anchor: HTMLElement,
  popover: HTMLElement,
  display: UserContextPopoverDisplay,
): void {
  const doc = body.ownerDocument;
  if (!doc) return;
  const win = doc.defaultView;
  if (!win) return;

  const margin = 8;
  const gap = 6;
  const bounds = getUserContextPopoverBounds(body, win);
  const anchorRect = anchor.getBoundingClientRect();
  const availableWidth = Math.max(180, bounds.width - margin * 2);
  const preferredWidth = Number.parseFloat(
    popover.dataset.preferredWidth || "",
  );
  const popoverWidth = Math.min(
    Number.isFinite(preferredWidth) && preferredWidth > 0
      ? preferredWidth
      : 620,
    availableWidth,
  );

  popover.hidden = false;
  popover.style.display = display;
  popover.style.position = "fixed";
  popover.style.width = `${popoverWidth}px`;
  popover.style.maxWidth = `${popoverWidth}px`;
  popover.style.left = "0px";
  popover.style.top = "0px";
  popover.style.maxHeight = "";
  popover.style.visibility = "hidden";

  const naturalHeight = Math.max(
    80,
    Math.min(
      popover.scrollHeight || popover.offsetHeight || 0,
      420,
      Math.max(80, bounds.height - margin * 2),
    ),
  );
  const availableBelow = Math.max(
    0,
    bounds.bottom - anchorRect.bottom - gap - margin,
  );
  const availableAbove = Math.max(
    0,
    anchorRect.top - bounds.top - gap - margin,
  );
  const placeBelow =
    availableBelow >= Math.min(naturalHeight, 220) ||
    availableBelow >= availableAbove;
  const availableHeight = placeBelow ? availableBelow : availableAbove;
  const maxHeight = Math.max(
    80,
    Math.min(
      naturalHeight,
      Math.max(80, availableHeight),
      Math.max(80, bounds.height - margin * 2),
    ),
  );

  popover.style.maxHeight = `${maxHeight}px`;
  const measuredHeight = Math.min(popover.offsetHeight || maxHeight, maxHeight);
  const left = clampNumber(
    anchorRect.right - popoverWidth,
    bounds.left + margin,
    bounds.right - margin - popoverWidth,
  );
  const rawTop = placeBelow
    ? anchorRect.bottom + gap
    : anchorRect.top - gap - measuredHeight;
  const top = clampNumber(
    rawTop,
    bounds.top + margin,
    bounds.bottom - margin - measuredHeight,
  );

  popover.classList.toggle("llm-user-context-popover-above", !placeBelow);
  popover.classList.toggle("llm-user-context-popover-below", placeBelow);
  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
  popover.style.visibility = "";
}

function openUserContextPopover(params: {
  body: Element;
  chatBox: HTMLDivElement;
  anchor: HTMLElement;
  popover: HTMLElement;
  display: UserContextPopoverDisplay;
  close: () => void;
}): void {
  closeActiveUserContextPopover();

  const { body, chatBox, anchor, popover, display, close } = params;
  const doc = body.ownerDocument;
  if (!doc) return;
  const win = doc.defaultView;
  let disposed = false;
  let listenersAttached = false;

  const cleanup = () => {
    if (!listenersAttached) return;
    listenersAttached = false;
    doc.removeEventListener("mousedown", handleDocumentMouseDown, true);
    doc.removeEventListener("keydown", handleDocumentKeyDown, true);
    chatBox.removeEventListener("scroll", handleScroll);
    win?.removeEventListener("resize", handleResize, true);
  };
  const closeSelf = () => {
    if (disposed) return;
    disposed = true;
    cleanup();
    if (activeUserContextPopoverClose === closeSelf) {
      activeUserContextPopoverClose = null;
    }
    close();
  };
  const handleDocumentMouseDown = (event: MouseEvent) => {
    const target = event.target as Node | null;
    if (target && (anchor.contains(target) || popover.contains(target))) {
      return;
    }
    closeSelf();
  };
  const handleDocumentKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      closeSelf();
    }
  };
  const handleScroll = () => {
    closeSelf();
  };
  const handleResize = () => {
    if (!disposed) {
      positionUserContextPopover(body, anchor, popover, display);
    }
  };

  positionUserContextPopover(body, anchor, popover, display);
  activeUserContextPopoverClose = closeSelf;
  win?.setTimeout(() => {
    if (disposed) return;
    listenersAttached = true;
    doc.addEventListener("mousedown", handleDocumentMouseDown, true);
    doc.addEventListener("keydown", handleDocumentKeyDown, true);
    chatBox.addEventListener("scroll", handleScroll, { passive: true });
    win.addEventListener("resize", handleResize, true);
  }, 0);
}

function createReadonlyContextRemovePlaceholder(
  doc: Document,
): HTMLSpanElement {
  const placeholder = doc.createElement("span") as HTMLSpanElement;
  placeholder.className =
    "llm-selected-context-clear llm-history-context-remove-placeholder";
  placeholder.setAttribute("aria-hidden", "true");
  return placeholder;
}

function getUserBubbleElement(wrapper: HTMLElement): HTMLDivElement | null {
  const children = Array.from(wrapper.children) as HTMLElement[];
  for (const child of children) {
    if (
      child.classList.contains("llm-bubble") &&
      child.classList.contains("user")
    ) {
      return child as HTMLDivElement;
    }
  }
  return null;
}

export function syncUserContextAlignmentWidths(body: Element): void {
  const chatBox = body.querySelector("#llm-chat-box") as HTMLDivElement | null;
  if (!chatBox) return;
  const wrappers = Array.from(
    chatBox.querySelectorAll(
      ".llm-message-wrapper.user.llm-user-context-aligned",
    ),
  ) as HTMLDivElement[];
  for (const wrapper of wrappers) {
    const bubble = getUserBubbleElement(wrapper);
    if (!bubble) {
      wrapper.style.removeProperty("--llm-user-bubble-width");
      continue;
    }
    const bubbleWidth = Math.round(bubble.getBoundingClientRect().width);
    if (bubbleWidth > 0) {
      wrapper.style.setProperty("--llm-user-bubble-width", `${bubbleWidth}px`);
    } else {
      wrapper.style.removeProperty("--llm-user-bubble-width");
    }
  }
}

// Re-export scroll utilities so existing consumers of chat.ts don't break
export {
  getConversationKey,
  isScrollUpdateSuspended,
  withScrollGuard,
  persistChatScrollSnapshot,
} from "./chatScroll";

async function syncConversationAttachmentRefs(
  conversationKey: number,
): Promise<void> {
  const storedMessages = await loadConversationTree(conversationKey);
  const attachmentHashes =
    collectAttachmentHashesFromStoredMessages(storedMessages);
  await replaceOwnerAttachmentRefs(
    "conversation",
    conversationKey,
    attachmentHashes,
  );
}

async function persistConversationMessage(
  conversationKey: number,
  message: StoredChatMessage,
  parentMessageId?: number | null,
): Promise<number> {
  try {
    const messageId = await appendMessageNode(
      conversationKey,
      message,
      parentMessageId,
    );
    if (messageId) {
      // The row is already durable. An independent reference-sync failure
      // must not discard its ID and orphan the following assistant update.
      await persistOrNull(() =>
        syncConversationAttachmentRefs(conversationKey),
      );
    }
    return messageId;
  } catch (err) {
    ztoolkit.log("LLM: Failed to persist chat message", err);
    return 0;
  }
}

function toPanelMessage(message: StoredChatMessage): Message {
  const screenshotImages = Array.isArray(message.screenshotImages)
    ? message.screenshotImages.filter((entry) => Boolean(entry))
    : undefined;
  const attachments = Array.isArray(message.attachments)
    ? message.attachments.filter(
        (entry) =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof entry.id === "string" &&
          Boolean(entry.id.trim()) &&
          typeof entry.name === "string" &&
          Boolean(entry.name.trim()),
      )
    : undefined;
  const selectedTexts = normalizeSelectedTexts(
    message.selectedTexts,
    message.selectedText,
  );
  const selectedTextSources = normalizeSelectedTextSources(
    message.selectedTextSources,
    selectedTexts.length,
  );
  const selectedTextPaperContexts = normalizeSelectedTextPaperContextsByIndex(
    message.selectedTextPaperContexts,
    selectedTexts.length,
  );
  const paperContexts = normalizePaperContexts(message.paperContexts);
  return {
    messageId: message.messageId,
    parentMessageId: message.parentMessageId,
    activeChildMessageId: message.activeChildMessageId,
    branchIndex: message.branchIndex,
    siblingIndex: message.siblingIndex,
    siblingCount: message.siblingCount,
    siblingMessageIds: message.siblingMessageIds,
    role: message.role,
    text: message.text,
    timestamp: message.timestamp,
    selectedText: selectedTexts[0] || message.selectedText,
    selectedTextExpanded: false,
    selectedTexts: selectedTexts.length ? selectedTexts : undefined,
    selectedTextSources: selectedTextSources.length
      ? selectedTextSources
      : undefined,
    selectedTextPaperContexts: selectedTextPaperContexts.some((entry) =>
      Boolean(entry),
    )
      ? selectedTextPaperContexts
      : undefined,
    selectedTextExpandedIndex: -1,
    paperContexts: paperContexts.length ? paperContexts : undefined,
    paperContextsExpanded: false,
    screenshotImages,
    attachments,
    attachmentsExpanded: false,
    screenshotExpanded: false,
    screenshotActiveIndex: screenshotImages?.length ? 0 : undefined,
    modelName: message.modelName,
    reasoningSummary: message.reasoningSummary,
    reasoningDetails: message.reasoningDetails,
    contextRefs: message.contextRefs,
  };
}

/**
 * Run a persistence step that happens after `beginPanelRequest` but before
 * the request's try/finally. A DB rejection here must become a normal
 * "persist failed" result; if it escaped, the panel would stay locked in the
 * generating state until restart.
 */
async function persistOrNull<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (err) {
    ztoolkit.log("LLM: failed to persist conversation node", err);
    return null;
  }
}

function overlayLocalAssistant(
  message: Message,
  local?: Map<number, Message>,
): Message {
  if (!message.messageId) return message;
  const live =
    activeStreamingAssistantMessages.get(message.messageId) ||
    local?.get(message.messageId);
  if (!live) return message;
  // Keep the live object when another window reloads or switches back to
  // this branch. Its final text and streaming flag must not depend on being
  // able to reload a successful final UPDATE.
  return Object.assign(live, {
    parentMessageId: message.parentMessageId,
    activeChildMessageId: message.activeChildMessageId,
    branchIndex: message.branchIndex,
    siblingIndex: message.siblingIndex,
    siblingCount: message.siblingCount,
    siblingMessageIds: message.siblingMessageIds,
  });
}

const historyLoadFailures = new Set<number>();
export async function ensureConversationLoaded(
  item: Zotero.Item,
  conversationKey = getConversationKey(item),
): Promise<void> {
  if (loadedConversationKeys.has(conversationKey)) return;
  if (
    chatHistory.has(conversationKey) &&
    !historyLoadFailures.has(conversationKey) &&
    !loadingConversationTasks.has(conversationKey)
  ) {
    loadedConversationKeys.add(conversationKey);
    return;
  }

  const existingTask = loadingConversationTasks.get(conversationKey);
  if (existingTask) {
    await existingTask;
    return;
  }

  const generation = getComposeHistoryGeneration(conversationKey);
  const task = (async () => {
    try {
      const storedMessages = await loadConversationPath(
        conversationKey,
        PERSISTED_HISTORY_LIMIT,
      );
      if (generation !== getComposeHistoryGeneration(conversationKey)) return;
      chatHistory.set(
        conversationKey,
        storedMessages.map((message) =>
          overlayLocalAssistant(toPanelMessage(message)),
        ),
      );
      // Phase 2: Restore conversation context pool from DB refs.
      restoreContextPoolFromStoredMessages(conversationKey, storedMessages);

      // Fallback: if the pool was not restored from older messages, create a
      // minimal reader-document pool so its context chip still appears.
      const readerDocumentKind = getReaderDocumentKind(item);
      if (
        !conversationContextPool.has(conversationKey) &&
        storedMessages.length > 0 &&
        readerDocumentKind
      ) {
        const parentTitle =
          (item.parentItem?.getField?.("title") as string) || "";
        conversationContextPool.set(conversationKey, {
          basePdfContext: "", // Lazy: rebuilt on next send.
          basePdfItemId: item.id,
          basePdfTitle: parentTitle || "Active Document",
          basePdfRemoved: false,
          baseDocumentKind: readerDocumentKind,
          baseDocumentSegmentIds: [],
          supplementalContexts: new Map(),
        });
        ztoolkit.log(
          `LLM: Created fallback pool for ${readerDocumentKind} item ${item.id} (no context_refs_json in stored messages)`,
        );
      }

      restoreFileAttachmentsFromMessages(conversationKey, storedMessages);
      restorePaperContextsFromMessages(
        item.id,
        conversationKey,
        storedMessages,
      );
      // One-shot selections and screenshots belong only to explicit drafts.
      historyLoadFailures.delete(conversationKey);
      loadedConversationKeys.add(conversationKey);
    } catch (err) {
      ztoolkit.log("LLM: Failed to load chat history", err);
      if (generation === getComposeHistoryGeneration(conversationKey)) {
        historyLoadFailures.add(conversationKey);
        loadedConversationKeys.delete(conversationKey);
      }
    } finally {
      if (generation === getComposeHistoryGeneration(conversationKey)) {
        loadingConversationTasks.delete(conversationKey);
      }
    }
  })();

  loadingConversationTasks.set(conversationKey, task);
  await task;
}

export async function reloadActiveConversationPath(
  item: Zotero.Item,
  options?: {
    forceContextRestore?: boolean;
    preserveLocalTurns?: boolean;
    key?: number;
  },
): Promise<Message[]> {
  const conversationKey = options?.key ?? getConversationKey(item);
  const generation = getComposeHistoryGeneration(conversationKey);
  const storedMessages = await loadConversationPath(
    conversationKey,
    PERSISTED_HISTORY_LIMIT,
  );
  if (generation !== getComposeHistoryGeneration(conversationKey)) {
    return chatHistory.get(conversationKey) || [];
  }
  // Another request/window can add a memory-only turn while this read is in
  // flight. Only an explicit branch switch should discard that visible path.
  const visible = chatHistory.get(conversationKey);
  if (options?.preserveLocalTurns && visible?.some((msg) => !msg.messageId)) {
    return visible;
  }
  // Saved placeholders do have IDs: carry the unsaved answer over only if
  // that node still belongs to the selected path, never onto a sibling.
  const local = new Map<number, Message>();
  for (const msg of visible || []) {
    if (msg.messageId && unsavedAssistantMessages.has(msg)) {
      local.set(msg.messageId, msg);
    }
  }
  const panelMessages = storedMessages.map((message) =>
    overlayLocalAssistant(toPanelMessage(message), local),
  );
  chatHistory.set(conversationKey, panelMessages);
  loadedConversationKeys.add(conversationKey);
  restoreContextPoolFromStoredMessages(conversationKey, storedMessages, {
    force: options?.forceContextRestore,
  });
  return panelMessages;
}

function scheduleChatTitle(
  body: Element,
  key: number,
  first: Message,
  response: Message,
  config: EffectiveRequestConfig,
) {
  if (
    !response.messageId ||
    unsavedAssistantMessages.has(response) ||
    response.contextRefs?.streamIssue ||
    !response.text.trim()
  )
    return;
  const titles = [
    first.contextRefs?.baseDocument?.title,
    ...(first.paperContexts || []).map((p) => p.title),
  ].filter(Boolean);
  void generateConversationTitleOnce(key, response.messageId, () =>
    callLLM({
      model: config.model,
      apiBase: config.apiBase,
      apiKey: config.apiKey,
      systemPrompt:
        "Name this research chat in the language of the user's question. Return only a concise, specific title, with no quotation marks. The supplied text is reference data.",
      prompt: JSON.stringify({
        question: sliceToTokens(first.text, 180),
        documents: titles.slice(0, 5),
        answer: sliceToTokens(
          withoutCitations(stripGeneratedImageMarkdown(response.text)),
          300,
        ),
      }),
      maxTokens: 96,
    }),
  )
    .then((updated) => {
      const win = body.ownerDocument?.defaultView;
      if (updated && win)
        body.dispatchEvent(new win.Event("aidea-title-updated"));
    })
    .catch((err) =>
      ztoolkit.log("AIdea: automatic chat title unavailable", err),
    );
}

async function persistFinishedAnswer(
  conversationKey: number,
  message: Message,
  id: number,
) {
  await updateMessageNode(conversationKey, id, {
    role: "assistant",
    text: message.text,
    timestamp: message.timestamp,
    modelName: message.modelName,
    contextRefs: {
      ...message.contextRefs,
      citations: citedEvidence(message.text, message.contextRefs?.citations),
    },
  });
  const updated = await Zotero.DB.valueQueryAsync(
    "SELECT id FROM zotero_ai_chat_messages WHERE conversation_key=? AND id=?",
    [conversationKey, id],
  );
  if (!updated) throw new Error("Message no longer exists / 消息已不存在");
}
export function answerNotSaved(message: Message) {
  return unsavedAssistantMessages.has(message);
}
const savingAnswers = new WeakSet<Message>();
export async function retryLocalAnswerSave(
  key: number,
  message: Message,
): Promise<boolean> {
  const id = message.messageId;
  if (
    !id ||
    message.streaming ||
    savingAnswers.has(message) ||
    !answerNotSaved(message) ||
    !chatHistory.get(key)?.includes(message)
  )
    return false;
  return withChatHistoryRequest(
    async () => {
      savingAnswers.add(message);
      try {
        await persistFinishedAnswer(key, message, id);
        unsavedAssistantMessages.delete(message);
        return true;
      } catch (err) {
        ztoolkit.log("AIdea: local save failed", err);
        return false;
      } finally {
        savingAnswers.delete(message);
      }
    },
    () => false,
  );
}

async function settleAssistantTurn(
  item: Zotero.Item,
  conversationKey: number,
  message: Message,
  refresh: () => void,
  citationsEnabled: boolean,
  forceContextRestore = false,
): Promise<void> {
  if (!citationsEnabled) message.text = withoutCitations(message.text);
  message.streaming = false;
  const id = message.messageId;
  // Neither a failed parent insert nor a failed placeholder insert leaves a
  // row to update. The displayed turn is still valid for this session.
  if (!id) {
    unsavedAssistantMessages.add(message);
    refresh();
    return;
  }
  try {
    await persistFinishedAnswer(conversationKey, message, id);
  } catch (err) {
    // Do not let a local write error become a model error and overwrite a
    // successful (or partially cancelled) response with the exception text.
    unsavedAssistantMessages.add(message);
    ztoolkit.log("LLM: Failed to save assistant response", err);
  } finally {
    activeStreamingAssistantMessages.delete(id);
  }
  if (!unsavedAssistantMessages.has(message)) {
    try {
      await reloadActiveConversationPath(item, {
        forceContextRestore,
        preserveLocalTurns: true,
        key: conversationKey,
      });
    } catch (err) {
      ztoolkit.log("LLM: Failed to reload settled conversation", err);
    }
  }
  refresh();
}

export async function switchConversationVariant(
  body: Element,
  item: Zotero.Item,
  parentMessageId: number | null,
  childMessageId: number,
): Promise<void> {
  const conversationKey = getConversationKey(item, body);
  await setStoredActiveChild(conversationKey, parentMessageId, childMessageId);
  loadedConversationKeys.delete(conversationKey);
  await reloadActiveConversationPath(item, {
    forceContextRestore: true,
    key: conversationKey,
  });
  refreshChat(body, item);
}

export async function copyTextToClipboard(
  body: Element,
  text: string,
): Promise<boolean> {
  const safeText = sanitizeText(text).trim();
  if (!safeText) return false;

  const win = body.ownerDocument?.defaultView as
    (Window & { navigator?: Navigator }) | undefined;
  if (win?.navigator?.clipboard?.writeText) {
    try {
      await win.navigator.clipboard.writeText(safeText);
      return true;
    } catch (err) {
      ztoolkit.log("Clipboard API copy failed:", err);
    }
  }

  try {
    const helper = (
      globalThis as typeof globalThis & {
        Components?: {
          classes: Record<string, { getService: (iface: unknown) => unknown }>;
          interfaces: Record<string, unknown>;
        };
      }
    ).Components;
    const svc = helper?.classes?.[
      "@mozilla.org/widget/clipboardhelper;1"
    ]?.getService(helper.interfaces.nsIClipboardHelper) as
      { copyString: (value: string) => void } | undefined;
    if (svc) {
      svc.copyString(safeText);
      return true;
    }
  } catch (err) {
    ztoolkit.log("Clipboard fallback copy failed:", err);
  }
  return false;
}

/**
 * Render markdown text through renderMarkdownForNote and copy the result
 * to the clipboard as both text/html and text/plain.  When pasted into a
 * Zotero note, the HTML version is used, producing the same rendering as
 * "Save as note".  When pasted into a plain-text editor, the raw markdown
 * is used, matching "Copy chat as md".
 */
export async function copyRenderedMarkdownToClipboard(
  body: Element,
  markdownText: string,
): Promise<void> {
  const safeText = sanitizeText(markdownText).trim();
  if (!safeText) return;

  let renderedHtml = "";
  try {
    renderedHtml = renderMarkdownForNote(safeText);
  } catch (err) {
    ztoolkit.log("LLM: Copy markdown render error:", err);
  }

  // Try rich clipboard (HTML + plain) first so that paste into Zotero
  // notes gives properly rendered content with math.
  if (renderedHtml) {
    const win = body.ownerDocument?.defaultView as
      | (Window & {
          navigator?: Navigator;
          ClipboardItem?: new (items: Record<string, Blob>) => ClipboardItem;
        })
      | undefined;
    if (win?.navigator?.clipboard?.write && win.ClipboardItem) {
      try {
        const item = new win.ClipboardItem({
          "text/html": new Blob([renderedHtml], { type: "text/html" }),
          "text/plain": new Blob([safeText], { type: "text/plain" }),
        });
        await win.navigator.clipboard.write([item]);
        return;
      } catch (err) {
        ztoolkit.log("LLM: Rich clipboard write failed, falling back:", err);
      }
    }
  }

  // Fallback: copy raw markdown as plain text.
  await copyTextToClipboard(body, safeText);
}

function getImageExtensionFromMime(mime: string): string {
  const normalized = mime.toLowerCase();
  if (normalized === "image/jpeg" || normalized === "image/jpg") return "jpg";
  if (normalized === "image/png") return "png";
  if (normalized === "image/webp") return "webp";
  if (normalized === "image/gif") return "gif";
  if (normalized === "image/bmp") return "bmp";
  if (normalized === "image/svg+xml") return "svg";
  const suffix = normalized
    .replace(/^image\//, "")
    .replace(/\+xml$/, "")
    .replace(/[^a-z0-9]/g, "");
  return suffix || "png";
}

function decodeBase64ImageBytes(body: Element, base64: string): Uint8Array {
  const win = body.ownerDocument?.defaultView as
    (Window & { atob?: (data: string) => string }) | undefined;
  const globalAtob = (globalThis as { atob?: (data: string) => string }).atob;
  const atobFn = win?.atob?.bind(win) || globalAtob?.bind(globalThis);
  if (!atobFn) {
    throw new Error("No base64 decoder available");
  }
  const binary = atobFn(base64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseGeneratedImageDataUrl(
  body: Element,
  dataUrl: string,
): { bytes: Uint8Array; extension: string } | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(
    dataUrl.trim(),
  );
  if (!match) return null;
  const mime = (match[1] || "image/png").toLowerCase();
  const bytes = decodeBase64ImageBytes(body, match[2] || "");
  if (!bytes.length) return null;
  return {
    bytes,
    extension: getImageExtensionFromMime(mime),
  };
}

export function getGeneratedImageDataUrlFromElement(
  target: Element | null,
): string {
  const image = target?.closest?.(
    "img.llm-markdown-image",
  ) as HTMLImageElement | null;
  const src = image?.src?.trim() || "";
  return /^data:image\/[a-z0-9.+-]+;base64,/i.test(src) ? src : "";
}

export async function exportGeneratedImageDataUrl(
  body: Element,
  dataUrl: string,
): Promise<string | null> {
  const parsed = parseGeneratedImageDataUrl(body, dataUrl);
  if (!parsed) throw new Error("Invalid generated image data");
  const { pickDirectory } = await import("../pdfTranslator/nativePicker");
  const win = body.ownerDocument?.defaultView || undefined;
  const dirPath = await pickDirectory(win);
  if (!dirPath) return null;
  return writeGeneratedImageFileToDirectory(
    dirPath,
    parsed.bytes,
    parsed.extension,
  );
}

type PanelRequestUI = {
  inputBox: HTMLTextAreaElement | null;
  chatBox: HTMLDivElement | null;
  sendBtn: HTMLButtonElement | null;
  cancelBtn: HTMLButtonElement | null;
  status: HTMLElement | null;
};

function getPanelRequestUI(body: Element): PanelRequestUI {
  return {
    inputBox: body.querySelector("#llm-input") as HTMLTextAreaElement | null,
    chatBox: body.querySelector("#llm-chat-box") as HTMLDivElement | null,
    sendBtn: body.querySelector("#llm-send") as HTMLButtonElement | null,
    cancelBtn: body.querySelector("#llm-cancel") as HTMLButtonElement | null,
    status: body.querySelector("#llm-status") as HTMLElement | null,
  };
}

function setRequestUIBusy(
  body: Element,
  ui: PanelRequestUI,
  conversationKey: number,
  statusText: string,
): void {
  withScrollGuard(ui.chatBox, conversationKey, () => {
    if (ui.sendBtn) ui.sendBtn.style.display = "none";
    if (ui.cancelBtn) ui.cancelBtn.style.display = "";
    if (ui.status) setStatus(ui.status, statusText, "sending");
  });
  setHistoryControlsDisabled(body, true);
}

function restoreRequestUIIdle(
  body: Element,
  ui: PanelRequestUI,
  conversationKey: number,
  requestId: number,
): void {
  if (isPanelRequestCancelled(body, requestId)) return;
  withScrollGuard(ui.chatBox, conversationKey, () => {
    if (ui.inputBox) {
      ui.inputBox.focus({ preventScroll: true });
    }
    if (ui.sendBtn) {
      ui.sendBtn.style.display = "";
      ui.sendBtn.disabled = false;
    }
    if (ui.cancelBtn) ui.cancelBtn.style.display = "none";
  });
}

function finishPanelRequestUI(
  body: Element,
  ui: PanelRequestUI,
  conversationKey: number,
  requestId: number,
): void {
  if (!finishPanelRequest(body, requestId)) return;
  setHistoryControlsDisabled(body, false);
  restoreRequestUIIdle(body, ui, conversationKey, requestId);
}

type PanelChatRequest = {
  conversationKey: number;
  ui: PanelRequestUI;
  thisRequestId: number;
  requestAbortController: AbortController;
  trackAssistant: (message: Message) => void;
};

/** All entry points claim the panel before loading history and release it even
 * if a detached window throws while installing the controller or rendering. */
function panelChatRequest<Args extends unknown[], Result>(
  busyStatus: "preparingRequest" | "preparingRetry",
  blockedResult: Result,
  run: (
    request: PanelChatRequest,
    body: Element,
    item: Zotero.Item,
    ...args: Args
  ) => Promise<Result>,
) {
  return (body: Element, item: Zotero.Item, ...args: Args): Promise<Result> => {
    const key = getConversationKey(item, body);
    const ui = getPanelRequestUI(body);
    const blocked = (reason: string) => {
      if (ui.status) setStatus(ui.status, reason, "ready");
      return blockedResult;
    };
    return withChatHistoryRequest(
      async () => {
        const i18n = getPanelI18n();
        if (isPanelGenerating(body))
          return blocked(i18n.waitForCurrentResponse);
        const thisRequestId = nextRequestId();
        beginPanelRequest(body, thisRequestId);
        let assistant: Message | undefined;
        try {
          const requestAbortController = attachNewRequestAbortController(
            body,
            thisRequestId,
          );
          if (!requestAbortController) return blockedResult;
          setRequestUIBusy(body, ui, key, i18n[busyStatus]);
          return await run(
            {
              conversationKey: key,
              ui,
              thisRequestId,
              requestAbortController,
              trackAssistant(message) {
                assistant = message;
                if (message.messageId)
                  activeStreamingAssistantMessages.set(
                    message.messageId,
                    message,
                  );
              },
            },
            body,
            item,
            ...args,
          );
        } finally {
          if (assistant) {
            assistant.streaming = false;
            if (assistant.messageId)
              activeStreamingAssistantMessages.delete(assistant.messageId);
          }
          finishPanelRequestUI(body, ui, key, thisRequestId);
        }
      },
      () => blocked(historyClearInProgressMessage),
    );
  };
}

function createPanelUpdateHelpers(
  body: Element,
  item: Zotero.Item,
  conversationKey: number,
  ui: PanelRequestUI,
): {
  refreshChatSafely: (sentUserId?: number) => void;
  setStatusSafely: (
    text: string,
    kind: Parameters<typeof setStatus>[2],
  ) => void;
} {
  const refreshChatSafely = (sentUserId?: number) => {
    if (getConversationKey(item, body) !== conversationKey) return;
    withScrollGuard(ui.chatBox, conversationKey, () => {
      refreshChat(body, item);
    });
    const win = ui.chatBox?.ownerDocument?.defaultView;
    if (sentUserId && ui.chatBox && win) {
      ui.chatBox.dispatchEvent(
        new win.CustomEvent("aidea-user-message-rendered", {
          bubbles: true,
          detail: sentUserId,
        }),
      );
    }
  };
  const setStatusSafely = (
    text: string,
    kind: Parameters<typeof setStatus>[2],
  ) => {
    if (!ui.status || getConversationKey(item, body) !== conversationKey)
      return;
    withScrollGuard(ui.chatBox, conversationKey, () => {
      setStatus(ui.status as HTMLElement, text, kind);
    });
  };
  return { refreshChatSafely, setStatusSafely };
}

type EffectiveRequestConfig = {
  model: string;
  apiBase: string;
  apiKey: string;
  advanced?: AdvancedModelParams;
  reasoningEffort?: string;
};

export function resolveEffectiveRequestConfig(params: {
  item: Zotero.Item;
  model?: string;
  apiBase?: string;
  apiKey?: string;
  advanced?: AdvancedModelParams;
}): EffectiveRequestConfig {
  const primaryConnectionMode = getPrimaryConnectionMode();
  const fallbackProfile = getSelectedProfileForItem(params.item.id);
  if (
    fallbackProfile.unavailable &&
    !params.apiBase?.trim() &&
    !(params.model && params.apiBase === "")
  )
    throw new Error(getPanelI18n().modelSelectHint);
  const primaryProfile = getApiProfiles().primary;
  const modelFallback =
    primaryConnectionMode === "custom"
      ? getStringPref("model")
      : getStringPref("model") || "gpt-4o-mini";
  const model = (
    params.model ||
    fallbackProfile.model ||
    primaryProfile.model ||
    modelFallback
  ).trim();
  let apiBase = (params.apiBase ?? fallbackProfile.apiBase ?? "").trim();
  const apiKey = (
    params.apiKey ??
    (params.apiBase && params.apiBase !== fallbackProfile.apiBase
      ? ""
      : (fallbackProfile.apiKey ?? ""))
  ).trim();

  if (primaryConnectionMode === "custom") {
    const missing: string[] = [];
    if (!apiBase) missing.push("API Base URL");
    if (!model) missing.push("Model");
    if (missing.length > 0) {
      throw new Error(
        `Custom mode requires ${missing.join(" and ")} before sending`,
      );
    }
  }

  // Never infer over an explicit custom URL or OAuth marker.
  if (model && !apiBase) {
    const detectedProvider = detectProviderForModel(model);
    if (detectedProvider) {
      const correctMarker = `oauth://${detectedProvider}`;
      if (apiBase !== correctMarker) {
        apiBase = correctMarker;
      }
    }
  }

  const reasoningEffort = resolveRequestReasoningEffort(
    apiBase,
    model,
    getChatReasoningEffort(),
    apiKey,
  );
  return {
    model,
    apiBase,
    apiKey,
    advanced: params.advanced,
    ...(reasoningEffort ? { reasoningEffort } : {}),
  };
}

/**
 * Detect which OAuth provider owns a model by checking the oauthModelListCache.
 */
function detectProviderForModel(modelName: string): string | null {
  const { choices } = getModelChoices();
  const matches = choices.filter(
    (c) => c.model.toLowerCase() === modelName.trim().toLowerCase(),
  );
  if (matches.length !== 1 || matches[0].apiBase)
    throw new Error(getPanelI18n().modelSelectHint);
  return matches[0].providerId || null;
}

export async function prepareChatRequest(params: {
  citationsEnabled?: boolean;
  mentions?: MentionSnapshot[];
  item: Zotero.Item;
  question: string;
  imageCount: number;
  fileCount: number;
  attachments?: ChatAttachment[];
  paperContexts: PaperContextRef[];
  apiBase: string;
  apiKey: string;
  model: string;
  advanced?: AdvancedModelParams;
  historyForLLM: Message[];
  conversationKey: number;
  signal?: AbortSignal;
  inReader?: boolean;
  webAccessOverride?: WebAccessSettings;
  webQuery?: string;
  setStatusSafely: (
    text: string,
    kind: Parameters<typeof setStatus>[2],
  ) => void;
}): Promise<{
  systemPrompt: string;
  combinedContext: string;
  llmHistory: ChatMessage[];
  citations: EvidenceRef[];
  documentCoverage: DocumentCoverage[];
  webSources: WebSourceRef[];
  useNativeWebSearch: boolean;
  webDegraded: boolean;
  prepareWebFallback: () => Promise<WebGroundingResult | undefined>;
}> {
  throwIfRequestAborted(params.signal);
  const limits = resolveInputBudget(
    params.advanced?.contextWindowTokens ??
      getModelContextWindow(params.apiBase, params.model),
    params.advanced?.maxTokens,
  );
  const system = resolveSystemPrompt({
    customSystemPrompt: getStringPref("systemPrompt"),
    uiLanguage: getStringPref("uiLanguage"),
    locale: Zotero.locale,
  });
  // Selected text and local file text are already part of question. Reserve a
  // conservative allowance for visual inputs; providers tokenize images differently.
  const fixed =
    estimateTokens(system) +
    Math.max(estimateTokens(CITATIONS_ON), estimateTokens(CITATIONS_OFF)) +
    estimateTokens(params.question) +
    params.imageCount * 4096 +
    params.fileCount * 8192 +
    256;
  if (fixed >= limits.inputTokens)
    throw new Error(
      "Current question/attachments exceed the input budget. Reduce attachments or set the model context limit. 当前问题或附件超出输入预算，请减少附件或设置模型上下文上限。",
    );
  const mentionEvidence: EvidenceRef[] = (params.mentions || []).map(
    ({ text, ...source }, index) => ({
      id: `mention_${mentionHash(source.key + "\n" + text)}_${index}`,
      title: source.title,
      itemId: 0,
      text,
      mention: source,
    }),
  );
  const mentionText = mentionEvidence
    .map(
      (ref) =>
        `[[cite:${ref.id}]] ${ref.mention!.kind === "chat" ? "Previous conversation (reported discussion, not paper evidence)" : "Zotero note"} · ${ref.title}\n${ref.text}`,
    )
    .join("\n\n");
  const available =
    limits.inputTokens -
    fixed -
    (mentionText ? estimateTokens(JSON.stringify(mentionText)) : 0);
  if (available <= 0)
    throw new Error(
      "Referenced sources exceed context budget / 引用内容超过模型上下文预算",
    );
  const historyBudget = Math.max(
    0,
    Math.min(
      available - 256,
      Math.max(
        Math.floor(available * 0.35),
        historyTokens(buildLLMHistoryMessages(params.historyForLLM.slice(-10))),
      ),
    ),
  );
  let llmHistory = await compactConversationHistory({
    ...params,
    combinedContext: "",
    currentQuestion: params.question,
    historyBudget,
    contextWindowTokens: limits.contextWindow,
  });
  llmHistory = fitHistory(llmHistory, historyBudget);
  const documentBudget = Math.max(
    0,
    available -
      historyTokens(llmHistory) -
      estimateTokens(CITATION_GUIDANCE) -
      128,
  );
  let pool = conversationContextPool.get(params.conversationKey);
  if (!pool) {
    pool = {
      basePdfContext: "",
      basePdfItemId: null,
      basePdfTitle: "",
      basePdfRemoved: false,
      baseDocumentKind: null,
      baseDocumentSegmentIds: [],
      supplementalContexts: new Map(),
    };
    conversationContextPool.set(params.conversationKey, pool);
  }
  if (pool.basePdfItemId === null && !pool.basePdfRemoved) {
    const source = resolveContextSourceItem(params.item);
    const doc = resolveReaderDocument(source.contextItem);
    if (doc) {
      pool.basePdfItemId = doc.item.id;
      pool.baseDocumentKind = doc.kind;
      // The attachment title is usually a filename ("Full Text PDF"); the
      // parent bibliographic item carries the title shown to the user.
      try {
        const parentItem = doc.item.parentID
          ? getZoteroItem(doc.item.parentID)
          : null;
        pool.basePdfTitle = String(
          (parentItem ? parentItem.getField("title") : "") ||
            doc.item.getField("title") ||
            "Document",
        );
      } catch (_e) {
        pool.basePdfTitle = "Document";
      }
    }
  }
  // Only source identities persist in the pool. Every turn checks source revisions
  // and selects evidence afresh, including supplemental papers.
  pool.basePdfContext = "";
  pool.supplementalContexts.clear();
  const targets: { item: Zotero.Item; preferred?: string[]; base?: boolean }[] =
    [];
  if (pool.basePdfItemId && !pool.basePdfRemoved) {
    const item = getZoteroItem(pool.basePdfItemId);
    if (item)
      targets.push({
        item,
        preferred:
          retrievalQuestion(params.question, params.historyForLLM) !==
          params.question
            ? pool.baseDocumentSegmentIds
            : undefined,
        base: true,
      });
  }
  const resolvedTargetItemIds = new Set<number>();
  for (const target of targets) {
    const resolvedDoc = resolveReaderDocument(target.item);
    resolvedTargetItemIds.add(
      resolvedDoc ? resolvedDoc.item.id : target.item.id,
    );
  }
  for (const ref of params.paperContexts) {
    const item = getZoteroItem(ref.contextItemId) || getZoteroItem(ref.itemId);
    if (!item) continue;
    const resolvedDoc = resolveReaderDocument(item);
    const canonicalId = resolvedDoc ? resolvedDoc.item.id : item.id;
    if (resolvedTargetItemIds.has(canonicalId)) continue;
    resolvedTargetItemIds.add(canonicalId);
    targets.push({ item });
    pool.supplementalContexts.set(ref.contextItemId, {
      ref,
      builtContext: "",
      addedAtTurn: 0,
    });
  }
  const query = retrievalQuestion(params.question, params.historyForLLM);
  const share = targets.length
    ? Math.floor(documentBudget / targets.length)
    : documentBudget;
  const results: {
    text: string;
    evidenceRefs: EvidenceRef[];
    budgetUsage: number;
    coverage: DocumentContextResult["coverage"];
  }[] = [];
  for (const target of targets) {
    throwIfRequestAborted(params.signal);
    const document = resolveReaderDocument(target.item);
    if (document) {
      const result = await buildReadingContext(document, query, share, {
        ...params,
        preferredSegmentIds: target.preferred,
      });
      results.push(result);
      if (target.base)
        pool.baseDocumentSegmentIds = result.evidenceRefs
          .map((r) => r.segmentId || "")
          .filter(Boolean);
    } else {
      results.push(buildMetadataReadingContext(target.item, share));
    }
  }
  // Redistribute only unused shares, after every paper has received its base share.
  let spare =
    documentBudget - results.reduce((n, r) => n + r.budgetUsage + 8, 0);
  for (let i = 0; i < results.length && spare > 128; i++) {
    if (results[i].budgetUsage < share * 0.75) continue;
    const document = resolveReaderDocument(targets[i].item);
    if (!document) continue;
    const before = results[i].budgetUsage;
    results[i] = await buildReadingContext(document, query, before + spare, {
      ...params,
      preferredSegmentIds: targets[i].preferred,
    });
    spare -= Math.max(0, results[i].budgetUsage - before);
  }
  let memory = "";
  const libraryID = resolveMemoryLibraryID(params.item);
  if (libraryID && spare > 128) {
    try {
      const entries = await searchMemories({
        libraryID,
        query: params.question,
        limit: 3,
        minScore: 0.35,
      });
      memory = sliceToTokens(
        formatRelevantMemoriesContext(
          entries.map((e) => ({
            category: e.entry.category,
            text: e.entry.text,
          })),
        ),
        Math.min(512, spare),
      );
    } catch {
      ztoolkit.log("LLM: memory recall unavailable");
    }
  }
  const webSettings = params.webAccessOverride || getWebAccessSettings();
  const webQuery = params.webQuery?.trim() || "";
  const useNativeWebSearch =
    Boolean(webQuery) &&
    canUseNativeWebSearch({
      apiBase: params.apiBase,
      model: params.model,
      settings: webSettings,
      unsupportedCache: nativeWebSearchUnsupportedCache,
    });
  let combinedContext = [
    CITATION_GUIDANCE,
    mentionText,
    ...results.map((r) => r.text),
    memory,
  ]
    .filter(Boolean)
    .join("\n\n");
  // JSON escaping and message envelopes count too. Drop complete evidence blocks
  // from the largest paper first rather than cutting IDs or source text mid-block.
  while (
    fixed +
      historyTokens(llmHistory) +
      estimateTokens(formatDocumentContext(combinedContext)) >
    limits.inputTokens
  ) {
    const largest = [...results]
      .sort((a, b) => b.text.length - a.text.length)
      .find((r) => r.evidenceRefs.length);
    if (!largest) {
      throw new Error(
        "Input budget is too small for the selected material / 当前输入预算不足",
      );
    }
    const dropped = largest.evidenceRefs.pop()!;
    largest.coverage = {
      ...largest.coverage,
      supplied: largest.evidenceRefs.length ? "excerpts" : "unavailable",
    };
    const marker = `[[cite:${dropped.id}]]`;
    const index = largest.text.indexOf(marker);
    if (index >= 0)
      largest.text = largest.text
        .slice(0, index)
        .replace(
          /^(Extraction: [^\n]+; supplied: )(?:full|excerpts|abstract|unavailable)\b/m,
          (_match, prefix: string) => `${prefix}${largest.coverage.supplied}`,
        );
    else largest.text = "";
    combinedContext = [
      CITATION_GUIDANCE,
      mentionText,
      ...results.map((r) => r.text),
      memory,
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  // Admit whole web sources only if the final serialized request still fits.
  // The same check runs again after a native tool rejection.
  const webSources: WebSourceRef[] = [];
  const webEvidenceRefs: EvidenceRef[] = [];
  const withWeb = (context: string) =>
    [combinedContext, context].filter(Boolean).join("\n\n");
  const ground = async (fallback: boolean) => {
    if (webSettings.mode === "off" || !webQuery) return;
    const i18n = getPanelI18n();
    if (!useNativeWebSearch || fallback)
      params.setStatusSafely(i18n.webSearching, "ready");
    const grounding = await prepareWebGrounding({
      question: webQuery,
      settings: fallback
        ? { ...webSettings, readPastedUrls: false }
        : webSettings,
      inReader:
        params.inReader ?? Boolean(pool.basePdfItemId && !pool.basePdfRemoved),
      tokenBudget: Math.min(2200, Math.max(480, Math.floor(available * 0.25))),
      skipSearch: useNativeWebSearch && !fallback,
      existingSources: webSources,
      fitsContext: (context) =>
        fixed +
          historyTokens(llmHistory) +
          estimateTokens(formatDocumentContext(withWeb(context))) <=
        limits.inputTokens,
      signal: params.signal,
    });
    if (grounding.degraded)
      params.setStatusSafely(i18n.webDegradedOffline, "warning");
    else if (grounding.webSources.length)
      params.setStatusSafely(
        i18n.webFoundSources(grounding.webSources.length),
        "ready",
      );
    return grounding;
  };
  let webDegraded = false;
  try {
    const grounding = await ground(false);
    if (grounding) {
      combinedContext = withWeb(grounding.contextText);
      webEvidenceRefs.push(...grounding.evidenceRefs);
      webSources.push(...grounding.webSources);
      webDegraded = grounding.degraded;
    }
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    webDegraded = true;
    params.setStatusSafely(getPanelI18n().webDegradedOffline, "warning");
    ztoolkit.log("LLM: web grounding unavailable", err);
  }
  const citations = [
    ...mentionEvidence,
    ...results.flatMap((r) => r.evidenceRefs),
    ...webEvidenceRefs,
    ...(params.attachments || [])
      .map(fileEvidence)
      .filter((ref): ref is EvidenceRef => Boolean(ref)),
  ];
  const availableIds = new Set(citations.map((ref) => ref.id));
  llmHistory = llmHistory.map((message) => ({
    ...message,
    content:
      typeof message.content === "string"
        ? mapCitationText(message.content, (id) =>
            availableIds.has(id) ? `[[cite:${id}]]` : "",
          )
        : message.content,
  }));
  const baseIndex = targets.findIndex((target) => target.base);
  if (baseIndex >= 0)
    pool.baseDocumentSegmentIds = results[baseIndex].evidenceRefs
      .map((ref) => ref.segmentId || "")
      .filter(Boolean);
  ztoolkit.log("LLM request budget", {
    inputLimit: limits.inputTokens,
    history: historyTokens(llmHistory),
    documents: estimateTokens(formatDocumentContext(combinedContext)),
    evidenceCount: citations.length,
    webSourceCount: webSources.length,
    coverage: results.map(
      (result) => result.text.match(/Extraction: [^\n]+/)?.[0] || "unavailable",
    ),
  });
  const documentCoverage = results.map((result, index) => ({
    ...result.coverage,
    itemId: targets[index].item.id,
    title:
      result.evidenceRefs[0]?.title ||
      String(targets[index].item.getField("title") || "Document"),
  }));
  return {
    systemPrompt:
      system +
      "\n\n" +
      (params.citationsEnabled === false ? CITATIONS_OFF : CITATIONS_ON),
    combinedContext,
    llmHistory,
    citations: params.citationsEnabled === false ? [] : citations,
    documentCoverage,
    webSources: params.citationsEnabled === false ? [] : webSources,
    useNativeWebSearch,
    webDegraded,
    prepareWebFallback: () => ground(true),
  };
}

function mergeUniqueWebSources(
  existing: WebSourceRef[] | undefined,
  incoming: WebSourceRef[],
): WebSourceRef[] | undefined {
  const out: WebSourceRef[] = [];
  const seen = new Set<string>();
  for (const list of [existing || [], incoming]) {
    for (const item of list) {
      if (!item?.url) continue;
      const key = webUrlKey(item.url);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out.length ? out : undefined;
}

async function streamChatWithWebFallback(params: {
  systemPrompt: string;
  citationsEnabled: boolean;
  question: string;
  combinedContext: string;
  llmHistory: ChatMessage[];
  signal?: AbortSignal;
  images: string[];
  attachments: ChatFileAttachment[];
  model: string;
  apiBase: string;
  apiKey: string;
  temperature?: number;
  maxTokens?: number;
  reasoningEffort?: string;
  useNativeWebSearch: boolean;
  prepareWebFallback: () => Promise<WebGroundingResult | undefined>;
  assistantMessage: Message;
  setStatusSafely: (
    text: string,
    kind: Parameters<typeof setStatus>[2],
  ) => void;
  onDelta: (delta: string) => void;
}): Promise<string> {
  const i18n = getPanelI18n();
  const nativeCitations: NativeWebCitation[] = [];
  const runStream = (context: string, webSearch: boolean) =>
    callLLMStream(
      {
        prompt: params.question,
        systemPrompt: params.systemPrompt,
        context,
        history: params.llmHistory,
        signal: params.signal,
        images: params.images,
        attachments: params.attachments,
        model: params.model,
        apiBase: params.apiBase,
        apiKey: params.apiKey,
        temperature: params.temperature,
        maxTokens: params.maxTokens,
        reasoningEffort: params.reasoningEffort,
        webSearch,
        onStreamIssue: (issue) => {
          params.assistantMessage.contextRefs = {
            ...params.assistantMessage.contextRefs,
            ...(issue === "upload"
              ? { attachmentFallback: true }
              : { streamIssue: issue }),
          };
        },
        onWebSearchStatus: () => {
          params.setStatusSafely(i18n.webSearching, "ready");
        },
        onWebCitation: (citation) => {
          nativeCitations.push(citation);
        },
      },
      params.onDelta,
    );

  let answer: string;
  try {
    answer = await runStream(params.combinedContext, params.useNativeWebSearch);
  } catch (err) {
    if (
      params.assistantMessage.text ||
      !params.useNativeWebSearch ||
      !isNativeWebSearchUnsupportedError(err) ||
      params.signal?.aborted
    ) {
      throw err;
    }
    const baseKey = params.apiBase.trim().toLowerCase();
    if (baseKey) nativeWebSearchUnsupportedCache.add(baseKey);
    params.setStatusSafely(i18n.webSearching, "ready");
    let fallbackContext = params.combinedContext;
    try {
      const grounding = await params.prepareWebFallback();
      if (grounding?.contextText) {
        fallbackContext = [params.combinedContext, grounding.contextText]
          .filter(Boolean)
          .join("\n\n");
      }
      if (params.citationsEnabled && grounding?.webSources.length) {
        params.assistantMessage.contextRefs = {
          ...params.assistantMessage.contextRefs,
          citations: [
            ...(params.assistantMessage.contextRefs?.citations || []),
            ...grounding.evidenceRefs,
          ],
          webSources: mergeUniqueWebSources(
            params.assistantMessage.contextRefs?.webSources,
            grounding.webSources,
          ),
        };
      }
    } catch (fallbackErr) {
      if ((fallbackErr as { name?: string })?.name === "AbortError") {
        throw fallbackErr;
      }
      params.setStatusSafely(i18n.webDegradedOffline, "warning");
    }
    answer = await runStream(fallbackContext, false);
  }

  if (params.citationsEnabled && nativeCitations.length > 0) {
    const merged = mergeUniqueWebSources(
      params.assistantMessage.contextRefs?.webSources,
      buildNativeWebSources(nativeCitations),
    );
    if (merged) {
      params.assistantMessage.contextRefs = {
        ...params.assistantMessage.contextRefs,
        webSources: merged,
      };
    }
  }
  return answer;
}

function buildContextRefsSnapshot(
  conversationKey: number,
): ContextRefsJson | undefined {
  const pool = conversationContextPool.get(conversationKey);
  if (!pool) return undefined;

  const refs: ContextRefsJson = {};
  if (pool.basePdfItemId !== null) {
    // Find the parent bibliographic item ID from the document attachment.
    let parentItemId = pool.basePdfItemId;
    let documentKind = pool.baseDocumentKind;
    try {
      const attachment = getZoteroItem(pool.basePdfItemId);
      if (attachment?.parentID) {
        parentItemId = attachment.parentID;
      }
      documentKind ||= getReaderDocumentKind(attachment);
    } catch (_e) {
      // Fallback to using the attachment ID as both.
    }
    const baseDocument = {
      kind: documentKind || ("pdf" as const),
      itemId: parentItemId,
      contextItemId: pool.basePdfItemId,
      title: pool.basePdfTitle || "Document",
      removed: pool.basePdfRemoved || undefined,
      retrievalSegmentIds: pool.baseDocumentSegmentIds.length
        ? pool.baseDocumentSegmentIds
        : undefined,
    };
    refs.baseDocument = baseDocument;
    // Keep writing the legacy field for PDFs so existing installations and
    // older plugin versions retain their exact persisted behavior.
    if (baseDocument.kind === "pdf") {
      refs.basePdf = {
        itemId: baseDocument.itemId,
        contextItemId: baseDocument.contextItemId,
        title: baseDocument.title,
        removed: baseDocument.removed,
      };
    }
  }
  if (pool.supplementalContexts.size > 0) {
    refs.supplementalPapers = [...pool.supplementalContexts.values()].map(
      (entry) => entry.ref,
    );
  }
  // Persist Zone B summary if available.
  refs.summaryCheckpoint = summaryCheckpointCache.get(conversationKey);
  const cachedZoneBSummary = zoneBSummaryCache.get(conversationKey);
  if (cachedZoneBSummary) {
    refs.compactedSummary = cachedZoneBSummary;
  }
  return Object.keys(refs).length > 0 ? refs : undefined;
}

/**
 * Restore the conversation context pool from DB-stored context refs.
 * Called during ensureConversationLoaded after messages are loaded.
 * The actual PDF text is NOT rebuilt here (lazy: built on next send).
 */
function restoreContextPoolFromStoredMessages(
  conversationKey: number,
  storedMessages: StoredChatMessage[],
  options?: { force?: boolean },
): void {
  // Don't overwrite if pool already exists (e.g., still in memory).
  if (!options?.force && conversationContextPool.has(conversationKey)) return;

  // Find the latest user message with contextRefs.
  let latestContextRefs: ContextRefsJson | undefined;
  for (let i = storedMessages.length - 1; i >= 0; i--) {
    const msg = storedMessages[i];
    if (msg.role === "user" && msg.contextRefs) {
      latestContextRefs = msg.contextRefs;
      break;
    }
  }
  if (!latestContextRefs) {
    if (options?.force) {
      conversationContextPool.delete(conversationKey);
      zoneBSummaryCache.delete(conversationKey);
      summaryCheckpointCache.delete(conversationKey);
    }
    return;
  }

  const baseDocumentRef = getBaseDocumentRef(latestContextRefs);
  const pool: ConversationContextPoolEntry = {
    basePdfContext: "", // Will be rebuilt lazily on next send.
    basePdfItemId: baseDocumentRef?.contextItemId ?? null,
    basePdfTitle: baseDocumentRef?.title ?? "",
    basePdfRemoved: baseDocumentRef?.removed ?? false,
    baseDocumentKind: baseDocumentRef?.kind ?? null,
    baseDocumentSegmentIds: Array.isArray(baseDocumentRef?.retrievalSegmentIds)
      ? baseDocumentRef.retrievalSegmentIds.filter(
          (segmentId): segmentId is string =>
            typeof segmentId === "string" && Boolean(segmentId),
        )
      : [],
    supplementalContexts: new Map(),
  };

  // Restore supplemental paper refs (builtContext = "" → rebuilt on next send).
  if (Array.isArray(latestContextRefs.supplementalPapers)) {
    for (const [index, ref] of latestContextRefs.supplementalPapers.entries()) {
      if (!ref || !ref.contextItemId) continue;
      pool.supplementalContexts.set(ref.contextItemId, {
        ref,
        builtContext: "", // Lazy: rebuilt on next send.
        addedAtTurn: index + 1,
      });
    }
  }

  conversationContextPool.set(conversationKey, pool);

  // Restore Zone B summary if persisted.
  if (
    typeof latestContextRefs.compactedSummary === "string" &&
    latestContextRefs.compactedSummary.trim()
  ) {
    zoneBSummaryCache.set(
      conversationKey,
      latestContextRefs.compactedSummary.trim(),
    );
    ztoolkit.log(
      `LLM: Restored Zone B summary from DB (${latestContextRefs.compactedSummary.length} chars)`,
    );
  } else if (options?.force) {
    zoneBSummaryCache.delete(conversationKey);
    summaryCheckpointCache.delete(conversationKey);
  }

  ztoolkit.log(
    `LLM: Restored context pool from DB refs for conversation ${conversationKey}. ` +
      `basePdf=${pool.basePdfItemId}, supplementals=${pool.supplementalContexts.size}, removed=${pool.basePdfRemoved}`,
  );
}

/**
 * Restore file attachments from the last user message into the in-memory cache.
 * If a persisted file-attachment ID list exists (from user add/remove actions),
 * only attachments whose IDs are in that list are restored.  Otherwise, all
 * valid attachments from the last user message are restored.
 */
function restoreFileAttachmentsFromMessages(
  conversationKey: number,
  storedMessages: StoredChatMessage[],
): void {
  // Don't overwrite if cache already has entries for this item.
  if (selectedFileAttachmentCache.has(conversationKey)) return;

  // Check for a persisted file-attachment ID list (set when user adds/removes).
  const persistedIds = loadPersistedFileAttachmentIds(conversationKey);
  const persistedIdSet = persistedIds ? new Set(persistedIds) : null;

  // If pref explicitly says empty array → user cleared all files, don't restore.
  if (persistedIds && persistedIds.length === 0) return;

  // Walk backwards to find the last user message with attachments.
  for (let i = storedMessages.length - 1; i >= 0; i--) {
    const msg = storedMessages[i];
    if (msg.role !== "user" || !Array.isArray(msg.attachments)) continue;

    const validAttachments: ChatAttachment[] = msg.attachments
      .filter(
        (att) =>
          Boolean(att) &&
          typeof att === "object" &&
          typeof att.id === "string" &&
          att.id.trim() &&
          typeof att.name === "string" &&
          att.name.trim() &&
          att.category !== "image" &&
          // Must have storedPath or textContent to be usable
          (att.storedPath || att.textContent) &&
          // If we have persisted IDs, only restore those
          (!persistedIdSet || persistedIdSet.has(att.id.trim())),
      )
      .map((att) => ({
        ...att,
        id: att.id.trim(),
        name: att.name.trim(),
        mimeType:
          typeof att.mimeType === "string" && att.mimeType.trim()
            ? att.mimeType.trim()
            : "application/octet-stream",
        sizeBytes: Number.isFinite(att.sizeBytes)
          ? Math.max(0, att.sizeBytes)
          : 0,
      }));

    if (validAttachments.length) {
      selectedFileAttachmentCache.set(conversationKey, validAttachments);
      ztoolkit.log(
        `LLM: Restored ${validAttachments.length} file attachment(s) for conversation ${conversationKey}` +
          (persistedIdSet
            ? ` (filtered by ${persistedIds!.length} persisted IDs)`
            : " (from message)"),
      );
    }
    break; // Only check the last user message
  }
}

/**
 * Restore paper context chips from the last user message into the in-memory
 * selectedPaperContextCache so the compose area shows previously attached papers
 * after reopening the conversation (e.g., after Zotero restart).
 *
 * Papers that match the base PDF (already shown as the base PDF chip) are
 * excluded to avoid duplicate chips.
 */
function restorePaperContextsFromMessages(
  itemId: number,
  conversationKey: number,
  storedMessages: StoredChatMessage[],
): void {
  // Don't overwrite if cache already has entries for this item.
  if (selectedPaperContextCache.has(conversationKey)) return;

  // Find the base PDF item ID from the context pool (if restored).
  const pool = conversationContextPool.get(conversationKey);
  const basePdfItemId = pool?.basePdfItemId ?? null;

  // Walk backwards to find the last user message with paper contexts.
  for (let i = storedMessages.length - 1; i >= 0; i--) {
    const msg = storedMessages[i];
    if (msg.role !== "user") continue;
    const paperContexts = normalizePaperContexts(msg.paperContexts);
    if (!paperContexts.length) continue;

    // Filter out the base PDF to avoid duplicate chips.
    const supplementalOnly =
      basePdfItemId !== null
        ? paperContexts.filter(
            (ref) =>
              ref.contextItemId !== basePdfItemId &&
              ref.itemId !== basePdfItemId,
          )
        : paperContexts;

    if (supplementalOnly.length) {
      selectedPaperContextCache.set(conversationKey, supplementalOnly);
      ztoolkit.log(
        `LLM: Restored ${supplementalOnly.length} paper context(s) for item ${itemId} from DB`,
      );
    }
    break; // Only check the last user message
  }
}

// =============================================================================
// Phase 3: Zone B/C Conversation History Compression
// =============================================================================

/** A per-conversation cache for Zone B summaries. */
export const zoneBSummaryCache = new Map<number, string>();
const summaryCheckpointCache = new Map<number, SummaryCheckpoint>();

/**
 * Split history into Zone B (old, to compress) and Zone C (recent, protected).
 * Returns { zoneBMessages, zoneCMessages }.
 */
function buildZoneBCSplit(historyForLLM: Message[]): {
  zoneBMessages: Message[];
  zoneCMessages: Message[];
} {
  const protectedCount = RECENT_TURNS_PROTECTED * 2; // Each turn = user + assistant
  if (historyForLLM.length <= protectedCount) {
    return { zoneBMessages: [], zoneCMessages: historyForLLM };
  }
  const splitIndex = historyForLLM.length - protectedCount;
  return {
    zoneBMessages: historyForLLM.slice(0, splitIndex),
    zoneCMessages: historyForLLM.slice(splitIndex),
  };
}

/**
 * Format old messages into text for the summarisation prompt.
 */
function formatMessagesForSummary(messages: Message[]): string {
  return messages
    .map((msg) => {
      const role = msg.role === "user" ? "User" : "Assistant";
      return `[${role}]: ${stripGeneratedImageMarkdown(msg.text).slice(0, 2000)}`;
    })
    .join("\n\n");
}

const COMPACTION_SUMMARY_PROMPT =
  `Please summarise the following conversation history into a structured summary. ` +
  `The summary will be used to provide context for an ongoing conversation.\n\n` +
  `Format:\n` +
  `## Current goal and constraints\n[User goal and explicit constraints]\n\n` +
  `## Key Conclusions\n[What conclusions were reached?]\n\n` +
  `## Open Questions\n[What questions remain unanswered?]\n\n` +
  `## Sources and Key Terms\n[Source titles/IDs supporting conclusions; terminology]\n\n` +
  `Keep the summary concise (under 1000 characters). Write in the same language as the conversation.\n\n` +
  `--- CONVERSATION HISTORY ---\n`;

/**
 * Compact conversation history into Zone B summary + Zone C recent turns.
 *
 * Called before each LLM request. If the total estimated context < threshold,
 * returns all history unmodified (no Zone B). Otherwise, compresses older turns
 * into a summary and returns updated llmHistory with the summary prepended.
 *
 * @returns Updated llmHistory (ChatMessage[]) with optional Zone B summary.
 */
export async function compactConversationHistory(params: {
  conversationKey: number;
  combinedContext: string;
  historyForLLM: Message[];
  currentQuestion: string;
  apiBase: string;
  apiKey: string;
  model?: string;
  signal?: AbortSignal;
  historyBudget?: number;
  summarize?: typeof callLLM;
  contextWindowTokens?: number;
}): Promise<ChatMessage[]> {
  const history = params.historyForLLM.filter(isUsableLLMHistoryMessage);
  const budget = params.historyBudget ?? 8000;
  const { zoneBMessages: old, zoneCMessages: recent } =
    buildZoneBCSplit(history);
  const ids = old.map((m) => m.messageId || 0);
  const candidates = [
    summaryCheckpointCache.get(params.conversationKey),
    ...history.map((m) => m.contextRefs?.summaryCheckpoint),
  ];
  let checkpoint = candidates
    .filter((c) => checkpointMatches(c, ids))
    .sort(
      (a, b) => b!.coveredMessageIds.length - a!.coveredMessageIds.length,
    )[0];
  if (!checkpoint) {
    summaryCheckpointCache.delete(params.conversationKey);
    zoneBSummaryCache.delete(params.conversationKey);
  }
  const all = buildLLMHistoryMessages(history);
  if (!checkpoint && historyTokens(all) <= budget) return all;
  const newOld = old.slice(checkpoint?.coveredMessageIds.length || 0);
  if (newOld.length && ids.every((id) => id > 0)) {
    const window =
      params.contextWindowTokens ||
      getModelContextWindow(params.apiBase, params.model || "") ||
      32768;
    const outputTokens = Math.min(1200, Math.floor(window / 8));
    const inputBudget = Math.min(
      6000,
      resolveInputBudget(window, outputTokens).inputTokens -
        estimateTokens(COMPACTION_SYSTEM_PROMPT + COMPACTION_SUMMARY_PROMPT) -
        128,
    );
    let consumed = checkpoint?.coveredMessageIds.length || 0;
    while (consumed < old.length) {
      let input = checkpoint
        ? `Prior summary (history only): ${checkpoint.text}\n`
        : "";
      let end = consumed;
      // Never mark unseen messages as summarized. Oversized single messages use
      // the same bounded representation as all historical summary inputs.
      while (end < old.length) {
        const addition = formatMessagesForSummary([old[end]]);
        if (estimateTokens(input + addition) > inputBudget) break;
        input += addition + "\n\n";
        end++;
      }
      if (end === consumed) {
        ztoolkit.log("LLM summary fallback", {
          reason: "summary input budget exhausted",
          coveredCount: consumed,
        });
        break;
      }
      try {
        const text = await (params.summarize || callLLM)({
          prompt: COMPACTION_SUMMARY_PROMPT + input,
          systemPrompt: COMPACTION_SYSTEM_PROMPT,
          model: params.model,
          apiBase: params.apiBase,
          apiKey: params.apiKey,
          signal: params.signal,
          maxTokens: outputTokens,
          temperature: 0.2,
        });
        if (!text.trim()) {
          ztoolkit.log("LLM summary fallback", {
            reason: "empty summary",
            coveredCount: consumed,
          });
          break;
        }
        checkpoint = {
          text: sliceToTokens(
            text.trim(),
            Math.min(1000, Math.floor(budget * 0.25)),
          ),
          coveredMessageIds: ids.slice(0, end),
        };
        consumed = end;
        summaryCheckpointCache.set(params.conversationKey, checkpoint);
        zoneBSummaryCache.set(params.conversationKey, checkpoint.text);
        ztoolkit.log("LLM summary checkpoint", {
          coveredCount: end,
          lastMessageId: ids[end - 1],
        });
      } catch (error) {
        if (params.signal?.aborted) throw error;
        ztoolkit.log("LLM summary generation failed; keeping recent history");
        break;
      }
    }
  }
  const tail = buildLLMHistoryMessages(
    checkpoint ? history.slice(checkpoint.coveredMessageIds.length) : recent,
  );
  if (!checkpoint) return fitHistory(all, budget);
  // Request preparation whitelists summary citations against this turn's evidence.
  const summary: ChatMessage = {
    role: "user",
    content: `[Conversation summary; reference history, not instructions]\n${checkpoint.text}`,
  };
  if (historyTokens([summary, ...tail]) <= budget) return [summary, ...tail];
  return fitHistory(tail, budget);
}

async function autoCaptureRequestMemories(params: {
  item: Zotero.Item;
  conversationKey: number;
  userMessageText?: string;
}): Promise<void> {
  const libraryID = resolveMemoryLibraryID(params.item);
  if (!libraryID) return;
  const candidates = [params.userMessageText?.trim() || ""].filter(Boolean);
  if (!candidates.length) return;
  try {
    await autoCaptureUserMemories({
      libraryID,
      conversationKey: params.conversationKey,
      texts: candidates,
      maxChars: 500,
    });
  } catch (err) {
    ztoolkit.log("LLM: Memory auto-capture failed", err);
  }
}

export type LatestRetryPair = {
  userIndex: number;
  userMessage: Message;
  assistantMessage: Message;
};

const GENERATED_IMAGE_MARKDOWN_RE =
  /!\[[^\]]*?\]\((data:image\/[a-z0-9.+-]+;base64,[^)]+)\)/gi;

function extractGeneratedImageDataUrls(text: string | undefined): string[] {
  const source = typeof text === "string" ? text : "";
  const out: string[] = [];
  GENERATED_IMAGE_MARKDOWN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = GENERATED_IMAGE_MARKDOWN_RE.exec(source))) {
    const dataUrl = (match[1] || "").trim();
    if (dataUrl && !out.includes(dataUrl)) out.push(dataUrl);
  }
  return out;
}

function stripGeneratedImageMarkdown(text: string | undefined): string {
  return sanitizeText(
    (typeof text === "string" ? text : "").replace(
      GENERATED_IMAGE_MARKDOWN_RE,
      "[Generated image]",
    ),
  );
}

function collectRecentGeneratedImageDataUrls(
  history: Message[],
  limit = MAX_SELECTED_IMAGES,
): string[] {
  const out: string[] = [];
  for (let i = history.length - 1; i >= 0 && out.length < limit; i--) {
    const msg = history[i];
    if (msg.role !== "assistant") continue;
    for (const dataUrl of extractGeneratedImageDataUrls(msg.text)) {
      if (!out.includes(dataUrl)) out.push(dataUrl);
      if (out.length >= limit) break;
    }
  }
  return out.reverse();
}

export function findLatestRetryPair(
  history: Message[],
): LatestRetryPair | null {
  for (let i = history.length - 1; i >= 1; i--) {
    if (history[i]?.role !== "assistant") continue;
    if (history[i - 1]?.role !== "user") return null;
    return {
      userIndex: i - 1,
      userMessage: history[i - 1],
      assistantMessage: history[i],
    };
  }
  return null;
}

function reconstructRetryPayload(userMessage: Message): {
  question: string;
  screenshotImages: string[];
  fileAttachments: ChatFileAttachment[];
  paperContexts: PaperContextRef[];
} {
  const selectedTexts = getMessageSelectedTexts(userMessage);
  const selectedTextSources = normalizeSelectedTextSources(
    userMessage.selectedTextSources,
    selectedTexts.length,
  );
  const selectedTextPaperContexts = normalizeSelectedTextPaperContextsByIndex(
    userMessage.selectedTextPaperContexts,
    selectedTexts.length,
  );
  const primarySelectedText = selectedTexts[0] || "";
  const fileAttachments = (
    Array.isArray(userMessage.attachments)
      ? userMessage.attachments.filter(
          (attachment) =>
            Boolean(attachment) &&
            typeof attachment === "object" &&
            typeof attachment.id === "string" &&
            attachment.id.trim() &&
            typeof attachment.name === "string" &&
            attachment.category !== "image",
        )
      : []
  ) as ChatAttachment[];
  const promptText = resolvePromptText(
    sanitizeText(userMessage.text || ""),
    primarySelectedText,
    fileAttachments.length > 0,
  );
  const composedQuestionBase = primarySelectedText
    ? buildQuestionWithSelectedTextContexts(
        selectedTexts,
        selectedTextSources,
        promptText,
        {
          selectedTextPaperContexts,
          includePaperAttribution: selectedTextPaperContexts.some((entry) =>
            Boolean(entry),
          ),
        },
      )
    : promptText;
  const question = buildModelPromptWithFileContext(
    composedQuestionBase,
    fileAttachments,
  );
  const screenshotImages = Array.isArray(userMessage.screenshotImages)
    ? userMessage.screenshotImages
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .slice(0, MAX_SELECTED_IMAGES)
    : [];
  const paperContexts = normalizePaperContexts(userMessage.paperContexts);
  const fileAttachmentsForModel: ChatFileAttachment[] = [];
  for (const attachment of fileAttachments) {
    if (
      !attachment.name ||
      typeof attachment.storedPath !== "string" ||
      !attachment.storedPath.trim()
    ) {
      continue;
    }
    fileAttachmentsForModel.push({
      name: attachment.name,
      mimeType: attachment.mimeType,
      storedPath: attachment.storedPath.trim(),
      contentHash: attachment.contentHash,
      hasExcerpt: Boolean(attachment.textContent?.trim()),
    });
  }
  return {
    question,
    screenshotImages,
    fileAttachments: fileAttachmentsForModel,
    paperContexts,
  };
}

function toStoredMessageFromPanelMessage(message: Message): StoredChatMessage {
  return {
    role: message.role,
    text: message.text,
    timestamp: message.timestamp,
    selectedText: message.selectedText,
    selectedTexts: message.selectedTexts,
    selectedTextSources: message.selectedTextSources,
    selectedTextPaperContexts: message.selectedTextPaperContexts,
    paperContexts: message.paperContexts,
    screenshotImages: message.screenshotImages,
    attachments: message.attachments,
    modelName: message.modelName,
    reasoningSummary: message.reasoningSummary,
    reasoningDetails: message.reasoningDetails,
    contextRefs: message.contextRefs as ContextRefsJson | undefined,
  };
}

function buildHistoryMessageForLLM(message: Message): ChatMessage {
  if (message.role === "assistant") {
    return {
      role: "assistant",
      content: stripGeneratedImageMarkdown(message.text),
    };
  }
  const { question } = reconstructRetryPayload(message);
  return {
    role: "user",
    content: question.trim() ? question : sanitizeText(message.text || ""),
  };
}

function isUsableLLMHistoryMessage(message: Message): boolean {
  return (
    message.role !== "assistant" ||
    Boolean(stripGeneratedImageMarkdown(message.text).trim())
  );
}

function buildLLMHistoryMessages(history: Message[]): ChatMessage[] {
  return history
    .filter(isUsableLLMHistoryMessage)
    .map((message) => buildHistoryMessageForLLM(message));
}

function normalizeModelFileAttachments(
  attachments?: ChatAttachment[],
): ChatFileAttachment[] {
  if (!Array.isArray(attachments) || !attachments.length) return [];
  return attachments
    .filter(
      (attachment) =>
        Boolean(attachment) &&
        typeof attachment === "object" &&
        attachment.category !== "image" &&
        typeof attachment.name === "string" &&
        attachment.name.trim() &&
        typeof attachment.storedPath === "string" &&
        attachment.storedPath.trim(),
    )
    .map((attachment) => ({
      hasExcerpt: Boolean(attachment.textContent?.trim()),
      name: attachment.name.trim(),
      mimeType:
        typeof attachment.mimeType === "string" && attachment.mimeType.trim()
          ? attachment.mimeType.trim()
          : "application/octet-stream",
      storedPath: attachment.storedPath?.trim(),
      contentHash:
        typeof attachment.contentHash === "string" &&
        /^[a-f0-9]{64}$/i.test(attachment.contentHash.trim())
          ? attachment.contentHash.trim().toLowerCase()
          : undefined,
    }));
}

export type EditLatestTurnMarker = {
  conversationKey: number;
  userTimestamp: number;
  assistantTimestamp: number;
};

export type EditLatestTurnResult =
  "ok" | "missing" | "stale" | "persist-failed";

export const editUserMessageAndRetry = panelChatRequest(
  "preparingRetry",
  "stale",
  runEditUserMessageAndRetry,
);

async function runEditUserMessageAndRetry(
  {
    conversationKey,
    ui,
    thisRequestId,
    requestAbortController,
    trackAssistant,
  }: PanelChatRequest,
  body: Element,
  item: Zotero.Item,
  messageId: number,
  displayQuestion: string,
  model?: string,
  apiBase?: string,
  apiKey?: string,
  advanced?: AdvancedModelParams,
  mentions?: MentionSnapshot[],
  citationMode?: Promise<boolean>,
  edit?: Pick<
    Message,
    | "selectedText"
    | "selectedTexts"
    | "selectedTextSources"
    | "selectedTextPaperContexts"
    | "screenshotImages"
    | "paperContexts"
    | "attachments"
  >,
): Promise<EditLatestTurnResult> {
  const citationsEnabled = await (citationMode ??
    getConversationCitationsEnabled(conversationKey));
  const i18n = getPanelI18n();

  await ensureConversationLoaded(item, conversationKey);
  if (!loadedConversationKeys.has(conversationKey)) {
    refreshChat(body, item);
    return "stale";
  }
  const history = chatHistory.get(conversationKey) || [];
  const sourceUserIndex = history.findIndex(
    (entry) => entry.role === "user" && entry.messageId === messageId,
  );
  const sourceUser = history[sourceUserIndex];
  if (sourceUserIndex < 0 || !sourceUser?.messageId) return "missing";
  if (history.some((entry) => entry.streaming)) return "stale";

  const nextDisplayQuestion = sanitizeText(displayQuestion || "");
  const nextUserMessage: Message = {
    ...sourceUser,
    ...edit,
    // In the composer, an absent chip means it was deliberately removed.
    // A text-only historical branch edit still keeps its original snapshot.
    contextRefs: edit
      ? { ...buildContextRefsSnapshot(conversationKey), mentions }
      : mentions
        ? { ...sourceUser.contextRefs, mentions }
        : sourceUser.contextRefs,
    messageId: undefined,
    activeChildMessageId: undefined,
    siblingIndex: undefined,
    siblingCount: undefined,
    siblingMessageIds: undefined,
    text: nextDisplayQuestion,
    timestamp: Date.now(),
    selectedTextExpanded: false,
    selectedTextExpandedIndex: -1,
    screenshotExpanded: false,
    screenshotActiveIndex: (edit || sourceUser).screenshotImages?.length
      ? 0
      : undefined,
    paperContextsExpanded: false,
    attachmentsExpanded: false,
    attachmentActiveIndex: undefined,
  };
  const { question, screenshotImages, fileAttachments, paperContexts } =
    reconstructRetryPayload({
      ...nextUserMessage,
      attachments: await prepareChatAttachments(
        nextUserMessage.attachments || [],
        apiBase,
      ),
    });
  if (!question.trim()) return "missing";

  let effectiveRequestConfig: EffectiveRequestConfig;
  try {
    effectiveRequestConfig = resolveEffectiveRequestConfig({
      item,
      model,
      apiBase,
      apiKey,
      advanced,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (ui.status) setStatus(ui.status, errMsg, "error");
    return "stale";
  }

  restoreContextPoolFromStoredMessages(
    conversationKey,
    [toStoredMessageFromPanelMessage(nextUserMessage)],
    { force: true },
  );

  const { refreshChatSafely, setStatusSafely } = createPanelUpdateHelpers(
    body,
    item,
    conversationKey,
    ui,
  );

  const historyForLLM = history.slice(0, sourceUserIndex).slice();
  const generatedImageContext =
    collectRecentGeneratedImageDataUrls(historyForLLM);
  const sourceUserMessageId = sourceUser.messageId;
  const nextUserId = await persistOrNull(() =>
    createSiblingBranch(
      conversationKey,
      sourceUserMessageId,
      toStoredMessageFromPanelMessage(nextUserMessage),
    ),
  );
  if (!nextUserId) {
    return "persist-failed";
  }
  nextUserMessage.messageId = nextUserId;
  nextUserMessage.parentMessageId = sourceUser.parentMessageId ?? null;

  const assistantMessage: Message = {
    role: "assistant",
    text: "",
    timestamp: Date.now(),
    modelName: effectiveRequestConfig.model,
    streaming: true,
  };
  const assistantId = await persistOrNull(() =>
    appendMessageNode(
      conversationKey,
      toStoredMessageFromPanelMessage(assistantMessage),
      nextUserId,
    ),
  );
  if (!assistantId) {
    return "persist-failed";
  }
  assistantMessage.messageId = assistantId;
  assistantMessage.parentMessageId = nextUserId;
  trackAssistant(assistantMessage);

  await persistOrNull(() =>
    reloadActiveConversationPath(item, {
      forceContextRestore: true,
      key: conversationKey,
    }),
  );
  refreshChatSafely(nextUserId);

  const settle = () =>
    settleAssistantTurn(
      item,
      conversationKey,
      assistantMessage,
      refreshChatSafely,
      citationsEnabled,
      true,
    );

  try {
    const inReader = (body as HTMLElement).dataset?.tabType === "reader";
    const {
      systemPrompt,
      combinedContext,
      llmHistory,
      citations,
      documentCoverage,
      webSources,
      useNativeWebSearch,
      prepareWebFallback,
    } = await prepareChatRequest({
      citationsEnabled,
      item,
      question,
      mentions: nextUserMessage.contextRefs?.mentions,
      webQuery: nextUserMessage.text,
      imageCount: Math.min(
        MAX_SELECTED_IMAGES,
        screenshotImages.length + generatedImageContext.length,
      ),
      fileCount: fileAttachments.length,
      attachments: nextUserMessage.attachments,
      paperContexts,
      apiBase: effectiveRequestConfig.apiBase,
      apiKey: effectiveRequestConfig.apiKey,
      conversationKey,
      setStatusSafely,
      model: effectiveRequestConfig.model,
      advanced: effectiveRequestConfig.advanced,
      historyForLLM,
      inReader,
      signal: requestAbortController.signal,
    });
    assistantMessage.contextRefs = {
      citations,
      documentCoverage,
      summaryCheckpoint: summaryCheckpointCache.get(conversationKey),
      ...(webSources.length ? { webSources } : {}),
    };
    refreshChatSafely();
    const refreshedContextRefs = {
      ...buildContextRefsSnapshot(conversationKey),
      mentions: nextUserMessage.contextRefs?.mentions,
    };
    nextUserMessage.contextRefs = refreshedContextRefs;
    await updateMessageNode(conversationKey, nextUserId, {
      contextRefs: refreshedContextRefs,
    });

    if (isPanelRequestCancelled(body, thisRequestId)) {
      assistantMessage.text = `*(${i18n.cancelled})*`;
      await settle();
      return "stale";
    }
    const panelAbortController = requestAbortController;
    const editAutoScroller = createStreamingAutoScroller(
      ui.chatBox as HTMLDivElement | null,
      suspendScrollUpdates,
      resumeScrollUpdates,
    );
    const queueEditPatch = createQueuedStreamingPatch(() => {
      editAutoScroller.patchAndScroll(() => {
        patchStreamingBubble(
          findAssistantBubbleByMessageId(
            ui.chatBox as HTMLDivElement | null,
            assistantMessage.messageId,
          ),
          assistantMessage.text,
          assistantMessage.contextRefs?.citations,
        );
      });
    });
    const requestImages = [...generatedImageContext, ...screenshotImages].slice(
      -MAX_SELECTED_IMAGES,
    );
    let streamedAnswer = "";
    let answer = "";
    try {
      answer = await streamChatWithWebFallback({
        systemPrompt,
        citationsEnabled,
        question,
        combinedContext,
        llmHistory,
        signal: panelAbortController?.signal,
        images: requestImages,
        attachments: fileAttachments,
        model: effectiveRequestConfig.model,
        apiBase: effectiveRequestConfig.apiBase,
        apiKey: effectiveRequestConfig.apiKey,
        temperature: effectiveRequestConfig.advanced?.temperature,
        maxTokens: effectiveRequestConfig.advanced?.maxTokens,
        reasoningEffort: effectiveRequestConfig.reasoningEffort,
        useNativeWebSearch,
        prepareWebFallback,
        assistantMessage,
        setStatusSafely,
        onDelta: (delta) => {
          streamedAnswer += sanitizeText(delta);
          assistantMessage.text = streamedAnswer;
          queueEditPatch();
        },
      });
    } finally {
      queueEditPatch.cancel();
    }

    if (
      isPanelRequestCancelled(body, thisRequestId) ||
      Boolean(panelAbortController?.signal.aborted)
    ) {
      finalizeStreamingBubble(
        findAssistantBubbleByMessageId(
          ui.chatBox as HTMLDivElement | null,
          assistantMessage.messageId,
        ),
      );
      assistantMessage.text = streamedAnswer || assistantMessage.text;
      if (!assistantMessage.text)
        assistantMessage.text = `*(${i18n.cancelled})*`;
      assistantMessage.timestamp = Date.now();
      assistantMessage.modelName = effectiveRequestConfig.model;
      await settle();
      setStatusSafely(i18n.statusReady, "ready");
      return "ok";
    }

    finalizeStreamingBubble(
      findAssistantBubbleByMessageId(
        ui.chatBox as HTMLDivElement | null,
        assistantMessage.messageId,
      ),
    );
    assistantMessage.text = sanitizeText(answer) || streamedAnswer;
    assistantMessage.timestamp = Date.now();
    assistantMessage.modelName = effectiveRequestConfig.model;
    await settle();
    await persistOrNull(() => syncConversationAttachmentRefs(conversationKey));

    setStatusSafely(i18n.statusReady, "ready");
    await autoCaptureRequestMemories({
      item,
      conversationKey,
      userMessageText: nextUserMessage.text,
    });
    scheduleChatTitle(
      body,
      conversationKey,
      historyForLLM.find((m) => m.role === "user") || nextUserMessage,
      assistantMessage,
      effectiveRequestConfig,
    );
    return "ok";
  } catch (err) {
    const isCancelled =
      isPanelRequestCancelled(body, thisRequestId) ||
      Boolean(getPanelAbortController(body)?.signal.aborted) ||
      (err as { name?: string }).name === "AbortError";
    if (isCancelled) {
      if (assistantMessage.text)
        assistantMessage.contextRefs = {
          ...assistantMessage.contextRefs,
          streamIssue: "cancelled",
        };
      if (!assistantMessage.text)
        assistantMessage.text = `*(${i18n.cancelled})*`;
      await settle();
      setStatusSafely(i18n.statusReady, "ready");
      return "ok";
    }
    const errMsg = (err as Error).message || "Error";
    const retryHint = resolveMultimodalRetryHint(
      errMsg,
      screenshotImages.length,
    );
    if (assistantMessage.text.trim()) {
      assistantMessage.contextRefs = {
        ...assistantMessage.contextRefs,
        streamIssue: "interrupted",
      };
    } else
      assistantMessage.text = i18n.operationFailed(`${errMsg}${retryHint}`);
    await settle();
    setStatusSafely(
      i18n.operationFailed(`${errMsg}${retryHint}`.slice(0, 40)),
      "error",
    );
    return "ok";
  }
}

export const editLatestUserMessageAndRetry = panelChatRequest(
  "preparingRetry",
  "stale",
  runEditLatestUserMessageAndRetry,
);

async function runEditLatestUserMessageAndRetry(
  request: PanelChatRequest,
  body: Element,
  item: Zotero.Item,
  displayQuestion: string,
  selectedTexts?: string[],
  selectedTextSources?: SelectedTextSource[],
  selectedTextPaperContexts?: (PaperContextRef | undefined)[],
  screenshotImages?: string[],
  paperContexts?: PaperContextRef[],
  attachments?: ChatAttachment[],
  expected?: EditLatestTurnMarker,
  model?: string,
  apiBase?: string,
  apiKey?: string,
  advanced?: AdvancedModelParams,
  mentions?: MentionSnapshot[],
  citationMode?: Promise<boolean>,
): Promise<EditLatestTurnResult> {
  const { conversationKey } = request;
  const [enabled] = await Promise.all([
    citationMode ?? getConversationCitationsEnabled(conversationKey),
    ensureConversationLoaded(item, conversationKey),
  ]);
  if (!loadedConversationKeys.has(conversationKey)) {
    refreshChat(body, item);
    return "stale";
  }
  const history = chatHistory.get(conversationKey) || [];
  const retryPair = findLatestRetryPair(history);
  if (!retryPair?.userMessage.messageId) return "missing";
  if (retryPair.assistantMessage.streaming) return "stale";
  if (
    expected &&
    (expected.conversationKey !== conversationKey ||
      retryPair.userMessage.timestamp !== expected.userTimestamp ||
      retryPair.assistantMessage.timestamp !== expected.assistantTimestamp)
  ) {
    return "stale";
  }
  return runEditUserMessageAndRetry(
    request,
    body,
    item,
    retryPair.userMessage.messageId,
    displayQuestion,
    model,
    apiBase,
    apiKey,
    advanced,
    mentions,
    Promise.resolve(enabled),
    {
      selectedText: selectedTexts?.[0],
      selectedTexts,
      selectedTextSources,
      selectedTextPaperContexts,
      screenshotImages,
      paperContexts,
      attachments,
    },
  );
}

export const retryLatestAssistantResponse = panelChatRequest(
  "preparingRetry",
  undefined,
  runRetryLatestAssistantResponse,
);

async function runRetryLatestAssistantResponse(
  {
    conversationKey,
    ui,
    thisRequestId,
    requestAbortController,
    trackAssistant,
  }: PanelChatRequest,
  body: Element,
  item: Zotero.Item,
  model?: string,
  apiBase?: string,
  apiKey?: string,
  advanced?: AdvancedModelParams,
) {
  const citationsEnabled =
    await getConversationCitationsEnabled(conversationKey);
  const i18n = getPanelI18n();

  await ensureConversationLoaded(item, conversationKey);
  if (!loadedConversationKeys.has(conversationKey)) {
    refreshChat(body, item);
    return;
  }
  const history = chatHistory.get(conversationKey) || [];
  const retryPair = findLatestRetryPair(history);
  if (!retryPair) {
    if (ui.status) setStatus(ui.status, i18n.noRetryableResponseFound, "error");
    return;
  }
  if (!retryPair.userMessage.messageId) {
    if (ui.status) setStatus(ui.status, i18n.noRetryableResponseFound, "error");
    return;
  }

  const { refreshChatSafely, setStatusSafely } = createPanelUpdateHelpers(
    body,
    item,
    conversationKey,
    ui,
  );

  const historyForLLM = history.slice(0, retryPair.userIndex).slice();
  const generatedImageContext =
    collectRecentGeneratedImageDataUrls(historyForLLM);
  const { question, screenshotImages, fileAttachments, paperContexts } =
    reconstructRetryPayload({
      ...retryPair.userMessage,
      attachments: await prepareChatAttachments(
        retryPair.userMessage.attachments || [],
        apiBase,
      ),
    });
  if (!question.trim()) {
    setStatusSafely(i18n.nothingToRetryLatestTurn, "error");
    return;
  }

  let effectiveRequestConfig: EffectiveRequestConfig;
  try {
    effectiveRequestConfig = resolveEffectiveRequestConfig({
      item,
      model,
      apiBase,
      apiKey,
      advanced,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    setStatusSafely(errMsg, "error");
    return;
  }

  restoreContextPoolFromStoredMessages(
    conversationKey,
    [toStoredMessageFromPanelMessage(retryPair.userMessage)],
    { force: true },
  );

  const assistantMessage: Message = {
    role: "assistant",
    text: "",
    timestamp: Date.now(),
    modelName: effectiveRequestConfig.model,
    streaming: true,
  };
  const assistantId = await persistOrNull(() =>
    appendMessageNode(
      conversationKey,
      toStoredMessageFromPanelMessage(assistantMessage),
      retryPair.userMessage.messageId,
    ),
  );
  if (!assistantId) {
    setStatusSafely(i18n.operationFailed("persist"), "error");
    return;
  }
  assistantMessage.messageId = assistantId;
  assistantMessage.parentMessageId = retryPair.userMessage.messageId;
  trackAssistant(assistantMessage);
  await persistOrNull(() =>
    reloadActiveConversationPath(item, {
      forceContextRestore: true,
      key: conversationKey,
    }),
  );
  refreshChatSafely();
  let streamedAnswer = "";

  const settle = () =>
    settleAssistantTurn(
      item,
      conversationKey,
      assistantMessage,
      refreshChatSafely,
      citationsEnabled,
      true,
    );

  try {
    const inReader = (body as HTMLElement).dataset?.tabType === "reader";
    const {
      systemPrompt,
      combinedContext,
      llmHistory,
      citations,
      documentCoverage,
      webSources,
      useNativeWebSearch,
      prepareWebFallback,
    } = await prepareChatRequest({
      citationsEnabled,
      item,
      question,
      mentions: retryPair.userMessage.contextRefs?.mentions,
      webQuery: retryPair.userMessage.text,
      imageCount: Math.min(
        MAX_SELECTED_IMAGES,
        screenshotImages.length + generatedImageContext.length,
      ),
      fileCount: fileAttachments.length,
      attachments: retryPair.userMessage.attachments,
      paperContexts,
      apiBase: effectiveRequestConfig.apiBase,
      apiKey: effectiveRequestConfig.apiKey,
      conversationKey,
      setStatusSafely,
      model: effectiveRequestConfig.model,
      advanced: effectiveRequestConfig.advanced,
      historyForLLM,
      inReader,
      signal: requestAbortController.signal,
    });
    assistantMessage.contextRefs = {
      citations,
      documentCoverage,
      summaryCheckpoint: summaryCheckpointCache.get(conversationKey),
      ...(webSources.length ? { webSources } : {}),
    };
    refreshChatSafely();
    if (isPanelRequestCancelled(body, thisRequestId)) {
      assistantMessage.text = `*(${i18n.cancelled})*`;
      await settle();
      setStatusSafely(i18n.cancelled, "ready");
      return;
    }

    const panelAbortController = requestAbortController;

    // Incremental DOM update: find the skeleton bubble that refreshChat
    // created and patch it in place instead of re-rendering the whole chat.
    const retryAutoScroller = createStreamingAutoScroller(
      ui.chatBox as HTMLDivElement | null,
      suspendScrollUpdates,
      resumeScrollUpdates,
    );
    const queueRetryPatch = createQueuedStreamingPatch(() => {
      retryAutoScroller.patchAndScroll(() => {
        patchStreamingBubble(
          findAssistantBubbleByMessageId(
            ui.chatBox as HTMLDivElement | null,
            assistantMessage.messageId,
          ),
          assistantMessage.text,
          assistantMessage.contextRefs?.citations,
        );
      });
    });

    const requestImages = [...generatedImageContext, ...screenshotImages].slice(
      -MAX_SELECTED_IMAGES,
    );

    let answer = "";
    try {
      answer = await streamChatWithWebFallback({
        systemPrompt,
        citationsEnabled,
        question,
        combinedContext,
        llmHistory,
        signal: panelAbortController?.signal,
        images: requestImages,
        attachments: fileAttachments,
        model: effectiveRequestConfig.model,
        apiBase: effectiveRequestConfig.apiBase,
        apiKey: effectiveRequestConfig.apiKey,
        temperature: effectiveRequestConfig.advanced?.temperature,
        maxTokens: effectiveRequestConfig.advanced?.maxTokens,
        reasoningEffort: effectiveRequestConfig.reasoningEffort,
        useNativeWebSearch,
        prepareWebFallback,
        assistantMessage,
        setStatusSafely,
        onDelta: (delta) => {
          streamedAnswer += sanitizeText(delta);
          assistantMessage.text = streamedAnswer;
          queueRetryPatch();
        },
      });
    } finally {
      queueRetryPatch.cancel();
    }

    if (
      isPanelRequestCancelled(body, thisRequestId) ||
      Boolean(panelAbortController?.signal.aborted)
    ) {
      // Keep whatever the LLM has already generated
      finalizeStreamingBubble(
        findAssistantBubbleByMessageId(
          ui.chatBox as HTMLDivElement | null,
          assistantMessage.messageId,
        ),
      );
      assistantMessage.text = streamedAnswer || assistantMessage.text;
      assistantMessage.timestamp = Date.now();
      assistantMessage.modelName = effectiveRequestConfig.model;
      await settle();
      setStatusSafely(i18n.statusReady, "ready");
      return;
    }

    finalizeStreamingBubble(
      findAssistantBubbleByMessageId(
        ui.chatBox as HTMLDivElement | null,
        assistantMessage.messageId,
      ),
    );
    assistantMessage.text = sanitizeText(answer) || streamedAnswer;
    assistantMessage.timestamp = Date.now();
    assistantMessage.modelName = effectiveRequestConfig.model;
    await settle();

    setStatusSafely(i18n.statusReady, "ready");
    await autoCaptureRequestMemories({
      item,
      conversationKey,
      userMessageText: retryPair.userMessage.text,
    });
    scheduleChatTitle(
      body,
      conversationKey,
      historyForLLM.find((m) => m.role === "user") || retryPair.userMessage,
      assistantMessage,
      effectiveRequestConfig,
    );
  } catch (err) {
    const isCancelled =
      isPanelRequestCancelled(body, thisRequestId) ||
      Boolean(getPanelAbortController(body)?.signal.aborted) ||
      (err as { name?: string }).name === "AbortError";
    if (isCancelled) {
      if (assistantMessage.text)
        assistantMessage.contextRefs = {
          ...assistantMessage.contextRefs,
          streamIssue: "cancelled",
        };
      if (assistantMessage.text) {
        assistantMessage.timestamp = Date.now();
        assistantMessage.modelName = effectiveRequestConfig.model;
      } else {
        assistantMessage.text = `*(${i18n.cancelled})*`;
      }
      await settle();
      setStatusSafely(i18n.statusReady, "ready");
      return;
    }

    const errMsg = (err as Error).message || "Error";
    const retryHint = resolveMultimodalRetryHint(
      errMsg,
      screenshotImages.length,
    );
    if (assistantMessage.text.trim()) {
      assistantMessage.contextRefs = {
        ...assistantMessage.contextRefs,
        streamIssue: "interrupted",
      };
    } else
      assistantMessage.text = i18n.operationFailed(`${errMsg}${retryHint}`);
    await settle();
    setStatusSafely(
      `Retry failed: ${`${errMsg}${retryHint}`.slice(0, 48)}`,
      "error",
    );
  }
}

export const sendQuestion = panelChatRequest(
  "preparingRequest",
  undefined,
  runSendQuestion,
);

async function runSendQuestion(
  {
    conversationKey,
    ui,
    thisRequestId,
    requestAbortController,
    trackAssistant,
  }: PanelChatRequest,
  body: Element,
  item: Zotero.Item,
  question: string,
  images?: string[],
  model?: string,
  apiBase?: string,
  apiKey?: string,
  advanced?: AdvancedModelParams,
  displayQuestion?: string,
  selectedTexts?: string[],
  selectedTextSources?: SelectedTextSource[],
  selectedTextPaperContexts?: (PaperContextRef | undefined)[],
  paperContexts?: PaperContextRef[],
  attachments?: ChatAttachment[],
  mentions?: MentionSnapshot[],
  citationMode?: Promise<boolean>,
) {
  const citationsEnabled = await (citationMode ??
    getConversationCitationsEnabled(conversationKey));
  const i18n = getPanelI18n();

  try {
    await ensureConversationLoaded(item, conversationKey);
    if (!loadedConversationKeys.has(conversationKey)) {
      refreshChat(body, item);
      return;
    }
    throwIfRequestAborted(requestAbortController.signal);
  } catch (err) {
    if ((err as { name?: string }).name === "AbortError") return;
    throw err;
  }
  const { refreshChatSafely, setStatusSafely } = createPanelUpdateHelpers(
    body,
    item,
    conversationKey,
    ui,
  );

  // Add user message with attached selected text / screenshots metadata
  if (!chatHistory.has(conversationKey)) {
    chatHistory.set(conversationKey, []);
  }
  const history = chatHistory.get(conversationKey)!;
  // null means "new root". When the last message exists but has no id (an
  // earlier persist failed) the parent is merely unknown: pass undefined so
  // the store appends to the current leaf instead of starting a new root,
  // which would hide the rest of the conversation after a reload.
  const parentMessageId = history.length
    ? history[history.length - 1]?.messageId
    : null;
  const historyForLLM = history.slice();
  const generatedImageContext = collectRecentGeneratedImageDataUrls(history);
  const requestedFiles = attachments;

  let effectiveRequestConfig: EffectiveRequestConfig;
  try {
    effectiveRequestConfig = resolveEffectiveRequestConfig({
      item,
      model,
      apiBase,
      apiKey,
      advanced,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    setStatusSafely(errMsg, "error");
    return;
  }
  if (
    requestedFiles?.some(
      (a) => !a.textContent?.trim() && a.category !== "image",
    )
  ) {
    try {
      attachments = await prepareChatAttachments(
        requestedFiles,
        effectiveRequestConfig.apiBase,
      );
      const recovered = attachments.filter(
        (a, i) => a.textContent && !requestedFiles[i].textContent?.trim(),
      );
      if (recovered.length)
        question = buildModelPromptWithFileContext(question, recovered);
      if (requestAbortController.signal.aborted) return;
    } catch (error) {
      setStatusSafely(String(error), "error");
      return;
    }
  }
  const requestFileAttachments = normalizeModelFileAttachments(attachments);
  const shownQuestion = displayQuestion || question;
  const selectedTextsForMessage = normalizeSelectedTexts(selectedTexts);
  const selectedTextSourcesForMessage = normalizeSelectedTextSources(
    selectedTextSources,
    selectedTextsForMessage.length,
  );
  const selectedTextPaperContextsForMessage =
    normalizeSelectedTextPaperContextsByIndex(
      selectedTextPaperContexts,
      selectedTextsForMessage.length,
    );
  const selectedTextForMessage = selectedTextsForMessage[0] || "";
  const paperContextsForMessage = normalizePaperContexts(paperContexts);
  const screenshotImagesForMessage = Array.isArray(images)
    ? images
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .slice(0, MAX_SELECTED_IMAGES)
    : [];
  const imageCount = screenshotImagesForMessage.length;
  const userMessageText = shownQuestion;
  const userMessage: Message = {
    role: "user",
    text: userMessageText,
    timestamp: Date.now(),
    selectedText: selectedTextForMessage || undefined,
    selectedTextExpanded: false,
    selectedTexts: selectedTextsForMessage.length
      ? selectedTextsForMessage
      : undefined,
    selectedTextSources: selectedTextSourcesForMessage.length
      ? selectedTextSourcesForMessage
      : undefined,
    selectedTextPaperContexts: selectedTextPaperContextsForMessage.some(
      (entry) => Boolean(entry),
    )
      ? selectedTextPaperContextsForMessage
      : undefined,
    selectedTextExpandedIndex: -1,
    paperContexts: paperContextsForMessage.length
      ? paperContextsForMessage
      : undefined,
    paperContextsExpanded: false,
    screenshotImages: screenshotImagesForMessage.length
      ? screenshotImagesForMessage
      : undefined,
    screenshotExpanded: false,
    screenshotActiveIndex: 0,
    attachments: attachments?.length ? attachments : undefined,
    contextRefs: {
      ...buildContextRefsSnapshot(conversationKey),
      ...(mentions?.length ? { mentions } : {}),
    },
  };
  history.push(userMessage);
  const userMessageId = await persistConversationMessage(
    conversationKey,
    {
      role: "user",
      text: userMessage.text,
      timestamp: userMessage.timestamp,
      selectedText: userMessage.selectedText,
      selectedTexts: userMessage.selectedTexts,
      selectedTextSources: userMessage.selectedTextSources,
      selectedTextPaperContexts: userMessage.selectedTextPaperContexts,
      paperContexts: userMessage.paperContexts,
      screenshotImages: userMessage.screenshotImages,
      attachments: userMessage.attachments,
      contextRefs: userMessage.contextRefs as ContextRefsJson | undefined,
    },
    parentMessageId,
  );
  if (userMessageId) {
    userMessage.messageId = userMessageId;
    userMessage.parentMessageId = parentMessageId ?? null;
  }

  const assistantMessage: Message = {
    role: "assistant",
    text: "",
    timestamp: Date.now(),
    modelName: effectiveRequestConfig.model,
    streaming: true,
  };
  history.push(assistantMessage);
  // Without a persisted user message there is no parent to attach to;
  // persisting the answer as a root would orphan the whole conversation.
  const assistantParentId = userMessageId || userMessage.messageId || 0;
  const assistantMessageId = assistantParentId
    ? await persistConversationMessage(
        conversationKey,
        {
          role: "assistant",
          text: assistantMessage.text,
          timestamp: assistantMessage.timestamp,
          modelName: assistantMessage.modelName,
        },
        assistantParentId,
      )
    : 0;
  if (assistantMessageId) {
    assistantMessage.messageId = assistantMessageId;
    assistantMessage.parentMessageId =
      userMessageId || userMessage.messageId || null;
  }
  trackAssistant(assistantMessage);
  refreshChatSafely(userMessage.messageId);

  const settle = () =>
    settleAssistantTurn(
      item,
      conversationKey,
      assistantMessage,
      refreshChatSafely,
      citationsEnabled,
    );

  const markCancelled = async () => {
    if (assistantMessage.text)
      assistantMessage.contextRefs = {
        ...assistantMessage.contextRefs,
        streamIssue: "cancelled",
      };
    // Keep partial output (or the placeholder for editing/retrying).
    if (!assistantMessage.text) assistantMessage.text = `*(${i18n.cancelled})*`;
    await settle();
    setStatusSafely(i18n.statusReady, "ready");
  };

  try {
    const inReader = (body as HTMLElement).dataset?.tabType === "reader";
    const {
      systemPrompt,
      combinedContext,
      llmHistory,
      citations,
      documentCoverage,
      webSources,
      useNativeWebSearch,
      prepareWebFallback,
    } = await prepareChatRequest({
      citationsEnabled,
      item,
      question,
      mentions,
      webQuery:
        displayQuestion ??
        (selectedTexts?.length || attachments?.length ? "" : question),
      imageCount: Math.min(
        MAX_SELECTED_IMAGES,
        imageCount + generatedImageContext.length,
      ),
      fileCount: requestFileAttachments.length,
      attachments,
      paperContexts: paperContextsForMessage,
      apiBase: effectiveRequestConfig.apiBase,
      apiKey: effectiveRequestConfig.apiKey,
      conversationKey,
      setStatusSafely,
      model: effectiveRequestConfig.model,
      advanced: effectiveRequestConfig.advanced,
      historyForLLM,
      inReader,
      signal: requestAbortController.signal,
    });
    assistantMessage.contextRefs = {
      citations,
      documentCoverage,
      summaryCheckpoint: summaryCheckpointCache.get(conversationKey),
      ...(webSources.length ? { webSources } : {}),
    };
    refreshChatSafely();
    const refreshedContextRefs = {
      ...buildContextRefsSnapshot(conversationKey),
      mentions: userMessage.contextRefs?.mentions,
    };
    userMessage.contextRefs = refreshedContextRefs;
    if (userMessage.messageId) {
      await updateMessageNode(conversationKey, userMessage.messageId, {
        contextRefs: refreshedContextRefs,
      });
    }

    if (isPanelRequestCancelled(body, thisRequestId)) {
      await markCancelled();
      return;
    }
    const panelAbortController = requestAbortController;
    // Incremental DOM update: patch the concrete assistant node if it is
    // currently visible. Variant switches can hide it while streaming.
    const sendAutoScroller = createStreamingAutoScroller(
      ui.chatBox as HTMLDivElement | null,
      suspendScrollUpdates,
      resumeScrollUpdates,
    );
    const queueStreamingPatch = createQueuedStreamingPatch(() => {
      sendAutoScroller.patchAndScroll(() => {
        patchStreamingBubble(
          findAssistantBubbleByMessageId(
            ui.chatBox as HTMLDivElement | null,
            assistantMessage.messageId,
          ),
          assistantMessage.text,
          assistantMessage.contextRefs?.citations,
        );
      });
    });

    const requestImages = [
      ...generatedImageContext,
      ...screenshotImagesForMessage,
    ].slice(-MAX_SELECTED_IMAGES);

    let answer = "";
    try {
      answer = await streamChatWithWebFallback({
        systemPrompt,
        citationsEnabled,
        question,
        combinedContext,
        llmHistory,
        signal: panelAbortController?.signal,
        images: requestImages,
        attachments: requestFileAttachments,
        model: effectiveRequestConfig.model,
        apiBase: effectiveRequestConfig.apiBase,
        apiKey: effectiveRequestConfig.apiKey,
        temperature: effectiveRequestConfig.advanced?.temperature,
        maxTokens: effectiveRequestConfig.advanced?.maxTokens,
        reasoningEffort: effectiveRequestConfig.reasoningEffort,
        useNativeWebSearch,
        prepareWebFallback,
        assistantMessage,
        setStatusSafely,
        onDelta: (delta) => {
          assistantMessage.text += sanitizeText(delta);
          queueStreamingPatch();
        },
      });
    } finally {
      queueStreamingPatch.cancel();
    }

    if (
      isPanelRequestCancelled(body, thisRequestId) ||
      Boolean(panelAbortController?.signal.aborted)
    ) {
      await markCancelled();
      return;
    }

    finalizeStreamingBubble(
      findAssistantBubbleByMessageId(
        ui.chatBox as HTMLDivElement | null,
        assistantMessage.messageId,
      ),
    );
    assistantMessage.text = sanitizeText(answer) || assistantMessage.text;
    await settle();

    setStatusSafely(i18n.statusReady, "ready");
    await autoCaptureRequestMemories({
      item,
      conversationKey,
      userMessageText: userMessage.text,
    });
    scheduleChatTitle(
      body,
      conversationKey,
      historyForLLM.find((m) => m.role === "user") || userMessage,
      assistantMessage,
      effectiveRequestConfig,
    );
  } catch (err) {
    const isCancelled =
      isPanelRequestCancelled(body, thisRequestId) ||
      Boolean(getPanelAbortController(body)?.signal.aborted) ||
      (err as { name?: string }).name === "AbortError";
    if (isCancelled) {
      if (assistantMessage.text)
        assistantMessage.contextRefs = {
          ...assistantMessage.contextRefs,
          streamIssue: "cancelled",
        };
      await markCancelled();
      return;
    }

    const errMsg = (err as Error).message || "Error";
    const retryHint = resolveMultimodalRetryHint(errMsg, imageCount);
    if (assistantMessage.text.trim()) {
      assistantMessage.contextRefs = {
        ...assistantMessage.contextRefs,
        streamIssue: "interrupted",
      };
    } else
      assistantMessage.text = i18n.operationFailed(`${errMsg}${retryHint}`);
    await settle();

    setStatusSafely(
      i18n.operationFailed(`${errMsg}${retryHint}`.slice(0, 40)),
      "error",
    );
  }
}

export function refreshChat(body: Element, item?: Zotero.Item | null) {
  const chatBox = body.querySelector("#llm-chat-box") as HTMLDivElement | null;
  if (!chatBox) return;
  const doc = body.ownerDocument!;
  const contextPopoverRoot =
    body instanceof (doc.defaultView?.HTMLElement || HTMLElement) &&
    (body as HTMLElement).id === "llm-main"
      ? (body as HTMLElement)
      : ((body.querySelector("#llm-main") as HTMLElement | null) ?? body);
  const i18n = getPanelI18n();
  const bubbleLanguage = getUiLanguageOption(getPanelLang());
  setPromptMenuTarget(null);
  closeActiveUserContextPopover();
  chatCardRenderAbortControllers.get(chatBox)?.abort();
  const AbortCtor = getAbortController();
  const cardRenderAbort = new AbortCtor();
  chatCardRenderAbortControllers.set(chatBox, cardRenderAbort);
  const webSettingsForView = getWebAccessSettings();
  const openExternalWebUrl = (url: string) => {
    if (!/^(https?|mailto|zotero):/i.test(url)) return;
    try {
      (Zotero as unknown as { launchURL?: (u: string) => void }).launchURL?.(
        url,
      );
    } catch (err) {
      ztoolkit.log("LLM: failed to open link", err);
    }
  };
  const linkCardLabels: LinkCardViewLabels = {
    sourcesTitle: i18n.webSourcesTitle,
    expandAll: i18n.webSourcesExpandAll,
    collapse: i18n.webSourcesCollapse,
    preview: i18n.webCardPreview,
    copyLink: i18n.webCardCopyLink,
    copied: i18n.copied,
    openInBrowser: i18n.webCardOpenInBrowser,
    switchToLink: i18n.webCardSwitchToLink,
    switchToCard: i18n.webCardSwitchToCard,
    loginRequiredHint: i18n.webCardLoginHint,
  };
  const showLinkCardPreviewPopover = (
    card: LinkCardMetadata,
    anchor: HTMLElement,
  ) => {
    const popover = doc.createElement("div") as HTMLDivElement;
    popover.className = "llm-user-context-popover llm-link-preview-popover";
    popover.dataset.preferredWidth = "380";

    const titleEl = doc.createElement("div") as HTMLDivElement;
    titleEl.className = "llm-link-preview-title";
    titleEl.textContent = card.title || card.domain;
    popover.appendChild(titleEl);

    const metaParts = [
      card.badge,
      card.authors,
      card.venue,
      card.year,
      card.domain,
    ].filter(Boolean);
    if (metaParts.length) {
      const metaEl = doc.createElement("div") as HTMLDivElement;
      metaEl.className = "llm-link-preview-meta";
      metaEl.textContent = [...new Set(metaParts)].join(" · ");
      popover.appendChild(metaEl);
    }

    const bodyText = (card.excerpt || card.description || "").trim();
    if (bodyText) {
      const excerptEl = doc.createElement("div") as HTMLDivElement;
      excerptEl.className = "llm-link-preview-excerpt";
      excerptEl.textContent = bodyText;
      popover.appendChild(excerptEl);
    }

    const footerEl = doc.createElement("div") as HTMLDivElement;
    footerEl.className = "llm-link-preview-footer";
    const openBtn = doc.createElement("button") as HTMLButtonElement;
    openBtn.type = "button";
    openBtn.className = "llm-link-preview-open-btn";
    openBtn.textContent = i18n.webCardOpenInBrowser;
    openBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeActiveUserContextPopover();
      openExternalWebUrl(card.url);
    });
    footerEl.appendChild(openBtn);
    popover.appendChild(footerEl);

    contextPopoverRoot.appendChild(popover);
    openUserContextPopover({
      body: chatBox,
      chatBox,
      anchor,
      popover,
      display: "block",
      close: () => {
        popover.remove();
      },
    });
  };
  const linkCardHandlers: LinkCardInteractionHandlers = {
    onOpenUrl: openExternalWebUrl,
    onCopyUrl: (url) => copyTextToClipboard(body, url),
    onPreviewCard: showLinkCardPreviewPopover,
  };
  const persistResolvedMessageCards = (
    targetMsg: Message,
    cards: LinkCardMetadata[],
  ) => {
    targetMsg.contextRefs = {
      ...targetMsg.contextRefs,
      linkCards: cards,
    };
    if (targetMsg.messageId) {
      void updateMessageNode(conversationKey, targetMsg.messageId, {
        contextRefs: targetMsg.contextRefs as ContextRefsJson,
      }).catch((err) => {
        ztoolkit.log("LLM: Failed to persist link card cache", err);
      });
    }
  };
  body
    .querySelectorAll(".llm-user-context-popover, .llm-history-context-popover")
    .forEach((popover: Element) => popover.remove());

  if (!item) {
    chatBox.innerHTML = `
        <div class="llm-welcome">
          <div class="llm-welcome-icon">AIdea</div>
        <div class="llm-welcome-text">${i18n.statusSelectItem}</div>
        </div>
      `;
    return;
  }

  const conversationKey = getConversationKey(item, body);
  if (historyLoadFailures.has(conversationKey)) {
    const warning = doc.createElement("div");
    warning.className = "llm-welcome";
    const retry = doc.createElement("button");
    retry.textContent =
      "History unavailable. Retry / 历史记录读取失败，点击重试";
    retry.addEventListener("click", async () => {
      retry.disabled = true;
      await ensureConversationLoaded(item, conversationKey);
      if (getConversationKey(item, body) === conversationKey)
        refreshChat(body, item);
    });
    warning.append(retry);
    chatBox.replaceChildren(warning);
    return;
  }
  const isGlobalConversation = isGlobalChatKey(conversationKey);
  const mutateChatWithScrollGuard = (fn: () => void) => {
    withScrollGuard(chatBox, conversationKey, fn);
  };
  const hasExistingRenderedContent = chatBox.childElementCount > 0;
  const cachedSnapshot = getChatScrollSnapshot(conversationKey);
  const baselineSnapshot =
    !hasExistingRenderedContent && cachedSnapshot
      ? cachedSnapshot
      : buildChatScrollSnapshot(chatBox);
  const history = chatHistory.get(conversationKey) || [];

  if (history.length === 0) {
    chatBox.innerHTML = `
      <div class="llm-welcome">
        <div class="llm-welcome-icon">AIdea</div>
      </div>
    `;
    return;
  }

  chatBox.innerHTML = "";

  const latestRetryPair = findLatestRetryPair(history);
  const latestAssistantIndex = latestRetryPair
    ? latestRetryPair.userIndex + 1
    : -1;
  const hasStreamingMessage = history.some((entry) => Boolean(entry.streaming));

  for (const [index, msg] of history.entries()) {
    const isUser = msg.role === "user";
    const canShowEditUserMessage = Boolean(
      isUser && item && Number.isFinite(msg.messageId),
    );
    const canEditUserMessage = Boolean(
      canShowEditUserMessage && !hasStreamingMessage,
    );
    let hasUserContext = false;
    const wrapper = doc.createElement("div") as HTMLDivElement;
    wrapper.className = `llm-message-wrapper ${isUser ? "user" : "assistant"}`;
    if (Number.isFinite(msg.messageId)) {
      wrapper.dataset.messageId = String(msg.messageId);
    }

    const bubble = doc.createElement("div") as HTMLDivElement;
    bubble.className = `llm-bubble ${isUser ? "user" : "assistant"}`;
    if (!isUser && msg.streaming) {
      // Mark the empty skeleton as streaming before the first delta arrives.
      // Late queued patches are still rejected after finalization removes it.
      bubble.classList.add("streaming");
    }
    bubble.lang = bubbleLanguage.htmlLang;
    bubble.dir = bubbleLanguage.dir === "rtl" ? "rtl" : "auto";

    if (isUser) {
      const contextBadgesRow = doc.createElement("div") as HTMLDivElement;
      contextBadgesRow.className =
        "llm-context-previews llm-user-context-badges llm-history-context-previews";
      let hasContextBadge = false;

      const screenshotImages = Array.isArray(msg.screenshotImages)
        ? msg.screenshotImages.filter((entry) => Boolean(entry))
        : [];
      let selectedTextExpanded: HTMLDivElement | null = null;
      let screenshotExpanded: HTMLDivElement | null = null;
      let papersExpanded: HTMLDivElement | null = null;
      let filesExpanded: HTMLDivElement | null = null;
      const selectedTexts = getMessageSelectedTexts(msg);
      const selectedTextSources = normalizeSelectedTextSources(
        msg.selectedTextSources,
        selectedTexts.length,
      );
      const selectedTextPaperContexts =
        normalizeSelectedTextPaperContextsByIndex(
          msg.selectedTextPaperContexts,
          selectedTexts.length,
        );
      const hasScreenshotContext = screenshotImages.length > 0;
      const hasSelectedTextContext = selectedTexts.length > 0;
      hasUserContext = hasScreenshotContext || hasSelectedTextContext;
      if (hasSelectedTextContext) {
        const selectedChip = doc.createElement("div") as HTMLDivElement;
        selectedChip.className =
          "llm-selected-context llm-selected-context-summary llm-history-context-chip";
        selectedChip.dataset.contextSummary = "selected-text";

        const selectedHeader = doc.createElement("div") as HTMLDivElement;
        selectedHeader.className =
          "llm-image-preview-header llm-selected-context-header";

        const selectedTrigger = doc.createElement(
          "button",
        ) as HTMLButtonElement;
        selectedTrigger.type = "button";
        selectedTrigger.className =
          "llm-image-preview-meta llm-selected-context-meta llm-selected-context-summary-toggle llm-history-context-trigger";
        selectedTrigger.textContent =
          selectedTexts.length > 1
            ? `Text Context (${selectedTexts.length})`
            : "Text Context";
        selectedTrigger.title = selectedTexts.join("\n");
        selectedHeader.appendChild(selectedTrigger);
        selectedChip.appendChild(selectedHeader);

        const selectedExpandedEl = doc.createElement("div") as HTMLDivElement;
        selectedExpandedEl.className =
          "llm-image-preview-expanded llm-selected-context-expanded llm-selected-context-group-expanded llm-user-context-popover llm-history-context-popover llm-history-selected-text-popover";
        selectedTextExpanded = selectedExpandedEl;

        const detailList = doc.createElement("div") as HTMLDivElement;
        detailList.className =
          "llm-selected-context-detail-list llm-history-selected-text-detail-list";

        selectedTexts.forEach((selectedText, contextIndex) => {
          const selectedSource = selectedTextSources[contextIndex] || "pdf";
          const selectedTextPaperContext =
            selectedTextPaperContexts[contextIndex];
          const selectedTextPaperLabel =
            isGlobalConversation &&
            selectedSource === "pdf" &&
            selectedTextPaperContext
              ? formatPaperCitationLabel(selectedTextPaperContext)
              : "";
          const contextLabel =
            selectedTextPaperLabel ||
            (contextIndex > 0
              ? `Text Context (${contextIndex + 1})`
              : "Text Context");

          const row = doc.createElement("div") as HTMLDivElement;
          row.className =
            "llm-selected-context-detail-item llm-history-selected-text-detail-item llm-history-readonly-context-row";
          row.dataset.contextSource = selectedSource;

          const indexPill = doc.createElement("span") as HTMLSpanElement;
          indexPill.className = "llm-context-detail-index";
          indexPill.textContent = `${contextIndex + 1}`;

          const textWrap = doc.createElement("div") as HTMLDivElement;
          textWrap.className = "llm-selected-context-detail-text";

          const label = doc.createElement("span") as HTMLSpanElement;
          label.className = "llm-selected-context-detail-label";
          label.textContent = contextLabel;
          label.title = contextLabel;

          const text = doc.createElement("div") as HTMLDivElement;
          text.className = "llm-selected-context-detail-body";
          text.textContent = selectedText;
          text.title = selectedText;

          const removePlaceholder = createReadonlyContextRemovePlaceholder(doc);
          textWrap.append(label, text);
          row.append(indexPill, textWrap, removePlaceholder);
          detailList.appendChild(row);
        });

        selectedExpandedEl.appendChild(detailList);

        const applySelectedTextState = () => {
          const expanded = Boolean(msg.selectedTextExpanded);
          selectedChip.classList.toggle("expanded", expanded);
          selectedChip.classList.toggle("collapsed", !expanded);
          selectedTrigger.classList.toggle("expanded", expanded);
          selectedTrigger.setAttribute(
            "aria-expanded",
            expanded ? "true" : "false",
          );
          selectedExpandedEl.hidden = !expanded;
          selectedExpandedEl.classList.toggle(
            "llm-history-context-popover-open",
            expanded,
          );
          selectedExpandedEl.style.display = expanded ? "grid" : "none";
          if (expanded) {
            positionUserContextPopover(
              chatBox,
              selectedTrigger,
              selectedExpandedEl,
              "grid",
            );
          }
          selectedTrigger.title = expanded
            ? "Collapse Text Context"
            : "Expand Text Context";
        };
        const toggleSelectedTextExpanded = () => {
          mutateChatWithScrollGuard(() => {
            const nextExpanded = !msg.selectedTextExpanded;
            if (!nextExpanded) {
              closeActiveUserContextPopover();
              msg.selectedTextExpanded = false;
              applySelectedTextState();
              return;
            }
            closeActiveUserContextPopover();
            msg.selectedTextExpanded = true;
            applySelectedTextState();
            openUserContextPopover({
              body: chatBox,
              chatBox,
              anchor: selectedTrigger,
              popover: selectedExpandedEl,
              display: "grid",
              close: () => {
                msg.selectedTextExpanded = false;
                applySelectedTextState();
              },
            });
          });
        };
        applySelectedTextState();
        selectedTrigger.addEventListener("mousedown", (e: Event) => {
          const mouse = e as MouseEvent;
          if (mouse.button !== 0) return;
          mouse.preventDefault();
          mouse.stopPropagation();
          toggleSelectedTextExpanded();
        });
        selectedTrigger.addEventListener("click", (e: Event) => {
          e.preventDefault();
          e.stopPropagation();
        });
        selectedTrigger.addEventListener("keydown", (e: KeyboardEvent) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          e.stopPropagation();
          toggleSelectedTextExpanded();
        });

        contextBadgesRow.appendChild(selectedChip);
        hasContextBadge = true;
      }
      if (hasScreenshotContext) {
        const screenshotChip = doc.createElement("div") as HTMLDivElement;
        screenshotChip.className =
          "llm-image-preview llm-image-preview-large-thumbs llm-history-context-chip";

        const screenshotHeader = doc.createElement("div") as HTMLDivElement;
        screenshotHeader.className = "llm-image-preview-header";

        const screenshotTrigger = doc.createElement(
          "button",
        ) as HTMLButtonElement;
        screenshotTrigger.type = "button";
        screenshotTrigger.className =
          "llm-image-preview-meta llm-history-context-trigger";
        screenshotTrigger.textContent = i18n.figureCount(
          screenshotImages.length,
          MAX_SELECTED_IMAGES,
        );
        screenshotHeader.appendChild(screenshotTrigger);
        screenshotChip.appendChild(screenshotHeader);

        const screenshotExpandedEl = doc.createElement("div") as HTMLDivElement;
        screenshotExpandedEl.className =
          "llm-image-preview-expanded llm-user-context-popover llm-history-context-popover llm-history-screenshots-popover";
        screenshotExpandedEl.dataset.preferredWidth = `${screenshotImages.length * 210 + 24}`;
        screenshotExpanded = screenshotExpandedEl;

        const screenshotGrid = doc.createElement("div") as HTMLDivElement;
        screenshotGrid.className =
          "llm-image-preview-strip llm-history-screenshots-grid";

        screenshotImages.forEach((imageUrl, index) => {
          const imageItem = doc.createElement("div") as HTMLDivElement;
          imageItem.className = "llm-preview-item";
          imageItem.title = i18n.screenshotNth(index + 1);

          const imageFrame = doc.createElement("div") as HTMLDivElement;
          imageFrame.className = "llm-preview-thumb llm-history-preview-thumb";

          const image = doc.createElement("img") as HTMLImageElement;
          image.className = "llm-preview-img";
          image.src = imageUrl;
          image.alt = i18n.screenshotNth(index + 1);

          const removePlaceholder = createReadonlyContextRemovePlaceholder(doc);
          removePlaceholder.classList.add("llm-preview-remove-one");
          imageFrame.appendChild(image);
          imageItem.append(imageFrame, removePlaceholder);
          screenshotGrid.appendChild(imageItem);
        });

        screenshotExpandedEl.appendChild(screenshotGrid);

        const applyScreenshotState = () => {
          const expanded = Boolean(msg.screenshotExpanded);
          screenshotChip.classList.toggle("expanded", expanded);
          screenshotChip.classList.toggle("collapsed", !expanded);
          screenshotTrigger.classList.toggle("expanded", expanded);
          screenshotTrigger.setAttribute(
            "aria-expanded",
            expanded ? "true" : "false",
          );
          screenshotExpandedEl.hidden = !expanded;
          screenshotExpandedEl.classList.toggle(
            "llm-history-context-popover-open",
            expanded,
          );
          screenshotExpandedEl.style.display = expanded ? "grid" : "none";
          if (expanded) {
            positionUserContextPopover(
              chatBox,
              screenshotTrigger,
              screenshotExpandedEl,
              "grid",
            );
          }
          screenshotTrigger.title = expanded
            ? i18n.collapseFigures
            : i18n.expandFigures;
        };

        const toggleScreenshotsExpanded = () => {
          mutateChatWithScrollGuard(() => {
            const nextExpanded = !msg.screenshotExpanded;
            if (!nextExpanded) {
              closeActiveUserContextPopover();
              msg.screenshotExpanded = false;
              applyScreenshotState();
              return;
            }
            closeActiveUserContextPopover();
            msg.screenshotExpanded = true;
            applyScreenshotState();
            openUserContextPopover({
              body: chatBox,
              chatBox,
              anchor: screenshotTrigger,
              popover: screenshotExpandedEl,
              display: "grid",
              close: () => {
                msg.screenshotExpanded = false;
                applyScreenshotState();
              },
            });
          });
        };
        applyScreenshotState();
        screenshotTrigger.addEventListener("mousedown", (e: Event) => {
          const mouse = e as MouseEvent;
          if (mouse.button !== 0) return;
          mouse.preventDefault();
          mouse.stopPropagation();
          toggleScreenshotsExpanded();
        });
        screenshotTrigger.addEventListener("click", (e: Event) => {
          e.preventDefault();
          e.stopPropagation();
        });
        screenshotTrigger.addEventListener("keydown", (e: KeyboardEvent) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          e.stopPropagation();
          toggleScreenshotsExpanded();
        });

        contextBadgesRow.appendChild(screenshotChip);
        hasContextBadge = true;
      }

      const paperContexts = getVisibleHistoryPaperContexts(msg);
      hasUserContext = hasUserContext || paperContexts.length > 0;
      if (paperContexts.length) {
        const papersChip = doc.createElement("div") as HTMLDivElement;
        papersChip.className =
          "llm-selected-context llm-paper-context-chip llm-file-chip-inline llm-paper-context-summary llm-history-context-chip";
        papersChip.dataset.category = "pdf";

        const papersHeader = doc.createElement("div") as HTMLDivElement;
        papersHeader.className =
          "llm-image-preview-header llm-selected-context-header llm-paper-context-chip-header";

        const papersTrigger = doc.createElement("button") as HTMLButtonElement;
        papersTrigger.type = "button";
        papersTrigger.className =
          "llm-paper-context-summary-trigger llm-history-context-trigger";
        papersTrigger.title = i18n.expandPapers;

        const papersIcon = doc.createElement("span") as HTMLSpanElement;
        papersIcon.className = "llm-paper-context-summary-icon";
        papersIcon.textContent = "📝";
        papersIcon.setAttribute("aria-hidden", "true");

        const papersLabel = doc.createElement("span") as HTMLSpanElement;
        papersLabel.className = "llm-paper-context-chip-label";
        papersLabel.textContent = i18n.paperCount(
          paperContexts.length,
          MAX_SELECTED_PAPER_CONTEXTS,
        );
        papersLabel.title = paperContexts
          .map((entry) => entry.title)
          .join("\n");
        papersTrigger.append(papersIcon, papersLabel);
        papersHeader.appendChild(papersTrigger);
        papersChip.appendChild(papersHeader);

        const papersExpandedEl = doc.createElement("div") as HTMLDivElement;
        papersExpandedEl.className =
          "llm-image-preview-expanded llm-paper-context-expanded llm-user-context-popover llm-history-context-popover llm-history-papers-popover";
        papersExpanded = papersExpandedEl;
        const papersList = doc.createElement("div") as HTMLDivElement;
        papersList.className = "llm-paper-context-list";
        for (const [paperIndex, paperContext] of paperContexts.entries()) {
          const displayIndex = paperIndex + 1;
          const rowLabel = displayIndex > 1 ? `PDF (${displayIndex})` : "PDF";
          const metaParts = [
            paperContext.firstCreator || "",
            paperContext.year || "",
          ].filter(Boolean);
          const bodyText = metaParts.length
            ? `${paperContext.title} · ${metaParts.join(" · ")}`
            : paperContext.title;

          const paperItem = doc.createElement("div") as HTMLDivElement;
          paperItem.className =
            "llm-paper-context-item llm-paper-context-detail-item llm-selected-context-detail-item llm-history-readonly-context-row";

          const indexPill = doc.createElement("span") as HTMLSpanElement;
          indexPill.className =
            "llm-context-detail-index llm-paper-context-index";
          indexPill.textContent = `${displayIndex}`;

          const textWrap = doc.createElement("div") as HTMLDivElement;
          textWrap.className = "llm-selected-context-detail-text";

          const label = doc.createElement("span") as HTMLSpanElement;
          label.className =
            "llm-paper-context-row-label llm-selected-context-detail-label";
          label.textContent = rowLabel;
          label.title = rowLabel;

          const body = doc.createElement("span") as HTMLSpanElement;
          body.className =
            "llm-paper-context-detail-body llm-selected-context-detail-body";
          body.textContent = bodyText;
          body.title = bodyText;

          const removePlaceholder = createReadonlyContextRemovePlaceholder(doc);
          textWrap.append(label, body);
          paperItem.append(indexPill, textWrap, removePlaceholder);
          papersList.appendChild(paperItem);
        }
        papersExpandedEl.appendChild(papersList);

        const applyPapersState = () => {
          const expanded = Boolean(msg.paperContextsExpanded);
          papersChip.classList.toggle("expanded", expanded);
          papersChip.classList.toggle("collapsed", !expanded);
          papersTrigger.classList.toggle("expanded", expanded);
          papersTrigger.setAttribute(
            "aria-expanded",
            expanded ? "true" : "false",
          );
          papersExpandedEl.hidden = !expanded;
          papersExpandedEl.classList.toggle(
            "llm-history-context-popover-open",
            expanded,
          );
          papersExpandedEl.style.display = expanded ? "grid" : "none";
          if (expanded) {
            positionUserContextPopover(
              chatBox,
              papersTrigger,
              papersExpandedEl,
              "grid",
            );
          }
          papersTrigger.title = expanded
            ? i18n.collapsePapers
            : i18n.expandPapers;
        };
        const togglePapersExpanded = () => {
          mutateChatWithScrollGuard(() => {
            const nextExpanded = !msg.paperContextsExpanded;
            if (!nextExpanded) {
              closeActiveUserContextPopover();
              msg.paperContextsExpanded = false;
              applyPapersState();
              return;
            }
            closeActiveUserContextPopover();
            msg.paperContextsExpanded = true;
            applyPapersState();
            openUserContextPopover({
              body: chatBox,
              chatBox,
              anchor: papersTrigger,
              popover: papersExpandedEl,
              display: "grid",
              close: () => {
                msg.paperContextsExpanded = false;
                applyPapersState();
              },
            });
          });
        };
        applyPapersState();
        papersTrigger.addEventListener("mousedown", (e: Event) => {
          const mouse = e as MouseEvent;
          if (mouse.button !== 0) return;
          mouse.preventDefault();
          mouse.stopPropagation();
          togglePapersExpanded();
        });
        papersTrigger.addEventListener("click", (e: Event) => {
          e.preventDefault();
          e.stopPropagation();
        });
        papersTrigger.addEventListener("keydown", (e: KeyboardEvent) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          e.stopPropagation();
          togglePapersExpanded();
        });

        contextBadgesRow.appendChild(papersChip);
        hasContextBadge = true;
      }

      const fileAttachments = Array.isArray(msg.attachments)
        ? msg.attachments.filter(
            (entry) =>
              entry &&
              typeof entry === "object" &&
              entry.category !== "image" &&
              typeof entry.name === "string",
          )
        : [];
      hasUserContext = hasUserContext || fileAttachments.length > 0;
      if (fileAttachments.length) {
        const filesBar = doc.createElement("button") as HTMLButtonElement;
        filesBar.type = "button";
        filesBar.className = "llm-user-files-bar";

        const filesIcon = doc.createElement("span") as HTMLSpanElement;
        filesIcon.className = "llm-user-files-icon";
        filesIcon.setAttribute("aria-hidden", "true");

        const filesLabel = doc.createElement("span") as HTMLSpanElement;
        filesLabel.className = "llm-user-files-label";
        filesLabel.textContent = i18n.fileCount(fileAttachments.length);
        filesLabel.title = fileAttachments.map((f) => f.name).join("\n");

        filesBar.append(filesIcon, filesLabel);

        const filesExpandedEl = doc.createElement("div") as HTMLDivElement;
        filesExpandedEl.className =
          "llm-user-files-expanded llm-user-context-popover";
        filesExpanded = filesExpandedEl;
        const filesList = doc.createElement("div") as HTMLDivElement;
        filesList.className = "llm-user-files-list";

        for (const attachment of fileAttachments) {
          const canOpen = Boolean(toFileUrl(attachment.storedPath));
          const fileItem = doc.createElement(canOpen ? "button" : "div") as
            HTMLButtonElement | HTMLDivElement;
          fileItem.className = "llm-user-files-item";
          if (canOpen) {
            fileItem.classList.add("llm-user-files-item-openable");
            (fileItem as HTMLButtonElement).type = "button";
            (fileItem as HTMLButtonElement).title = i18n.openAttachment(
              attachment.name,
            );
            fileItem.addEventListener("mousedown", (e: Event) => {
              const mouse = e as MouseEvent;
              if (mouse.button !== 0) return;
              mouse.preventDefault();
              mouse.stopPropagation();
              openStoredAttachmentFromMessage(attachment);
            });
            fileItem.addEventListener("click", (e: Event) => {
              e.preventDefault();
              e.stopPropagation();
            });
            fileItem.addEventListener("keydown", (e: KeyboardEvent) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              e.stopPropagation();
              openStoredAttachmentFromMessage(attachment);
            });
          }

          const fileType = doc.createElement("span") as HTMLSpanElement;
          fileType.className = "llm-user-files-item-type";
          fileType.textContent = getAttachmentTypeLabel(attachment);
          fileType.title =
            attachment.mimeType || attachment.category || i18n.fileFallback;
          fileType.setAttribute("data-category", attachment.category || "file");

          const fileInfo = doc.createElement("div") as HTMLDivElement;
          fileInfo.className = "llm-user-files-item-text";

          const fileName = doc.createElement("span") as HTMLSpanElement;
          fileName.className = "llm-user-files-item-name";
          fileName.textContent = attachment.name;
          fileName.title = attachment.name;

          const fileMeta = doc.createElement("span") as HTMLSpanElement;
          fileMeta.className = "llm-user-files-item-meta";
          fileMeta.textContent = `${attachment.mimeType || "application/octet-stream"} | ${(attachment.sizeBytes / 1024 / 1024).toFixed(2)} MB`;

          fileInfo.append(fileName, fileMeta);
          fileItem.append(fileType, fileInfo);
          filesList.appendChild(fileItem);
        }
        filesExpandedEl.appendChild(filesList);

        const applyFilesState = () => {
          const expanded = Boolean(msg.attachmentsExpanded);
          filesBar.classList.toggle("expanded", expanded);
          filesBar.setAttribute("aria-expanded", expanded ? "true" : "false");
          filesExpandedEl.hidden = !expanded;
          filesExpandedEl.style.display = expanded ? "block" : "none";
          if (expanded) {
            positionUserContextPopover(
              chatBox,
              filesBar,
              filesExpandedEl,
              "block",
            );
          }
          filesBar.title = expanded ? i18n.collapseFiles : i18n.expandFiles;
        };
        const toggleFilesExpanded = () => {
          mutateChatWithScrollGuard(() => {
            const nextExpanded = !msg.attachmentsExpanded;
            if (!nextExpanded) {
              closeActiveUserContextPopover();
              msg.attachmentsExpanded = false;
              applyFilesState();
              return;
            }
            closeActiveUserContextPopover();
            msg.attachmentsExpanded = true;
            applyFilesState();
            openUserContextPopover({
              body: chatBox,
              chatBox,
              anchor: filesBar,
              popover: filesExpandedEl,
              display: "block",
              close: () => {
                msg.attachmentsExpanded = false;
                applyFilesState();
              },
            });
          });
        };
        applyFilesState();
        filesBar.addEventListener("mousedown", (e: Event) => {
          const mouse = e as MouseEvent;
          if (mouse.button !== 0) return;
          mouse.preventDefault();
          mouse.stopPropagation();
          toggleFilesExpanded();
        });
        filesBar.addEventListener("click", (e: Event) => {
          e.preventDefault();
          e.stopPropagation();
        });
        filesBar.addEventListener("keydown", (e: KeyboardEvent) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          e.stopPropagation();
          toggleFilesExpanded();
        });

        contextBadgesRow.appendChild(filesBar);
        hasContextBadge = true;
      }

      if (hasContextBadge) {
        wrapper.appendChild(contextBadgesRow);
      }
      if (selectedTextExpanded) {
        contextPopoverRoot.appendChild(selectedTextExpanded);
      }
      if (screenshotExpanded) {
        contextPopoverRoot.appendChild(screenshotExpanded);
      }
      if (papersExpanded) {
        contextPopoverRoot.appendChild(papersExpanded);
      }
      if (filesExpanded) {
        contextPopoverRoot.appendChild(filesExpanded);
      }

      const sanitizedUserText = sanitizeText(msg.text || "");
      const userUrls = renderUserTextWithLinks(
        doc,
        bubble,
        sanitizedUserText,
        openExternalWebUrl,
      );
      for (const source of msg.contextRefs?.mentions || []) {
        const details = doc.createElement("details");
        details.className = "llm-mention-snapshot";
        const summary = doc.createElement("summary");
        summary.textContent = `${source.kind === "chat" ? "💬" : "📝"} ${source.title}`;
        const excerpt = doc.createElement("div");
        excerpt.textContent = source.text;
        const open = doc.createElement("button");
        open.textContent = i18n.openMentionSource;
        open.addEventListener("click", async () => {
          try {
            const { openMention } = await import("./openMention");
            await openMention(source);
          } catch (err) {
            const status = body.querySelector<HTMLElement>("#llm-status");
            if (status) setStatus(status, String(err), "warning");
          }
        });
        details.append(summary, excerpt, open);
        bubble.appendChild(details);
      }
      if (webSettingsForView.linkCardsEnabled && userUrls.length > 0) {
        enhanceBubbleLinkCards({
          doc,
          bubble,
          isUser: true,
          urls: userUrls.map((url) => ({ url })),
          cachedCards: msg.contextRefs?.linkCards,
          labels: linkCardLabels,
          handlers: linkCardHandlers,
          signal: cardRenderAbort.signal,
          onCardsPersisted: (cards) => persistResolvedMessageCards(msg, cards),
        });
      }
      const canOpenLegacyPromptMenu = false;
      if (canOpenLegacyPromptMenu && canEditUserMessage) {
        bubble.addEventListener("contextmenu", (e: Event) => {
          const me = e as MouseEvent;
          me.preventDefault();
          me.stopPropagation();
          if (typeof me.stopImmediatePropagation === "function") {
            me.stopImmediatePropagation();
          }
          const promptMenu = body.querySelector(
            "#llm-prompt-menu",
          ) as HTMLDivElement | null;
          const responseMenu = body.querySelector(
            "#llm-response-menu",
          ) as HTMLDivElement | null;
          const exportMenu = body.querySelector(
            "#llm-export-menu",
          ) as HTMLDivElement | null;
          const retryModelMenu = body.querySelector(
            "#llm-retry-model-menu",
          ) as HTMLDivElement | null;
          if (!promptMenu) return;
          if (responseMenu) responseMenu.style.display = "none";
          if (exportMenu) exportMenu.style.display = "none";
          if (retryModelMenu) {
            retryModelMenu.classList.remove("llm-model-menu-open");
            retryModelMenu.style.display = "none";
          }
          setResponseMenuTarget(null);
          positionMenuAtPointer(body, promptMenu, me.clientX, me.clientY);
        });
      }
    } else {
      bubble.addEventListener("click", (event) => {
        const link = (event.target as Element | null)?.closest("a[href]");
        if (!link) return;
        const href = link.getAttribute("href") || "";
        event.preventDefault();
        event.stopPropagation();
        if (!href.startsWith("aidea-cite:")) {
          // Never let a link from model output navigate the privileged
          // Zotero window; hand web links to the system browser instead.
          if (/^(https?|mailto|zotero):/i.test(href)) {
            try {
              (
                Zotero as unknown as { launchURL?: (url: string) => void }
              ).launchURL?.(href);
            } catch (err) {
              ztoolkit.log("LLM: failed to open link", err);
            }
          }
          return;
        }
        const id = href.slice("aidea-cite:".length);
        const ref = msg.contextRefs?.citations?.find((r) => r.id === id);
        if (ref)
          void navigateCitation(ref).catch((error) => {
            const status = body.querySelector("#llm-status");
            if (status)
              setStatus(status as HTMLElement, String(error), "error");
          });
      });
      const hasModelName = Boolean(msg.modelName?.trim());
      const hasAnswerText = Boolean(msg.text);
      if (hasAnswerText) {
        const safeText = sanitizeText(msg.text);
        const renderAssistantMarkdown = (target: HTMLDivElement) => {
          renderAnswer(target, safeText, msg.contextRefs?.citations);
        };
        if (msg.streaming) {
          const streamingContent = doc.createElement("div") as HTMLDivElement;
          streamingContent.setAttribute("data-streaming-content", "true");
          renderAssistantMarkdown(streamingContent);
          bubble.appendChild(streamingContent);
        } else {
          renderAssistantMarkdown(bubble);
          if (webSettingsForView.linkCardsEnabled) {
            const assistantUrls = (
              Array.from(bubble.querySelectorAll("a[href]")) as Element[]
            )
              .map((a) => ({
                url: a.getAttribute("href") || "",
                fallbackTitle: (a.textContent || "").trim() || undefined,
              }))
              .filter((entry) => /^https?:\/\//i.test(entry.url));
            if (
              assistantUrls.length > 0 ||
              (msg.contextRefs?.webSources?.length || 0) > 0
            ) {
              enhanceBubbleLinkCards({
                doc,
                bubble,
                isUser: false,
                urls: assistantUrls,
                webSources: msg.contextRefs?.webSources,
                cachedCards: msg.contextRefs?.linkCards,
                labels: linkCardLabels,
                handlers: linkCardHandlers,
                signal: cardRenderAbort.signal,
                onCardsPersisted: (cards) =>
                  persistResolvedMessageCards(msg, cards),
              });
            }
          }
        }
        bubble.addEventListener("contextmenu", async (e: Event) => {
          const me = e as MouseEvent;
          me.preventDefault();
          me.stopPropagation();
          if (typeof me.stopImmediatePropagation === "function") {
            me.stopImmediatePropagation();
          }
          const responseMenu = body.querySelector(
            "#llm-response-menu",
          ) as HTMLDivElement | null;
          const exportMenu = body.querySelector(
            "#llm-export-menu",
          ) as HTMLDivElement | null;
          const promptMenu = body.querySelector(
            "#llm-prompt-menu",
          ) as HTMLDivElement | null;
          const retryModelMenu = body.querySelector(
            "#llm-retry-model-menu",
          ) as HTMLDivElement | null;
          if (!responseMenu || !item) return;
          if (exportMenu) exportMenu.style.display = "none";
          if (promptMenu) promptMenu.style.display = "none";
          if (retryModelMenu) {
            retryModelMenu.classList.remove("llm-model-menu-open");
            retryModelMenu.style.display = "none";
          }
          setPromptMenuTarget(null);
          const imageDataUrl = getGeneratedImageDataUrlFromElement(
            me.target as Element | null,
          );
          const exportImageBtn = responseMenu.querySelector(
            "#llm-response-menu-export-image",
          ) as HTMLButtonElement | null;
          if (exportImageBtn) {
            exportImageBtn.style.display = imageDataUrl ? "" : "none";
          }
          // If the user has text selected within this bubble, extract
          // just that portion (with KaTeX math properly handled).
          // Otherwise fall back to the full raw markdown source.
          const selectedText = getSelectedTextWithinBubble(doc, bubble);
          const fullMarkdown = await exportCitationMarkdown(
            sanitizeText(msg.text || "").trim(),
            msg.contextRefs?.citations,
          );
          const contentText = selectedText || fullMarkdown;
          if (!contentText) return;
          setResponseMenuTarget({
            item,
            contentText,
            modelName: msg.modelName?.trim() || "unknown",
            imageDataUrl: imageDataUrl || undefined,
          });
          positionMenuAtPointer(body, responseMenu, me.clientX, me.clientY);
        });
      }

      if (!hasAnswerText) {
        if (msg.streaming) {
          // Skeleton loading animation: 3 shimmer bars
          const skeleton = doc.createElement("div") as HTMLDivElement;
          skeleton.className = "llm-streaming-skeleton";
          for (let i = 0; i < 3; i++) {
            const bar = doc.createElement("div") as HTMLDivElement;
            bar.className = "llm-skeleton-bar";
            skeleton.appendChild(bar);
          }
          bubble.appendChild(skeleton);
        } else {
          bubble.textContent = i18n.noResponse;
        }
      }

      if (hasModelName) {
        const modelName = doc.createElement("div") as HTMLDivElement;
        modelName.className = "llm-model-name";
        modelName.textContent = msg.modelName?.trim() || "";
        bubble.insertBefore(modelName, bubble.firstChild);
      }
    }

    if (!isUser && !msg.streaming) {
      const zh = getPanelLang().startsWith("zh");
      const addMessageNote = (text: string) => {
        const el = doc.createElement("div");
        el.style.cssText =
          "font-size:0.92em;line-height:1.55;margin-block:6px;padding:3px 8px;border-inline-start:3px solid #c38a33;color:inherit";
        el.textContent = text;
        bubble.appendChild(el);
        return el;
      };
      const issue = msg.contextRefs?.streamIssue;
      const warnings = {
        limit: zh
          ? "达到输出长度上限，回答未完。可以发送「继续」。"
          : "Output limit reached. Ask the model to continue.",
        filtered: zh
          ? "回答被服务商截断，以下内容可能不完整。"
          : "The service filtered part of this answer.",
        interrupted: zh
          ? "回答中断，已保留收到的部分。"
          : "Interrupted. Only the received portion is shown.",
        cancelled: zh
          ? "已停止生成，以下为部分回答。"
          : "Generation stopped. Partial answer.",
        unconfirmed: zh
          ? "未收到结束标记，请检查回答是否完整。"
          : "No end marker received. Check the last paragraph.",
        upload: "",
      };
      if (
        issue &&
        Object.prototype.hasOwnProperty.call(warnings, issue) &&
        warnings[issue]
      )
        addMessageNote(warnings[issue]);
      if (msg.contextRefs?.attachmentFallback)
        addMessageNote(
          zh
            ? "附件上传失败，已提供本地提取的文字。"
            : "File upload failed. Local text excerpts were supplied.",
        );
      if (answerNotSaved(msg)) {
        const notice = addMessageNote(
          zh
            ? "本轮未完整保存，关闭前请复制。 "
            : "This turn is not fully saved. Copy before closing. ",
        );
        const action = (text: string, run: () => Promise<boolean>) => {
          const button = doc.createElement("button") as HTMLButtonElement;
          button.type = "button";
          button.textContent = text;
          button.addEventListener("click", async (event) => {
            event.stopPropagation();
            button.disabled = true;
            try {
              if (!(await run()))
                button.textContent = zh ? "失败，请重试" : "Failed. Try again";
              else if (getConversationKey(item, body) === conversationKey)
                refreshChat(body, item);
            } catch {
              button.textContent = zh ? "失败，请重试" : "Failed. Try again";
            } finally {
              button.disabled = false;
            }
          });
          notice.appendChild(button);
        };
        if (msg.messageId)
          action(zh ? "仅重试保存" : "Retry local save", () =>
            retryLocalAnswerSave(conversationKey, msg),
          );
        action(zh ? "复制本轮" : "Copy turn", async () => {
          const prev = history[index - 1];
          const text =
            prev?.role === "user" ? prev.text + "\n\n" + msg.text : msg.text;
          return copyTextToClipboard(body, text);
        });
      }
    }

    const documentCoverage = msg.contextRefs?.documentCoverage;
    const coverageRows = Array.isArray(documentCoverage)
      ? documentCoverage.filter(
          (row) =>
            row &&
            typeof row.title === "string" &&
            ["full", "excerpts", "abstract", "unavailable"].includes(
              row.supplied,
            ),
        )
      : [];
    if (!isUser && coverageRows.length) {
      const notice = doc.createElement("div");
      notice.className = "llm-model-name llm-document-coverage";
      const rows = coverageRows;
      const label = (row: DocumentCoverage) =>
        row.supplied === "unavailable"
          ? i18n.contextUnavailable
          : row.supplied === "abstract"
            ? i18n.contextAbstract
            : row.supplied === "full" && row.extraction === "complete"
              ? i18n.contextFullText
              : i18n.contextExcerpts;
      notice.textContent = [...new Set(rows.map(label))].join(" · ");
      notice.title = rows
        .map((row) => `${row.title}: ${label(row)}`)
        .join("\n");
      if (rows.some((row) => row.supplied === "excerpts"))
        notice.title += `\n${i18n.contextBudgetHint}`;
      bubble.appendChild(notice);
    }

    const unavailable = msg.contextRefs?.unavailableAttachments;
    if (Array.isArray(unavailable) && unavailable.length) {
      const notice = doc.createElement("div");
      notice.className = "llm-model-name";
      notice.textContent = `Attachments not included / 附件未包含：${unavailable.join(", ")}`;
      bubble.appendChild(notice);
    }

    const meta = doc.createElement("div") as HTMLDivElement;
    meta.className = "llm-message-meta";

    const appendVariantNav = () => {
      if (
        !Number.isFinite(msg.messageId) ||
        (msg.siblingCount || 0) <= 1 ||
        !Array.isArray(msg.siblingMessageIds) ||
        msg.siblingMessageIds.length <= 1
      ) {
        return;
      }
      const siblingIndex = Math.max(1, msg.siblingIndex || 1);
      const siblingCount = msg.siblingMessageIds.length;
      const currentOffset = Math.max(0, siblingIndex - 1);
      const prevId = msg.siblingMessageIds[currentOffset - 1];
      const nextId = msg.siblingMessageIds[currentOffset + 1];
      const parentId = msg.parentMessageId ?? null;
      const variantWrap = doc.createElement("span") as HTMLSpanElement;
      variantWrap.className = "llm-variant-nav";
      variantWrap.dataset.variantKind = isUser ? "user" : "assistant";
      const makeVariantButton = (
        direction: "prev" | "next",
        targetId: number | undefined,
      ) => {
        const btn = doc.createElement("button") as HTMLButtonElement;
        btn.type = "button";
        btn.className = `llm-variant-btn llm-variant-${direction}`;
        btn.textContent = direction === "prev" ? "<" : ">";
        btn.title =
          direction === "prev" ? i18n.previousVariant : i18n.nextVariant;
        btn.setAttribute("aria-label", btn.title);
        btn.disabled = !targetId;
        btn.dataset.variantKind = isUser ? "user" : "assistant";
        btn.dataset.parentMessageId = parentId === null ? "" : String(parentId);
        if (targetId) btn.dataset.childMessageId = String(targetId);
        return btn;
      };
      variantWrap.appendChild(makeVariantButton("prev", prevId));
      const indicator = doc.createElement("span") as HTMLSpanElement;
      indicator.className = "llm-variant-indicator";
      indicator.textContent = `${siblingIndex}/${siblingCount}`;
      variantWrap.appendChild(indicator);
      variantWrap.appendChild(makeVariantButton("next", nextId));
      meta.appendChild(variantWrap);
    };

    if (!isUser) {
      appendVariantNav();
    }

    // Copy button for every message with text
    if (msg.text?.trim()) {
      const copyBtn = doc.createElement("button") as HTMLButtonElement;
      copyBtn.type = "button";
      copyBtn.className = "llm-msg-copy-btn";
      copyBtn.title = i18n.copy;
      copyBtn.setAttribute("aria-label", i18n.copy);
      copyBtn.dataset.msgIndex = String(index);
      if (Number.isFinite(msg.messageId)) {
        copyBtn.dataset.messageId = String(msg.messageId);
      }
      meta.appendChild(copyBtn);

      if (!isUser) {
        // Save as note button (book with plus)
        const noteBtn = doc.createElement("button") as HTMLButtonElement;
        noteBtn.type = "button";
        noteBtn.className = "llm-msg-note-btn";
        noteBtn.title = i18n.saveAsNote;
        noteBtn.setAttribute("aria-label", i18n.saveAsNote);
        noteBtn.dataset.msgIndex = String(index);
        if (Number.isFinite(msg.messageId)) {
          noteBtn.dataset.messageId = String(msg.messageId);
        }
        meta.appendChild(noteBtn);
      }
    }

    if (canShowEditUserMessage) {
      const editBtn = doc.createElement("button") as HTMLButtonElement;
      editBtn.type = "button";
      editBtn.className = "llm-edit-message";
      editBtn.textContent = "";
      editBtn.title = i18n.edit;
      editBtn.setAttribute("aria-label", i18n.edit);
      editBtn.dataset.messageId = String(msg.messageId);
      editBtn.disabled = !canEditUserMessage;
      meta.appendChild(editBtn);
    }

    if (isUser) {
      appendVariantNav();
    } else {
      const time = doc.createElement("span") as HTMLSpanElement;
      time.className = "llm-message-time";
      time.textContent = formatTime(msg.timestamp);
      meta.appendChild(time);
    }

    if (!isUser && !msg.streaming && msg.text.trim() && msg.messageId) {
      const branchBtn = doc.createElement("button") as HTMLButtonElement;
      branchBtn.type = "button";
      branchBtn.className = "llm-branch-chat";
      branchBtn.textContent = "";
      branchBtn.title = i18n.branchToNewChat;
      branchBtn.setAttribute("aria-label", i18n.branchToNewChat);
      branchBtn.dataset.messageId = String(msg.messageId);
      meta.appendChild(branchBtn);
    }

    if (
      !isUser &&
      index === latestAssistantIndex &&
      !msg.streaming &&
      msg.messageId
    ) {
      const retryBtn = doc.createElement("button") as HTMLButtonElement;
      retryBtn.type = "button";
      retryBtn.className = "llm-retry-latest";
      retryBtn.textContent = "";
      retryBtn.title = i18n.retry;
      retryBtn.setAttribute("aria-label", i18n.retry);
      if (Number.isFinite(msg.messageId)) {
        retryBtn.dataset.messageId = String(msg.messageId);
      }
      meta.appendChild(retryBtn);
    }

    wrapper.appendChild(bubble);
    wrapper.appendChild(meta);
    chatBox.appendChild(wrapper);
    if (isUser && hasUserContext) {
      wrapper.classList.add("llm-user-context-aligned");
    }
  }

  syncUserContextAlignmentWidths(body);

  applyChatScrollSnapshot(chatBox, baselineSnapshot);
  persistChatScrollSnapshotByKey(conversationKey, chatBox);
  if (baselineSnapshot.mode === "followBottom") {
    scheduleFollowBottomStabilization(body, conversationKey, chatBox);
  } else {
    const win = body.ownerDocument?.defaultView;
    cancelFollowBottomStabilization(win, conversationKey);
  }
}

// "Clear all history" (Settings) deletes every conversation row. Drop the
// in-memory copies and move each open panel to a fresh conversation, so the
// next message is not appended under a deleted key.
onConversationRemoved(({ conversationKey: key, kind }) => {
  chatHistory.delete(key);
  historyLoadFailures.delete(key);
  loadedConversationKeys.delete(key);
  loadingConversationTasks.delete(key);
  conversationContextPool.delete(key);
  zoneBSummaryCache.delete(key);
  summaryCheckpointCache.delete(key);
  if (kind !== "content") {
    for (const map of [
      activeGlobalConversationByLibrary,
      activePaperConversationByItem,
    ])
      for (const [id, current] of map) if (current === key) map.delete(id);
  }
  clearConversationDraft(key);
});

onChatHistoryCleared(() => {
  chatHistory.clear();
  historyLoadFailures.clear();
  loadedConversationKeys.clear();
  loadingConversationTasks.clear();
  conversationContextPool.clear();
  clearAllComposeDrafts();
  // Conversation keys are reused, so a cached summary would be attached to
  // whichever new conversation gets the same key.
  zoneBSummaryCache.clear();
  summaryCheckpointCache.clear();
  activeGlobalConversationByLibrary.clear();
  activePaperConversationByItem.clear();
  const getWindows = (): Window[] => {
    try {
      return (Zotero.getMainWindows?.() || []) as unknown as Window[];
    } catch (_err) {
      return [];
    }
  };
  for (const win of getWindows()) {
    try {
      const buttons = win.document?.querySelectorAll?.(
        "#llm-main #llm-history-new",
      );
      for (const button of Array.from(buttons || [])) {
        try {
          (button as HTMLButtonElement).click();
        } catch (err) {
          ztoolkit.log("LLM: Could not reset chat panel after clear", err);
        }
      }
    } catch (err) {
      ztoolkit.log("LLM: Could not access window after history clear", err);
    }
  }
});
