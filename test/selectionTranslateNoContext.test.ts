import { assert } from "chai";
import {
  EPUB_CONTENT_TYPE,
  PDF_CONTENT_TYPE,
  type ReaderDocumentKind,
} from "../src/modules/contextPanel/documentContext";
import { pdfTextCache } from "../src/modules/contextPanel/state";
import type { PdfContext } from "../src/modules/contextPanel/types";
import { clearSelectionTranslateColdStartFallbackState } from "../src/modules/contextPanel/selectionTranslateColdStart";

type SelectionTranslateModule =
  typeof import("../src/modules/contextPanel/selectionTranslate");

const originalZotero = (globalThis as Record<string, unknown>).Zotero;
const originalZtoolkit = (globalThis as Record<string, unknown>).ztoolkit;
const originalFetch = globalThis.fetch;
let selectionTranslate: SelectionTranslateModule;

function makeAttachment(id: number, contentType: string): Zotero.Item {
  return {
    id,
    libraryID: 1,
    parentID: null,
    attachmentContentType: contentType,
    isAttachment: () => true,
    isRegularItem: () => false,
    getField: () => "",
  } as unknown as Zotero.Item;
}

function makeEmptyContext(title: string): PdfContext {
  return {
    title,
    chunks: [],
    chunkStats: [],
    docFreq: {},
    avgChunkLength: 0,
    fullLength: 0,
    embeddingFailed: false,
  };
}

