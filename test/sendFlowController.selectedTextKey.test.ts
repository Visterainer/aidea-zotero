import { assert } from "chai";
import { createSendFlowController } from "../src/modules/contextPanel/setupHandlers/controllers/sendFlowController";

describe("sendFlowController selected text conversation key", function () {
  for (const mutated of [false, true])
    it(
      mutated
        ? "retains a changed draft and blocks dispatch after asynchronous extraction"
        : "reads and clears selected text contexts by conversation key",
      async function () {
        const item = { id: 42 } as unknown as Zotero.Item;
        const conversationKey = 2_000_000_123;
        const selectedContext = {
          text: "Quoted PDF passage",
          source: "pdf" as const,
          paperContext: undefined,
        };

        const queriedKeys: number[] = [];
        const clearedKeys: number[] = [];
        const sentPayloads: Array<{
          advanced?: unknown;
          displayQuestion?: string;
          selectedTexts?: string[];
          selectedTextSources?: string[];
        }> = [];

        let images: string[] = ["current"];
        let endpoint = "https://example.com";
        const { doSend } = createSendFlowController({
          body: { ownerDocument: null } as unknown as Element,
          inputBox: { value: "" } as HTMLTextAreaElement,
          isPanelGenerating: () => false,
          getItem: () => item,
          closeSlashMenu: () => {},
          closePaperPicker: () => {},
          getSelectedTextContextEntries: (key) => {
            queriedKeys.push(key);
            return key === conversationKey ? [selectedContext] : [];
          },
          getSelectedPaperContexts: () => [],
          getSelectedFiles: () => [],
          getSelectedImages: (key) => {
            assert.equal(key, conversationKey);
            return images;
          },
          getMentionSources: () =>
            mutated
              ? [{ kind: "note", key: "REF", libraryID: 1, title: "Note" }]
              : [],
          prepareMentions: async () => {
            await Promise.resolve();
            images = ["new-image"];
            endpoint = "https://changed.invalid";
            return [];
          },
          resolvePromptText: (_text, selectedText) =>
            selectedText ? "Please explain this selected text." : "",
          buildQuestionWithSelectedTextContexts: (
            texts,
            sources,
            promptText,
          ) => {
            assert.deepEqual(texts, [selectedContext.text]);
            assert.deepEqual(sources, [selectedContext.source]);
            return `${promptText}\n${texts.join("\n")}`;
          },
          buildModelPromptWithFileContext: (question) => question,
          isGlobalMode: () => false,
          normalizeConversationTitleSeed: (raw) => `${raw || ""}`.trim(),
          getConversationKey: () => conversationKey,
          touchGlobalConversationTitle: async () => {},
          touchPaperConversationTitle: async () => {},
          getSelectedProfile: () => ({
            key: "openai",
            model: "gpt-test",
            apiBase: endpoint,
            apiKey: "token",
          }),
          getCurrentModelName: () => "gpt-test",
          isScreenshotUnsupportedModel: () => false,
          getActiveEditSession: () => null,
          setActiveEditSession: () => {},
          getLatestEditablePair: async () => null,
          editLatestUserMessageAndRetry: async () => "missing",
          sendQuestion: async (
            _body,
            _item,
            _question,
            _images,
            _model,
            _apiBase,
            _apiKey,
            advanced,
            displayQuestion,
            selectedTexts,
            selectedTextSources,
          ) => {
            assert.deepEqual(_images, ["current"]);
            sentPayloads.push({
              advanced,
              displayQuestion,
              selectedTexts,
              selectedTextSources,
            });
          },
          clearSelectedImageState: () => {},
          clearSelectedPaperState: () => {},
          clearSelectedFileState: () => {},
          clearSelectedTextState: (key) => {
            clearedKeys.push(key);
          },
          updatePaperPreviewPreservingScroll: () => {},
          updateFilePreviewPreservingScroll: () => {},
          updateImagePreviewPreservingScroll: () => {},
          updateSelectedTextPreviewPreservingScroll: () => {},
          scheduleAttachmentGc: () => {},
          refreshGlobalHistoryHeader: () => {},
          setStatusMessage: () => {},
          editStaleStatusText: "stale",
        });

        await doSend();
        if (mutated) {
          assert.isEmpty(sentPayloads);
          assert.isEmpty(clearedKeys);
          return;
        }

        assert.deepEqual(queriedKeys, [conversationKey]);
        assert.deepEqual(clearedKeys, [conversationKey]);
        assert.lengthOf(sentPayloads, 1);
        assert.isUndefined(sentPayloads[0]?.advanced);
        assert.deepEqual(sentPayloads[0]?.selectedTexts, [
          selectedContext.text,
        ]);
        assert.deepEqual(sentPayloads[0]?.selectedTextSources, [
          selectedContext.source,
        ]);
        assert.equal(
          sentPayloads[0]?.displayQuestion,
          "Please explain this selected text.",
        );
      },
    );
});
