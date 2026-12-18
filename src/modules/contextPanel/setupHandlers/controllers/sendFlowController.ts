import { retainAttachmentFiles } from "../../../../utils/attachmentRefStore";
import { prepareChatAttachments } from "../../attachmentContext";
import type { MentionSnapshot, MentionSource } from "../../mentionSources";
import {
  historyClearInProgressMessage,
  withChatHistoryRequest,
} from "../../../../utils/chatStore";
import { MAX_SELECTED_IMAGES } from "../../constants";
import type { ModelProfileKey } from "../../constants";
import type {
  AdvancedModelParams,
  ChatAttachment,
  PaperContextRef,
  SelectedTextContext,
} from "../../types";
import type { SelectedTextSource } from "../../types";
import type { EditLatestTurnMarker, EditLatestTurnResult } from "../../chat";
import { getPanelI18n } from "../../i18n";

type StatusLevel = "ready" | "warning" | "error";

type SelectedProfile = {
  key: ModelProfileKey;
  unavailable?: boolean;
  model: string;
  apiBase: string;
  apiKey: string;
};

type LatestEditablePair = {
  conversationKey: number;
  pair: {
    userMessage: {
      timestamp: number;
    };
    assistantMessage: {
      timestamp: number;
      streaming?: boolean;
    };
  };
};

type SendFlowControllerDeps = {
  body: Element;
  inputBox: HTMLTextAreaElement;
  isPanelGenerating: () => boolean;
  getItem: () => Zotero.Item | null;
  closeSlashMenu: () => void;
  closePaperPicker: () => void;
  getSelectedTextContextEntries: (itemId: number) => SelectedTextContext[];
  getSelectedPaperContexts: (itemId: number) => PaperContextRef[];
  getSelectedFiles: (itemId: number) => ChatAttachment[];
  getSelectedImages: (itemId: number) => string[];
  resolvePromptText: (
    text: string,
    selectedText: string,
    hasAttachmentContext: boolean,
  ) => string;
  buildQuestionWithSelectedTextContexts: (
    selectedTexts: string[],
    selectedTextSources: SelectedTextSource[],
    promptText: string,
    options?: {
      selectedTextPaperContexts?: (PaperContextRef | undefined)[];
      includePaperAttribution?: boolean;
    },
  ) => string;
  buildModelPromptWithFileContext: (
    question: string,
    attachments: ChatAttachment[],
  ) => string;
  isGlobalMode: () => boolean;
  normalizeConversationTitleSeed: (raw: unknown) => string;
  ensureHistory?: (item: Zotero.Item, key: number) => Promise<boolean>;
  getConversationKey: (item: Zotero.Item) => number;
  touchGlobalConversationTitle: (
    conversationKey: number,
    title: string,
  ) => Promise<void>;
  touchPaperConversationTitle: (
    conversationKey: number,
    title: string,
  ) => Promise<void>;
  getSelectedProfile: () => SelectedProfile | null;
  getCitationMode?: () => Promise<boolean> | undefined;
  getMentionSources?: (key: number) => MentionSource[];
  prepareMentions?: (
    sources: MentionSource[],
    question: string,
    profile: { model: string; apiBase: string },
    composedQuestion: string,
    imageCount: number,
    fileCount: number,
  ) => Promise<MentionSnapshot[]>;
  clearMentions?: (key: number) => void;
  getCurrentModelName: () => string;
  isScreenshotUnsupportedModel: (modelName: string) => boolean;
  getActiveEditSession: () => EditLatestTurnMarker | null;
  setActiveEditSession: (value: EditLatestTurnMarker | null) => void;
  getLatestEditablePair: () => Promise<LatestEditablePair | null>;
  editLatestUserMessageAndRetry: (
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
  ) => Promise<EditLatestTurnResult>;
  sendQuestion: (
    body: Element,
    item: Zotero.Item,
    question: string,
    screenshotImages?: string[],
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
  ) => Promise<void>;
  clearSelectedImageState: (itemId: number) => void;
  clearSelectedPaperState: (itemId: number) => void;
  clearSelectedFileState: (itemId: number) => void;
  clearSelectedTextState: (itemId: number) => void;
  updatePaperPreviewPreservingScroll: () => void;
  updateFilePreviewPreservingScroll: () => void;
  updateImagePreviewPreservingScroll: () => void;
  updateSelectedTextPreviewPreservingScroll: () => void;
  scheduleAttachmentGc: () => void;
  refreshGlobalHistoryHeader: () => void;
  setStatusMessage?: (message: string, level: StatusLevel) => void;
  onSendAccepted?: (hasPinnedContext: boolean) => void;
  editStaleStatusText: string;
};