function buildOpenAICompatSseResponse(text: string): Response {
  const body =
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n` +
    "data: [DONE]\n\n";
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

async function assertTranslatesWithEmptyContext(params: {
  kind: ReaderDocumentKind;
  contentType: string;
  itemID: number;
  persian?: boolean;
}): Promise<void> {
  const item = makeAttachment(params.itemID, params.contentType);
  pdfTextCache.set(item.id, makeEmptyContext(params.kind));
  const stages: string[] = [];
  let requestCount = 0;
  let seenPrompt = "";
  const expected = params.persian
    ? "پژوهشگران می‌نویسند: GPT-4.1 (2026)."
    : "已翻译";
  let deltaLang = "";
  globalThis.fetch = (async (
    _url: string | URL | Request,
    init?: RequestInit,
  ) => {
    requestCount += 1;
    const payload = JSON.parse(String(init?.body || "{}")) as Record<
      string,
      unknown
    >;
    const messages = payload.messages as
      Array<{ content?: unknown }> | undefined;
    seenPrompt = String(messages?.at(-1)?.content || "");
    assert.include(
      String(messages?.[0]?.content),
      "You are an academic translator",
    );
    assert.notInclude(String(messages?.[0]?.content), "ONLY_CUSTOM_JSON");
    return buildOpenAICompatSseResponse(expected);
  }) as typeof globalThis.fetch;

  const result = await selectionTranslate.translateSelectedTextForReader({
    item,
    selectedText: "Selected source text",
    callbacks: {
      onStage: (stage) => stages.push(stage),
      onDelta: (_delta, lang) => {
        deltaLang = lang;
      },
    },
  });

  assert.strictEqual(result.translation, expected);
  if (params.persian) {
    assert.include(seenPrompt, "Target language: Persian (fa)");
    assert.equal(result.targetLang, "fa");
    assert.equal(deltaLang, "fa");
  }
  assert.strictEqual(requestCount, 1);
  assert.deepEqual(stages, ["no-context"]);
  assert.notInclude(seenPrompt, "<retrieved-document-context>");
  assert.notInclude(seenPrompt, "<cold-start-cache>");
  assert.include(seenPrompt, "Selected source text");
}

describe("selection translation without document context", function () {
  before(async function () {
    const prefs = new Map<string, unknown>([
      ["extensions.zotero.aidea.selectionTranslate.enabled", true],
      ["extensions.zotero.aidea.primaryConnectionMode", "custom"],
      [
        "extensions.zotero.aidea.apiBase",
        "https://api.example.test/v1/chat/completions",
      ],
      ["extensions.zotero.aidea.apiKey", "test-key"],
      ["extensions.zotero.aidea.model", "gpt-4o-mini"],
      ["extensions.zotero.aidea.systemPrompt", "ONLY_CUSTOM_JSON"],
      ["extensions.zotero.aidea.selectionTranslate.sourceLang", "en"],
      ["extensions.zotero.aidea.selectionTranslate.targetLang", "zh-CN"],
    ]);
    (globalThis as Record<string, unknown>).Zotero = {
      Prefs: {
        get: (key: string) => prefs.get(key) ?? "",
        set: (key: string, value: unknown) => {
          prefs.set(key, value);
        },
      },
    };
    (globalThis as Record<string, unknown>).ztoolkit = {
      getGlobal: (name: string) =>
        name === "fetch" ? globalThis.fetch : undefined,
      log: () => undefined,
    };
    selectionTranslate =
      await import("../src/modules/contextPanel/selectionTranslate");
  });

  afterEach(function () {
    (globalThis as any).Zotero.Prefs.set(
      "extensions.zotero.aidea.selectionTranslate.allowDocument",
      false,
    );
    pdfTextCache.clear();
    const zotero = (globalThis as Record<string, unknown>).Zotero as Record<
      string,
      unknown
    >;
    delete zotero.Fulltext;
    delete zotero.File;
    delete zotero.Items;
    delete zotero.PDFWorker;
    delete zotero.DB;
    clearSelectionTranslateColdStartFallbackState();
    globalThis.fetch = originalFetch;
  });

  after(function () {
    (globalThis as Record<string, unknown>).Zotero = originalZotero;
    (globalThis as Record<string, unknown>).ztoolkit = originalZtoolkit;
    globalThis.fetch = originalFetch;
  });

  function grantDocumentContext() {
    const { stamp } = selectionTranslate.getSelectionDocumentTarget();
    assert.isNotEmpty(stamp);
    const prefs = (globalThis as any).Zotero.Prefs;
    prefs.set(
      "extensions.zotero.aidea.selectionTranslate.documentRoute",
      stamp,
    );
    prefs.set("extensions.zotero.aidea.selectionTranslate.allowDocument", true);
  }

  it("does not transmit the PDF on open without consent or in manual mode", async function () {
    const item = makeAttachment(816, PDF_CONTENT_TYPE);
    const z = (globalThis as any).Zotero;
    let calls = 0;
    z.PDFWorker = {
      getFullText: async () => ({ text: "Confidential ".repeat(500) }),
    };
    globalThis.fetch = async () => {
      calls++;
      throw new Error("unexpected request");
    };
    const prefs = "extensions.zotero.aidea.selectionTranslate.";
    try {
      for (const [auto, consent] of [
        [true, false],
        [false, true],
      ]) {
        if (consent) grantDocumentContext();
        z.Prefs.set(prefs + "auto", auto);
        z.Prefs.set(prefs + "allowDocument", consent);
        assert.isFalse(
          await selectionTranslate.warmSelectionTranslateColdStartForReader({
            item,
          }),
        );
      }
      assert.equal(calls, 0);
    } finally {
      z.Prefs.set(prefs + "auto", true);
      z.Prefs.set(prefs + "allowDocument", false);
    }
  });

  it("ignores a late summary after clearing, and never applies PDF consent to a changed endpoint", async function () {
    const z = (globalThis as any).Zotero;
    const { clearSelectionTranslateColdStartCache } =
      await import("../src/utils/selectionTranslateCacheStore");
    const item = makeAttachment(823, PDF_CONTENT_TYPE);
    const operations: string[] = [];
    z.Items = { get: () => null };
    z.DB = {
      queryAsync: async (sql: string) => {
        if (/INSERT|DELETE|UPDATE/.test(sql))
          operations.push(sql.trim().split(" ")[0]);
        return [];
      },
      executeTransaction: async (fn: () => unknown) => fn(),
    };
    z.PDFWorker = {
      getFullText: async () => ({ text: "Manuscript ".repeat(500) }),
    };
    let resume!: () => void,
      started!: () => void,
      calls = 0;
    const wait = new Promise<void>((done) => (resume = done)),
      sent = new Promise<void>((done) => (started = done));
    globalThis.fetch = async () => {
      calls++;
      started();
      await wait;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
        { status: 200 },
      );
    };
    const apiKey = "extensions.zotero.aidea.apiBase";
    const old = z.Prefs.get(apiKey);
    grantDocumentContext();
    try {
      const task = selectionTranslate.warmSelectionTranslateColdStartForReader({
        item,
      });
      await sent;
      await clearSelectionTranslateColdStartCache();
      resume();
      assert.isFalse(await task);
      assert.deepEqual(operations, ["DELETE"]);
      z.Prefs.set(apiKey, "https://different.invalid/v1");
      assert.isFalse(selectionTranslate.allowSelectionDocumentContext());
      assert.isFalse(
        await selectionTranslate.warmSelectionTranslateColdStartForReader({
          item,
        }),
      );
      assert.equal(calls, 1);
    } finally {
      resume();
      z.Prefs.set(apiKey, old);
    }
  });

  it("rejects a partial selection without a terminal marker", async function () {
    globalThis.fetch = async () =>
      new Response(
        'data: {"choices":[{"delta":{"content":"unfinished"}}]}\n\n',
        { headers: { "content-type": "text/event-stream" } },
      );
    let error = "";
    try {
      await selectionTranslate.translateSelectedTextForReader({
        item: makeAttachment(820, PDF_CONTENT_TYPE),
        selectedText: "this sentence",
      });
    } catch (err) {
      error = String(err);
    }
    assert.include(error, "Incomplete translation");
  });

  it("keeps long selections complete across stream boundaries", async function () {
    const item = makeAttachment(817, PDF_CONTENT_TYPE);
    const selection =
      "X".repeat(1599) + "🎄" + "paragraph\n".repeat(1600) + "TAIL";
    assert.equal(
      selectionTranslate.splitTranslationSelection(selection).join(""),
      selection,
    );
    const requests: string[] = [];
    globalThis.fetch = async (_, init) => {
      const payload = JSON.parse(String(init?.body));
      requests.push(payload.messages.at(-1).content);
      return buildOpenAICompatSseResponse("ok");
    };
    const result = await selectionTranslate.translateSelectedTextForReader({
      item,
      selectedText: selection,
    });
    assert.include(requests.at(-1), "TAIL");
    assert.equal(result.translation.split("\n\n").length, requests.length);
  });

  it("invalidates a summary when middle text or revision changes", function () {
    const context = {
      ...makeEmptyContext("Demo"),
      fullLength: 14,
      chunks: ["aaa", "internal", "aaa"],
      sourceRevision: "v1",
    };
    const key = (ctx: typeof context) =>
      selectionTranslate.getSelectionTranslateContextFingerprint(
        80,
        ctx,
        "Demo",
        "",
      );
    assert.notEqual(
      key(context),
      key({ ...context, chunks: ["aaa", "external", "aaa"] }),
    );
    assert.notEqual(key(context), key({ ...context, sourceRevision: "v2" }));
  });

  it("requests Persian for PDF selections without changing the interface language", async function () {
    const key = "extensions.zotero.aidea.selectionTranslate.targetLang";
    Zotero.Prefs.set(key, "fa", true);
    try {
      await assertTranslatesWithEmptyContext({
        kind: "pdf",
        contentType: PDF_CONTENT_TYPE,
        itemID: 99,
        persian: true,
      });
    } finally {
      Zotero.Prefs.set(key, "zh-CN", true);
    }
  });

  it("translates PDF selections with an empty context", async function () {
    await assertTranslatesWithEmptyContext({
      kind: "pdf",
      contentType: PDF_CONTENT_TYPE,
      itemID: 71,
    });
  });

  it("translates EPUB selections with an empty context", async function () {
    await assertTranslatesWithEmptyContext({
      kind: "epub",
      contentType: EPUB_CONTENT_TYPE,
      itemID: 72,
    });
  });

  it("falls back to selected-text-only translation after every cold-start size tier fails", async function () {
    grantDocumentContext();
    clearSelectionTranslateColdStartFallbackState();
    const item = makeAttachment(75, PDF_CONTENT_TYPE);
    const zotero = (globalThis as Record<string, unknown>).Zotero as Record<
      string,
      unknown
    >;
    zotero.Items = { get: () => null };
    zotero.DB = { queryAsync: async () => [] };
    zotero.PDFWorker = {
      getFullText: async () => ({
        text: "Long paper body ".repeat(15_000),
      }),
    };

    const stages: string[] = [];
    const coldStartPromptLengths: number[] = [];
    let requestCount = 0;
    let translationPrompt = "";
    globalThis.fetch = (async (
      _url: string | URL | Request,
      init?: RequestInit,
    ) => {
      requestCount += 1;
      const payload = JSON.parse(String(init?.body || "{}")) as {
        stream?: boolean;
        messages?: Array<{ content?: unknown }>;
      };
      const prompt = String(payload.messages?.at(-1)?.content || "");
      if (payload.stream !== true) {
        assert.include(
          String(payload.messages?.[0]?.content),
          "compact reference cache",
        );
        assert.notInclude(
          String(payload.messages?.[0]?.content),
          "ONLY_CUSTOM_JSON",
        );
        coldStartPromptLengths.push(prompt.length);
        return new Response(
          JSON.stringify({
            error: {
              message: "prompt token count of 97890 exceeds the limit of 64000",
            },
          }),
          { status: 400, statusText: "Bad Request" },
        );
      }
      translationPrompt = prompt;
      return buildOpenAICompatSseResponse("轻量译文");
    }) as typeof globalThis.fetch;

    const warmed =
      await selectionTranslate.warmSelectionTranslateColdStartForReader({
        item,
        callbacks: { onStage: (stage) => stages.push(stage) },
      });
    const result = await selectionTranslate.translateSelectedTextForReader({
      item,
      selectedText: "Selected source text",
      callbacks: { onStage: (stage) => stages.push(stage) },
    });

    assert.isFalse(warmed);
    assert.equal(result.translation, "轻量译文");
    assert.equal(
      requestCount,
      7,
      JSON.stringify({ stages, coldStartPromptLengths, translationPrompt }),
    );
    assert.deepEqual(stages, ["cold-start", "no-context"]);
    assert.deepEqual(
      coldStartPromptLengths,
      [...coldStartPromptLengths].sort((a, b) => b - a),
    );
    assert.notInclude(translationPrompt, "<cold-start-cache>");
    assert.notInclude(translationPrompt, "<retrieved-document-context>");
    assert.include(translationPrompt, "Selected source text");
  });

  it("uses bounded selection-anchored EPUB context without a cold-start request", async function () {
    grantDocumentContext();
    const item = makeAttachment(73, EPUB_CONTENT_TYPE);
    const paragraphs = Array.from({ length: 12 }, (_, index) => {
      const prefix =
        index === 0
          ? "distant appendix sentinel "
          : index === 6
            ? "to be or not to be "
            : `chapter ${index} `;
      return `${prefix}${`section${index} `.repeat(150)}`;
    });
    const zotero = (globalThis as Record<string, unknown>).Zotero as Record<
      string,
      unknown
    >;
    zotero.Fulltext = {
      getItemCacheFile: () => ({ path: "/tmp/selection-book-cache" }),
    };
    zotero.File = {
      getContentsAsync: async () => paragraphs.join("\n\n"),
    };
    zotero.Items = {
      get: () => null,
    };
    const stages: string[] = [];
    let requestCount = 0;
    let seenPrompt = "";
    globalThis.fetch = (async (
      _url: string | URL | Request,
      init?: RequestInit,
    ) => {
      requestCount += 1;
      const payload = JSON.parse(String(init?.body || "{}")) as Record<
        string,
        unknown
      >;
      const messages = payload.messages as
        Array<{ content?: unknown }> | undefined;
      seenPrompt = String(messages?.at(-1)?.content || "");
      return buildOpenAICompatSseResponse("生存还是毁灭");
    }) as typeof globalThis.fetch;

    const result = await selectionTranslate.translateSelectedTextForReader({
      item,
      selectedText: "to be or not to be",
      callbacks: {
        onStage: (stage) => stages.push(stage),
      },
    });

    assert.strictEqual(result.translation, "生存还是毁灭");
    assert.strictEqual(requestCount, 1);
    assert.deepEqual(stages, ["translate"]);
    assert.include(seenPrompt, "<retrieved-document-context>");
    assert.include(seenPrompt, "to be or not to be");
    assert.include(seenPrompt, "Book Text:");
    assert.include(seenPrompt, "Section 7:");
    assert.notInclude(seenPrompt, "distant appendix sentinel");
    assert.notInclude(seenPrompt, "<cold-start-cache>");
  });

  it("does not warm an EPUB when its reader opens", async function () {
    grantDocumentContext();
    const item = makeAttachment(74, EPUB_CONTENT_TYPE);
    let extractionCount = 0;
    const zotero = (globalThis as Record<string, unknown>).Zotero as Record<
      string,
      unknown
    >;
    zotero.Fulltext = {
      getItemCacheFile: () => {
        extractionCount += 1;
        return { path: "/tmp/selection-book-cache" };
      },
    };
    zotero.Items = {
      get: () => null,
    };
    let requestCount = 0;
    globalThis.fetch = (async () => {
      requestCount += 1;
      return buildOpenAICompatSseResponse("unexpected");
    }) as typeof globalThis.fetch;

    const warmed =
      await selectionTranslate.warmSelectionTranslateColdStartForReader({
        item,
      });

    assert.isFalse(warmed);
    assert.strictEqual(extractionCount, 0);
    assert.strictEqual(requestCount, 0);
  });
});