export function createSendFlowController(deps: SendFlowControllerDeps): {
  doSend: () => Promise<void>;
} {
  let preparingMentions = false;
  const doSend = async () => {
    if (preparingMentions) return;
    const labels = getPanelI18n();
    if (deps.isPanelGenerating()) {
      deps.setStatusMessage?.(labels.waitForCurrentResponse, "ready");
      return;
    }

    const item = deps.getItem();
    if (!item) return;

    deps.closeSlashMenu();
    deps.closePaperPicker();

    const textContextConversationKey = deps.getConversationKey(item);
    const text = deps.inputBox.value.trim();
    const citationMode = deps.getCitationMode?.();
    const sources = deps.getMentionSources?.(textContextConversationKey) || [];
    const selectedContexts =
      textContextConversationKey > 0
        ? deps.getSelectedTextContextEntries(textContextConversationKey)
        : [];
    const selectedTexts = selectedContexts.map((entry) => entry.text);
    const selectedTextSources = selectedContexts.map((entry) => entry.source);
    const selectedTextPaperContexts = selectedContexts.map(
      (entry) => entry.paperContext,
    );
    const primarySelectedText = selectedTexts[0] || "";
    const selectedPaperContexts = deps.getSelectedPaperContexts(
      textContextConversationKey,
    );
    let selectedFiles = deps.getSelectedFiles(textContextConversationKey);

    if (selectedFiles.some((file) => file.processing)) {
      deps.setStatusMessage?.(labels.waitForCurrentResponse, "warning");
      return;
    }

    if (
      !text &&
      !primarySelectedText &&
      !selectedPaperContexts.length &&
      !selectedFiles.length &&
      !sources.length
    ) {
      deps.setStatusMessage?.(labels.emptyPromptStatus, "warning");
      return;
    }

    const promptText = deps.resolvePromptText(
      text,
      primarySelectedText,
      selectedFiles.length > 0 ||
        selectedPaperContexts.length > 0 ||
        sources.length > 0,
    );
    if (!promptText) return;

    const resolvedPromptText =
      !text &&
      !primarySelectedText &&
      selectedPaperContexts.length > 0 &&
      !selectedFiles.length
        ? "Please analyze selected papers."
        : promptText;

    const composedQuestionBase = primarySelectedText
      ? deps.buildQuestionWithSelectedTextContexts(
          selectedTexts,
          selectedTextSources,
          resolvedPromptText,
          {
            selectedTextPaperContexts,
            includePaperAttribution: deps.isGlobalMode(),
          },
        )
      : resolvedPromptText;

    const displayQuestion = primarySelectedText
      ? resolvedPromptText
      : text || resolvedPromptText;

    const selectedProfile = deps.getSelectedProfile();
    const activeModelName = (
      deps.getCurrentModelName() ||
      selectedProfile?.model ||
      ""
    ).trim();
    if (selectedProfile?.unavailable) {
      deps.setStatusMessage?.(labels.chatReadinessSelectModel, "error");
      return;
    }
    if (!activeModelName) {
      deps.setStatusMessage?.(labels.chatReadinessNoModels, "error");
      return;
    }
    const selectedImages = deps
      .getSelectedImages(textContextConversationKey)
      .slice(0, MAX_SELECTED_IMAGES);
    const images = deps.isScreenshotUnsupportedModel(activeModelName)
      ? []
      : selectedImages;

    const releaseFiles = retainAttachmentFiles(selectedFiles);
    try {
      const editing = deps.getActiveEditSession();
      // Async source extraction and edit lookup must never consume a newer draft.
      const capture = () =>
        JSON.stringify([
          deps.getSelectedPaperContexts(textContextConversationKey),
          deps
            .getSelectedFiles(textContextConversationKey)
            .map((f) => [
              f.id,
              f.name,
              f.storedPath,
              f.contentHash,
              f.processing,
            ]),
          deps.getSelectedTextContextEntries(textContextConversationKey),
          deps.getMentionSources?.(textContextConversationKey),
        ]);
      const snapshot =
        sources.length || editing || selectedFiles.length || deps.ensureHistory
          ? capture()
          : "";
      const unchanged = () => {
        const route = deps.getSelectedProfile();
        const live = deps
          .getSelectedImages(textContextConversationKey)
          .slice(0, MAX_SELECTED_IMAGES);
        const ok =
          deps.getItem() === item &&
          deps.getConversationKey(item) === textContextConversationKey &&
          deps.inputBox.value.trim() === text &&
          (deps.getCurrentModelName() || route?.model || "").trim() ===
            activeModelName &&
          route?.apiBase === selectedProfile?.apiBase &&
          route?.apiKey === selectedProfile?.apiKey &&
          deps.getActiveEditSession() === editing &&
          live.length === selectedImages.length &&
          live.every((src, i) => src === selectedImages[i]) &&
          snapshot === capture();
        if (!ok)
          deps.setStatusMessage?.(
            "Draft changed. Please send again. / 草稿已改变，请重新发送。",
            "warning",
          );
        return ok;
      };
      if (selectedFiles.length || deps.ensureHistory) {
        preparingMentions = true;
        try {
          if (
            deps.ensureHistory &&
            !(await deps.ensureHistory(item, textContextConversationKey))
          )
            return;
          if (selectedFiles.length)
            selectedFiles = await prepareChatAttachments(
              selectedFiles,
              selectedProfile?.apiBase,
            );
          if (!unchanged() || deps.isPanelGenerating()) return;
        } catch (error) {
          deps.setStatusMessage?.(
            error instanceof Error ? error.message : String(error),
            "error",
          );
          return;
        } finally {
          preparingMentions = false;
        }
      }
      const composedQuestion = deps.buildModelPromptWithFileContext(
        composedQuestionBase,
        selectedFiles,
      );
      let mentions: MentionSnapshot[] | undefined;
      if (sources.length && deps.prepareMentions) {
        preparingMentions = true;
        try {
          mentions = await deps.prepareMentions(
            sources,
            resolvedPromptText,
            {
              model: activeModelName,
              apiBase: selectedProfile?.apiBase || "",
            },
            composedQuestion,
            images.length,
            selectedFiles.filter(
              (file) => file.storedPath && file.category !== "image",
            ).length,
          );
          if (!unchanged() || deps.isPanelGenerating()) return;
        } catch (err) {
          deps.setStatusMessage?.(String(err), "warning");
          return;
        } finally {
          preparingMentions = false;
        }
      }
      const titleSeed =
        deps.normalizeConversationTitleSeed(text) ||
        deps.normalizeConversationTitleSeed(resolvedPromptText);
      const touchTitle = deps.isGlobalMode()
        ? deps.touchGlobalConversationTitle
        : deps.touchPaperConversationTitle;
      // The title write is intentionally concurrent with dispatch, but may not
      // outlive the clear blocker and write under a freshly reused key.
      void withChatHistoryRequest(
        () => touchTitle(textContextConversationKey, titleSeed),
        () => undefined,
      ).catch((err) =>
        ztoolkit.log("LLM: Failed to touch conversation title", err),
      );

      const activeEditSession = editing;
      if (activeEditSession) {
        const latest = await deps.getLatestEditablePair();
        if (!unchanged()) return;
        if (!latest) {
          deps.setActiveEditSession(null);
          deps.setStatusMessage?.(labels.noEditableLatestPrompt, "error");
          return;
        }
        const { conversationKey: latestKey, pair } = latest;
        if (
          pair.assistantMessage.streaming ||
          activeEditSession.conversationKey !== latestKey ||
          activeEditSession.userTimestamp !== pair.userMessage.timestamp ||
          activeEditSession.assistantTimestamp !==
            pair.assistantMessage.timestamp
        ) {
          deps.setActiveEditSession(null);
          deps.setStatusMessage?.(deps.editStaleStatusText, "error");
          return;
        }

        const editResult = await deps.editLatestUserMessageAndRetry(
          deps.body,
          item,
          displayQuestion,
          selectedTexts.length ? selectedTexts : undefined,
          selectedTexts.length ? selectedTextSources : undefined,
          selectedTexts.length ? selectedTextPaperContexts : undefined,
          images,
          selectedPaperContexts.length ? selectedPaperContexts : undefined,
          selectedFiles.length ? selectedFiles : undefined,
          activeEditSession,
          activeModelName,
          selectedProfile?.apiBase,
          selectedProfile?.apiKey,
          undefined,
          mentions,
          citationMode,
        );
        if (editResult !== "ok") {
          if (editResult === "stale") {
            deps.setActiveEditSession(null);
            deps.setStatusMessage?.(deps.editStaleStatusText, "error");
            return;
          }
          if (editResult === "missing") {
            deps.setActiveEditSession(null);
            deps.setStatusMessage?.(labels.noEditableLatestPrompt, "error");
            return;
          }
          deps.setStatusMessage?.(labels.failedToSaveEditedPrompt, "error");
          return;
        }

        if (!unchanged()) return;
        if (mentions) deps.clearMentions?.(textContextConversationKey);
        deps.inputBox.value = "";
        deps.clearSelectedImageState(textContextConversationKey);
        // Pinned context (papers, files) is NOT cleared after send —
        // they persist across turns until the user explicitly removes them.
        deps.updateImagePreviewPreservingScroll();
        if (primarySelectedText) {
          deps.clearSelectedTextState(textContextConversationKey);
          deps.updateSelectedTextPreviewPreservingScroll();
        }
        deps.onSendAccepted?.(
          selectedPaperContexts.length > 0 || selectedFiles.length > 0,
        );
        deps.setActiveEditSession(null);
        deps.scheduleAttachmentGc();
        deps.refreshGlobalHistoryHeader();
        return;
      }

      deps.inputBox.value = "";
      deps.clearSelectedImageState(textContextConversationKey);
      // Pinned context (papers, files) is NOT cleared after send —
      // they persist across turns until the user explicitly removes them.
      deps.updateImagePreviewPreservingScroll();
      if (primarySelectedText) {
        deps.clearSelectedTextState(textContextConversationKey);
        deps.updateSelectedTextPreviewPreservingScroll();
      }
      deps.onSendAccepted?.(
        selectedPaperContexts.length > 0 || selectedFiles.length > 0,
      );

      if (mentions) deps.clearMentions?.(textContextConversationKey);
      const sendTask = deps.sendQuestion(
        deps.body,
        item,
        composedQuestion,
        images,
        activeModelName,
        selectedProfile?.apiBase,
        selectedProfile?.apiKey,
        undefined,
        displayQuestion,
        selectedTexts.length ? selectedTexts : undefined,
        selectedTexts.length ? selectedTextSources : undefined,
        selectedTexts.length ? selectedTextPaperContexts : undefined,
        selectedPaperContexts.length ? selectedPaperContexts : undefined,
        selectedFiles.length ? selectedFiles : undefined,
        mentions,
        citationMode,
      );
      const win = deps.body.ownerDocument?.defaultView;
      if (win) {
        win.setTimeout(() => {
          deps.refreshGlobalHistoryHeader();
        }, 120);
      }
      await sendTask;
      deps.refreshGlobalHistoryHeader();
    } finally {
      releaseFiles();
    }
  };

  return {
    doSend: () =>
      withChatHistoryRequest(doSend, () => {
        deps.setStatusMessage?.(historyClearInProgressMessage, "warning");
      }),
  };
}
