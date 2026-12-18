import {
  clearConversation,
  removeChatConversations,
} from "../src/utils/chatStore";
import {
  activePaperConversationByItem,
  selectedTextCache,
} from "../src/modules/contextPanel/state";
import {
  bindPanelConversation,
  getConversationKey,
} from "../src/modules/contextPanel/chatScroll";
import { bindComposeDraft } from "../src/modules/contextPanel/setupHandlers/controllers/composeDraftController";
import { selectedFileAttachmentCache } from "../src/modules/contextPanel/state";
import { buildModelPromptWithFileContext } from "../src/modules/contextPanel/textUtils";
import { computeSHA256Hex } from "../src/modules/contextPanel/attachmentStorage";
import { getSelectedModelInfo } from "../src/modules/contextPanel/setupHandlers/controllers/modelSelectionController";
import { getSelectedProfileForItem } from "../src/modules/contextPanel/prefHelpers";
import {
  selectedModelCache,
  selectedModelProviderCache,
} from "../src/modules/contextPanel/state";
import { assert } from "chai";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import {
  editUserMessageAndRetry,
  editLatestUserMessageAndRetry,
  ensureConversationLoaded,
  reloadActiveConversationPath,
  retryLatestAssistantResponse,
  answerNotSaved,
  retryLocalAnswerSave,
  sendQuestion,
  switchConversationVariant,
} from "../src/modules/contextPanel/chat";
import {
  cancelPanelRequest,
  chatHistory,
  conversationContextPool,
  isPanelGenerating,
  loadedConversationKeys,
  loadingConversationTasks,
  selectedImageCache,
} from "../src/modules/contextPanel/state";
import {
  clearAllChatHistory,
  generateConversationTitleOnce,
  getConversationCitationsEnabled,
  setConversationCitationsEnabled,
  createGlobalConversation,
  createPaperConversation,
  loadConversationPath,
} from "../src/utils/chatStore";
import { initMemoryStore } from "../src/utils/memoryStore";

const M = "zotero_ai_chat_messages";
const key = 2_000_001_433;
const item = { id: key, isAttachment: () => false } as Zotero.Item;
const config = ["test-model", "https://example.test/v1", "key"] as const;
const panel = () => ({ querySelector: () => null }) as unknown as Element;
const visible = () => chatHistory.get(key)!;
const texts = () => visible().map((m) => m.text);
const chatChunk = (text: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
const sse = (text: string) =>
  new Response(chatChunk(text) + "data: [DONE]\n\n");

describe("chat request lifetime and stream persistence", function () {
  const globals = globalThis as any;
  let originals: Record<string, unknown>;
  let db: DatabaseSync;
  let body: Element;
  const send = (question: string) =>
    sendQuestion(body, item, question, undefined, ...config);

  beforeEach(function () {
    originals = {
      Zotero: globals.Zotero,
      ztoolkit: globals.ztoolkit,
      fetch: globals.fetch,
    };
    body = panel();
    db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE ${M} (
      id INTEGER PRIMARY KEY, conversation_key INTEGER, parent_id INTEGER, active_child_id INTEGER,
      branch_index INTEGER, role TEXT, text TEXT, timestamp INTEGER, selected_text TEXT,
      selected_texts_json TEXT, selected_text_sources_json TEXT, selected_text_paper_contexts_json TEXT,
      paper_contexts_json TEXT, screenshot_images TEXT, attachments_json TEXT, model_name TEXT,
      reasoning_summary TEXT, reasoning_details TEXT, context_refs_json TEXT);
      CREATE TABLE zotero_ai_chat_tree_state (conversation_key INTEGER PRIMARY KEY, active_root_id INTEGER, active_leaf_id INTEGER);
      CREATE TABLE zotero_ai_global_conversations (conversation_key INTEGER PRIMARY KEY, citations_enabled INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE zotero_ai_paper_conversations (conversation_key INTEGER PRIMARY KEY, citations_enabled INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE zotero_ai_attachment_refs (owner_type TEXT, owner_id INTEGER, blob_hash TEXT, updated_at INTEGER, PRIMARY KEY(owner_type,owner_id,blob_hash));`);
    const prefs = new Map<string, unknown>();
    globals.Zotero = {
      locale: "en-US",
      Prefs: {
        get: (k: string) => prefs.get(k),
        set: (k: string, v: unknown) => prefs.set(k, v),
      },
      DB: {
        queryAsync: async (sql: string, args: SQLInputValue[] = []) =>
          db.prepare(sql).all(...args),
        valueQueryAsync: async (sql: string, args: SQLInputValue[] = []) => {
          const row = db.prepare(sql).get(...args);
          return row ? Object.values(row)[0] : false;
        },
        executeTransaction: async (fn: () => Promise<unknown>) => {
          db.exec("BEGIN");
          try {
            const result = await fn();
            db.exec("COMMIT");
            return result;
          } catch (err) {
            db.exec("ROLLBACK");
            throw err;
          }
        },
      },
    };
    globals.ztoolkit = { log() {}, getGlobal: (k: string) => globals[k] };
    globals.fetch = async () => sse("Answer");
  });

  afterEach(function () {
    Object.assign(globals, originals);
    loadedConversationKeys.delete(key);
    chatHistory.delete(key);
    conversationContextPool.delete(key);
    db.close();
  });

  // Pause a real sqlite operation after it has produced its rows but before
  // the awaiting panel can observe them. No sleeps or fake request counters.
  function pauseQuery(
    matches: (sql: string) => boolean,
    reject = false,
    method = "queryAsync",
  ) {
    let announce!: () => void, resume!: () => void;
    const reached = new Promise<void>((resolve) => {
      announce = resolve;
    });
    const wait = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const query = globals.Zotero.DB[method];
    let armed = true;
    globals.Zotero.DB[method] = async (sql: string, args?: SQLInputValue[]) => {
      const rows = await query(sql, args);
      if (armed && matches(sql)) {
        armed = false;
        announce();
        await wait;
        if (reject) throw new Error("old read failed");
      }
      return rows;
    };
    return { reached, resume };
  }

  const clearReason = () => clearAllChatHistory().then(() => "", String);
  const forget = () => {
    loadedConversationKeys.delete(key);
    chatHistory.delete(key);
  };

  it("routes requests to an enabled custom endpoint", async function () {
    const pref = (k: string) => "extensions.zotero.aidea." + k;
    const model = "gpt-4o-mini";
    const options = {
      private: [{ id: model, apiBase: "https://private.invalid/v1" }],
      public: [{ id: model, apiBase: "https://public.invalid/v1" }],
    };
    globals.Zotero.Prefs.set(pref("primaryConnectionMode"), "oauth");
    globals.Zotero.Prefs.set(
      pref("oauthModelListCache"),
      JSON.stringify(options),
    );
    globals.Zotero.Prefs.set(
      pref("oauthModelSelectionCache"),
      JSON.stringify({ private: [], public: [model] }),
    );
    const routes: string[] = [];
    globals.fetch = async (u: string) => {
      routes.push(u);
      return sse("ok");
    };
    selectedModelCache.delete(key);
    selectedModelProviderCache.delete(key);
    const info = getSelectedModelInfo(key);
    const profile = getSelectedProfileForItem(key);
    await sendQuestion(
      body,
      item,
      "Test",
      [],
      getSelectedModelInfo(key).currentModel,
      profile.apiBase,
      profile.apiKey,
    );
    assert.equal(info.currentProvider, "public");
    selectedModelCache.delete(key);
    selectedModelProviderCache.delete(key);
    assert.include(String(routes[0]), "public.invalid");
  });
  for (const mode of ["chat", "responses", "missing", "changed", "binary"])
    it(`handles restored ${mode} attachment without sending only a name`, async function () {
      const prevIO = globals.IOUtils;
      globals.Zotero.DataDirectory = { dir: "/fake" };
      const bytes = new TextEncoder().encode("DRAFT_CONTENT");
      const binary = mode === "binary";
      const file = {
        id: "one",
        name: "notes.txt",
        category: binary ? ("file" as const) : ("text" as const),
        mimeType: binary ? "application/octet-stream" : "text/plain",
        textContent: binary ? undefined : "DRAFT_CONTENT",
        contentHash: await computeSHA256Hex(bytes),
        storedPath: "/tmp/notes.txt",
        sizeBytes: bytes.length,
      };
      const inputBox = Object.assign(new EventTarget(), {
        value: "",
      }) as HTMLTextAreaElement;
      const props = {
        getItemId: () => key,
        getKey: () => key,
        inputBox,
        refreshAfterClear() {},
      };
      selectedFileAttachmentCache.set(key, [file]);
      const a = bindComposeDraft(props);
      a.scheduleComposeStateSave();
      a.dispose();
      selectedFileAttachmentCache.delete(key);
      const b = bindComposeDraft(props);
      const revived = selectedFileAttachmentCache.get(key)!;
      assert.lengthOf(revived, 1);
      assert.isUndefined(revived[0].textContent);
      let readCount = 0,
        uploaded = 0,
        request = "";
      const responses = mode === "responses" || binary;
      try {
        globals.IOUtils = {
          read: async () => {
            readCount++;
            if (mode === "missing") throw Error("missing");
            return mode === "changed" ? new Uint8Array(bytes.length) : bytes;
          },
        };
        globals.fetch = async (u: string, opt: RequestInit) => {
          if (u.endsWith("/files")) {
            uploaded++;
            return new Response("unsupported", { status: 400 });
          }
          request += opt.body;
          return responses
            ? new Response(
                'data: {"type":"response.output_text.delta","delta":"Answer"}\n\ndata: [DONE]\n\n',
              )
            : sse("Answer");
        };
        await sendQuestion(
          body,
          item,
          buildModelPromptWithFileContext("Question", revived),
          [],
          config[0],
          config[1] + (responses ? "/responses" : ""),
          config[2],
          undefined,
          "Question",
          undefined,
          undefined,
          undefined,
          undefined,
          revived,
        );
        assert.isAbove(readCount, 0);
        if (responses) assert.isAbove(uploaded, 0);
        if (mode === "chat" || mode === "responses")
          assert.include(request, "DRAFT_CONTENT");
        else assert.equal(request, "");
      } finally {
        b.dispose();
        selectedFileAttachmentCache.delete(key);
        globals.IOUtils = prevIO;
      }
    });

  it("retries a failed history read without registering an empty chat", async function () {
    await send("old");
    loadedConversationKeys.delete(key);
    chatHistory.delete(key);
    const q = globals.Zotero.DB.queryAsync,
      v = globals.Zotero.DB.valueQueryAsync;
    globals.Zotero.DB.queryAsync = globals.Zotero.DB.valueQueryAsync =
      async () => {
        throw new Error("temporary failure");
      };
    await ensureConversationLoaded(item);
    assert.isFalse(loadedConversationKeys.has(key));
    assert.isFalse(chatHistory.has(key));
    globals.Zotero.DB.queryAsync = q;
    globals.Zotero.DB.valueQueryAsync = v;
    await ensureConversationLoaded(item);
    assert.deepEqual(texts(), ["old", "Answer"]);
  });

  it("keeps historical screenshots and quotes out of new drafts", async function () {
    const url = "data:image/png;base64,iVBORw0KGgo=";
    await send("old");
    await send("new");
    db.prepare(
      "UPDATE " +
        M +
        " SET selected_texts_json=?,screenshot_images=? WHERE role='user' AND text='old'",
    ).run(JSON.stringify(["Earlier quote"]), JSON.stringify([url]));
    loadedConversationKeys.delete(key);
    chatHistory.delete(key);
    selectedImageCache.delete(key);
    selectedTextCache.delete(key);
    await ensureConversationLoaded(item);
    assert.deepEqual(visible()[0].screenshotImages, [url]);
    assert.isFalse(selectedImageCache.has(key));
    assert.isFalse(selectedTextCache.has(key));
  });

  it("freezes the conversation while reading citations, with independent reader window selections", async function () {
    const paper = { id: 99, isAttachment: () => false } as Zotero.Item;
    let resume!: (flag: boolean) => void;
    const pause = new Promise<boolean>((resolve) => (resume = resolve));
    activePaperConversationByItem.set(99, 1234);
    try {
      const task = sendQuestion(
        body,
        paper,
        "A question",
        undefined,
        ...config,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        pause,
      );
      activePaperConversationByItem.set(99, 1235);
      resume(true);
      await task;
      assert.deepEqual(
        db
          .prepare("SELECT conversation_key AS k FROM " + M)
          .all()
          .map((r) => r.k),
        [1234, 1234],
      );
      const panel2 = panel();
      bindPanelConversation(body, paper, 1234);
      bindPanelConversation(panel2, paper, 1235);
      assert.equal(getConversationKey(paper, body), 1234);
      assert.equal(getConversationKey(paper, panel2), 1235);
      await sendQuestion(body, paper, "A follow-up", undefined, ...config);
      await sendQuestion(panel2, paper, "B", undefined, ...config);
      assert.deepEqual(
        chatHistory.get(1234)?.map((m) => m.text),
        ["A question", "Answer", "A follow-up", "Answer"],
      );
      assert.deepEqual(
        chatHistory.get(1235)?.map((m) => m.text),
        ["B", "Answer"],
      );
    } finally {
      activePaperConversationByItem.delete(99);
      for (const i of [1234, 1235]) {
        loadedConversationKeys.delete(i);
        chatHistory.delete(i);
        conversationContextPool.delete(i);
      }
    }
  });

  it("retains history, drafts and file references when a transaction fails, then clears all on retry", async function () {
    await send("Keep me");
    db.prepare(
      "INSERT INTO zotero_ai_attachment_refs VALUES ('conversation',?,'file',0)",
    ).run(key);
    db.exec(
      `CREATE TRIGGER fail_delete BEFORE DELETE ON zotero_ai_attachment_refs BEGIN SELECT RAISE(ABORT,'write failed'); END;`,
    );
    const inputBox = Object.assign(new EventTarget(), {
      value: "",
    }) as HTMLTextAreaElement;
    const draft = bindComposeDraft({
      getItemId: () => key,
      getKey: () => key,
      inputBox,
      refreshAfterClear() {},
    });
    inputBox.value = "pending";
    inputBox.dispatchEvent(new Event("input"));
    draft.flush();
    try {
      assert.include(
        await clearConversation(key).then(() => "success", String),
        "write failed",
      );
      assert.equal((await loadConversationPath(key)).length, 2);
      assert.deepEqual(texts(), ["Keep me", "Answer"]);
      assert.equal(inputBox.value, "pending");
      assert.exists(
        db.prepare("SELECT * FROM zotero_ai_attachment_refs").get(),
      );
      db.exec("DROP TRIGGER fail_delete");
      await clearConversation(key);
      assert.isFalse(chatHistory.has(key));
      assert.equal(inputBox.value, "");
      assert.isEmpty(await loadConversationPath(key));
      assert.isUndefined(
        db.prepare("SELECT * FROM zotero_ai_attachment_refs").get(),
      );
    } finally {
      draft.dispose();
    }
  });

  it("blocks single or batch deletion while a model answer is being prepared", async function () {
    const gate = pauseQuery((sql) => sql.includes("citations_enabled"));
    const task = send("Pending");
    await gate.reached;
    try {
      assert.include(
        await removeChatConversations([
          { kind: "global", conversationKey: key },
        ]).then(() => "success", String),
        "still being generated",
      );
    } finally {
      gate.resume();
      await task;
    }
    assert.deepEqual(texts(), ["Pending", "Answer"]);
  });

  it("uses the configured default for new chats and stores each chat independently", async function () {
    db.exec(`ALTER TABLE zotero_ai_global_conversations ADD COLUMN library_id INTEGER;
      ALTER TABLE zotero_ai_paper_conversations ADD COLUMN parent_item_id INTEGER;
      ALTER TABLE zotero_ai_paper_conversations ADD COLUMN source_library_id INTEGER;
      ALTER TABLE zotero_ai_paper_conversations ADD COLUMN source_item_key TEXT;`);
    for (const table of [
      "zotero_ai_global_conversations",
      "zotero_ai_paper_conversations",
    ]) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN title TEXT;
        ALTER TABLE ${table} ADD COLUMN title_state TEXT;
        ALTER TABLE ${table} ADD COLUMN created_at INTEGER`);
    }
    const a = await createGlobalConversation(1);
    assert.isTrue(await getConversationCitationsEnabled(a));
    await setConversationCitationsEnabled(a, false);
    const b = await createPaperConversation(7);
    assert.isTrue(await getConversationCitationsEnabled(b));
    globals.Zotero.Prefs.set(
      "extensions.zotero.aidea.defaultCitationsEnabled",
      false,
    );
    const c = await createGlobalConversation(1);
    const d = await createPaperConversation(7);
    assert.isFalse(await getConversationCitationsEnabled(c));
    assert.isFalse(await getConversationCitationsEnabled(d));
    assert.isTrue(await getConversationCitationsEnabled(b));
    await setConversationCitationsEnabled(d, true);
    assert.isFalse(await getConversationCitationsEnabled(a));
    assert.isFalse(
      await getConversationCitationsEnabled(await createGlobalConversation(1)),
    );
  });

  it("freezes citation mode on send and uses the new mode for a retry", async function () {
    db.prepare(
      "INSERT INTO zotero_ai_global_conversations(conversation_key) VALUES (?)",
    ).run(key);
    const policies: boolean[] = [];
    globals.fetch = async (_url: string, opts: RequestInit) => {
      const payload = JSON.parse(String(opts.body));
      const policy = payload.messages[0].content;
      policies.push(!policy.includes("Omit source annotations"));
      if (policies.length === 1)
        await setConversationCitationsEnabled(key, false);
      return sse("Claim [[cite:e1]]");
    };
    await send("First");
    const first = visible()[1].messageId!;
    assert.equal(visible()[1].text, "Claim [[cite:e1]]");
    await send("Second");
    assert.equal(visible()[1].text, "Claim [[cite:e1]]");
    assert.equal(visible()[3].text.trim(), "Claim");
    await setConversationCitationsEnabled(key, true);
    await retryLatestAssistantResponse(body, item, ...config);
    assert.deepEqual(policies, [true, false, true]);
    assert.equal(visible()[3].text, "Claim [[cite:e1]]");
    assert.equal(visible()[1].messageId, first);
  });

  it("keeps a fallback title after failure, and leaves existing titles alone", async function () {
    db.exec(`ALTER TABLE zotero_ai_global_conversations ADD COLUMN uuid TEXT;
      ALTER TABLE zotero_ai_global_conversations ADD COLUMN title TEXT;
      ALTER TABLE zotero_ai_global_conversations ADD COLUMN title_state TEXT;
      INSERT INTO zotero_ai_global_conversations(conversation_key,uuid,title,title_state) VALUES (${key},'chat','First question','pending');
      INSERT INTO ${M}(id,conversation_key,role,text,timestamp) VALUES(1,${key},'assistant','Completed',1)`);
    let calls = 0;
    const generate = async () => {
      calls++;
      throw new Error("offline");
    };
    assert.equal(
      await generateConversationTitleOnce(key, 1, generate).catch(
        (e) => e.message,
      ),
      "offline",
    );
    assert.isFalse(await generateConversationTitleOnce(key, 1, generate));
    db.prepare(
      "UPDATE zotero_ai_global_conversations SET title_state=NULL",
    ).run();
    assert.isFalse(await generateConversationTitleOnce(key, 1, generate));
    assert.equal(calls, 1);
    assert.equal(
      db.prepare("SELECT title FROM zotero_ai_global_conversations").get()
        ?.title,
      "First question",
    );
  });

  it("auto-names once through the normal send route and replays frozen sources on retry", async function () {
    db.exec(`ALTER TABLE zotero_ai_global_conversations ADD COLUMN uuid TEXT;
      ALTER TABLE zotero_ai_global_conversations ADD COLUMN title TEXT;
      ALTER TABLE zotero_ai_global_conversations ADD COLUMN title_state TEXT;
      INSERT INTO zotero_ai_global_conversations(conversation_key,uuid,title,title_state) VALUES (${key},'stable-chat','Question','pending')`);
    const prompts: string[] = [];
    let naming = 0;
    globals.fetch = async (_url: string, opts: RequestInit) => {
      const payload = JSON.parse(String(opts.body));
      if (payload.stream) {
        prompts.push(JSON.stringify(payload));
        return sse("Answer");
      }
      naming++;
      return Response.json({
        choices: [{ message: { content: "Factor selection" } }],
      });
    };
    const source = {
      kind: "chat" as const,
      key: "old-chat",
      libraryID: 1,
      title: "Earlier discussion",
      text: "user: Method?\nassistant: Frozen answer.",
    };
    const saved = pauseQuery((sql) =>
      sql.includes("title_state = 'generated'"),
    );
    await sendQuestion(
      body,
      item,
      "Compare the sources",
      undefined,
      ...config,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [source],
    );
    await saved.reached;
    saved.resume();
    assert.equal(
      db.prepare("SELECT title FROM zotero_ai_global_conversations").get()
        ?.title,
      "Factor selection",
    );
    forget();
    await ensureConversationLoaded(item);
    assert.deepEqual(visible()[0].contextRefs?.mentions, [source]);
    await retryLatestAssistantResponse(body, item, ...config);
    await send("Next");
    assert.equal(naming, 1);
    assert.include(prompts[0], "Frozen answer.");
    assert.include(prompts[1], "Frozen answer.");
  });

  it("uses only current sources when a composer edit removes screenshots, selections, files and mentions", async function () {
    const source = {
      kind: "note",
      title: "OLD_MENTION",
      id: 9,
      text: "OLD_NOTE",
      libraryID: 1,
      sourceKey: "abc",
    } as any;
    const file = {
      name: "old.txt",
      id: "old",
      textContent: "OLD_FILE",
      sizeBytes: 8,
      mimeType: "text/plain",
      category: "text" as const,
    };
    await sendQuestion(
      body,
      item,
      "Seed",
      ["data:image/png;base64,QUJD"],
      ...config,
      undefined,
      "Seed",
      ["OLD_SELECTION"],
      undefined,
      undefined,
      undefined,
      [file],
      [source],
    );
    const prev = visible()[0];
    assert.equal(prev.attachments?.[0]?.textContent, "OLD_FILE");
    assert.exists(prev.selectedTexts);
    assert.exists(prev.screenshotImages);
    assert.exists(prev.contextRefs?.mentions);
    const requests: string[] = [];
    globals.fetch = async (_u: string, o: RequestInit) => {
      requests.push(String(o.body));
      return sse("Edited answer");
    };
    const result = await editLatestUserMessageAndRetry(
      body,
      item,
      "Revised",
      ["CURRENT_SELECTION"],
      undefined,
      undefined,
      [],
      undefined,
      [],
      undefined,
      ...config,
    );
    assert.equal(result, "ok");
    const request = requests.join("");
    assert.include(request, "CURRENT_SELECTION");
    assert.notMatch(request, /OLD_|QUJD|old\.txt/);
    const saved = (await loadConversationPath(key))[0];
    assert.deepEqual(saved.selectedTexts, ["CURRENT_SELECTION"]);
    assert.isEmpty(saved.attachments || []);
    assert.isEmpty(saved.screenshotImages || []);
    assert.isEmpty(saved.contextRefs?.mentions || []);
  });

  for (const mode of ["send", "edit", "editLatest", "retry"]) {
    it(`blocks clear during the initial ${mode} history read before any new row has an ID`, async function () {
      await send("Seed");
      const id = visible()[0].messageId!;
      forget();
      const gate = pauseQuery(() => true);
      const task =
        mode === "send"
          ? send("Next")
          : mode === "edit"
            ? editUserMessageAndRetry(body, item, id, "Edited", ...config)
            : mode === "editLatest"
              ? editLatestUserMessageAndRetry(
                  body,
                  item,
                  "Edited",
                  undefined,
                  undefined,
                  undefined,
                  undefined,
                  undefined,
                  undefined,
                  undefined,
                  ...config,
                )
              : retryLatestAssistantResponse(body, item, ...config);
      await gate.reached;
      const reason = await clearReason();
      gate.resume();
      await task;
      assert.include(reason, "still being generated");
      assert.equal(texts().at(-1), "Answer");
      await clearAllChatHistory();
    });
  }

  it("blocks clear for an ID-less stream after cancellation and after the other window finishes", async function () {
    const gate = pauseQuery(
      (sql) => sql.includes(`INSERT INTO ${M}`),
      false,
      "valueQueryAsync",
    );
    db.exec(`CREATE TRIGGER deny BEFORE INSERT ON ${M} WHEN NEW.role='assistant'
      BEGIN SELECT RAISE(ABORT,'no placeholder'); END;`);
    let reached!: () => void, resume!: () => void;
    const fetching = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const wait = new Promise<void>((resolve) => {
      resume = resolve;
    });
    globals.fetch = async () => {
      reached();
      await wait;
      return sse("First");
    };
    const first = send("Question");
    await gate.reached;
    const beforeID = await clearReason();
    gate.resume();
    await fetching;
    const id = visible().at(-1)?.messageId;
    const duringStream = await clearReason();
    globals.fetch = async () => sse("Other");
    await sendQuestion(
      panel(),
      { ...item, id: key + 1 } as Zotero.Item,
      "Other",
      undefined,
      ...config,
    );
    cancelPanelRequest(body);
    const whileUnwinding = await clearReason();
    resume();
    await first;
    assert.isUndefined(id);
    for (const reason of [beforeID, duringStream, whileUnwinding])
      assert.include(reason, "still being generated");
    await clearAllChatHistory();
  });

  it("recalls only first-person preferences with a live source, never selected addresses or legacy rows", async function () {
    const memories = await import("../src/utils/memoryStore");
    const { clearConversation } = await import("../src/utils/chatStore");
    await initMemoryStore();
    const prefs = "I prefer short explanations of citations.";
    const recall = () =>
      memories.searchMemories({ libraryID: 1, query: prefs, minScore: 0 });
    await memories.storeMemory({
      libraryID: 1,
      text: "I prefer legacy memories.",
    });
    await sendQuestion(
      body,
      { ...item, libraryID: 1 } as Zotero.Item,
      "Summarize this excerpt",
      [
        "I prefer sending mail to x@example.org",
        "I prefer annotated articles.",
      ],
      ...config,
    );
    assert.deepEqual(await recall(), []);
    assert.lengthOf(await memories.listLibraryMemories(1), 1);
    for (const conversationKey of [key, key + 1])
      await memories.autoCaptureUserMemories({
        libraryID: 1,
        conversationKey,
        texts: [prefs],
      });
    assert.lengthOf(await recall(), 1);
    await clearConversation(key);
    assert.lengthOf(await recall(), 1);
    globals.Zotero.Prefs.set("extensions.zotero.aidea.memory.enabled", false);
    assert.isEmpty(await recall());
    globals.Zotero.Prefs.set("extensions.zotero.aidea.memory.enabled", true);
    await clearConversation(key + 1);
    assert.isEmpty(await recall());
    assert.lengthOf(await memories.listLibraryMemories(1), 1);
  });

  it("blocks clear after the answer has settled until auto-captured memories finish writing", async function () {
    await initMemoryStore();
    const gate = pauseQuery((sql) =>
      /INSERT INTO zotero_ai_memories/.test(sql),
    );
    const task = sendQuestion(
      body,
      { ...item, libraryID: 1 } as Zotero.Item,
      "I prefer responses in English.",
      undefined,
      ...config,
    );
    await gate.reached;
    const answered = visible().at(-1);
    const reason = await clearReason();
    gate.resume();
    await task;
    assert.equal(answered?.text, "Answer");
    assert.isNotTrue(answered?.streaming);
    assert.include(reason, "still being generated");
    await clearAllChatHistory();
    assert.lengthOf(db.prepare("SELECT * FROM zotero_ai_memories").all(), 0);
  });

  it("releases both the panel and the blocker when controller setup throws", async function () {
    const toolkit = globals.ztoolkit;
    globals.ztoolkit = {
      ...toolkit,
      getGlobal() {
        throw new Error("controller setup failed");
      },
    };
    const reason = await send("Throw").then(() => "", String);
    assert.include(reason, "controller setup failed");
    assert.isFalse(isPanelGenerating(body));
    await clearAllChatHistory();
    globals.ztoolkit = toolkit;
    await send("Next");
    assert.deepEqual(texts(), ["Next", "Answer"]);
  });

  it("cleans up an assigned placeholder when rendering the first bubble throws", async function () {
    let boxQueries = 0;
    body = {
      querySelector(id: string) {
        if (id === "#llm-chat-box" && ++boxQueries === 2)
          throw new Error("detached panel");
        return null;
      },
    } as Element;
    const error = await send("Throw").then(() => "", String);
    assert.include(error, "detached panel");
    assert.isFalse(isPanelGenerating(body));
    assert.isFalse(visible().at(-1)?.streaming);
    await clearAllChatHistory();
  });

  for (const rollback of [true, false]) {
    it(`does not start a request inside an in-progress clear (${rollback ? "rollback" : "commit"})`, async function () {
      const gate = pauseQuery(
        (sql) => sql.includes(`DELETE FROM ${M}`),
        rollback,
      );
      const clearing = clearReason();
      await gate.reached;
      await send("Blocked");
      const during = db.prepare(`SELECT * FROM ${M}`).all();
      gate.resume();
      assert.equal(Boolean(await clearing), rollback);
      assert.lengthOf(during, 0);
      await send("After");
      assert.deepEqual(texts(), ["After", "Answer"]);
    });
  }

  for (const mode of ["load", "failed load", "reload"]) {
    it(`discards a pre-clear ${mode} result even when the conversation key has been reused`, async function () {
      await sendQuestion(
        body,
        item,
        "Secret",
        ["data:image/png;base64,old"],
        ...config,
      );
      forget();
      const gate = pauseQuery(
        (sql) => sql.includes("AND id IN ("),
        mode === "failed load",
      );
      const task =
        mode === "reload"
          ? reloadActiveConversationPath(item)
          : ensureConversationLoaded(item);
      await gate.reached;
      await clearAllChatHistory();
      const nextGate = pauseQuery(() => true);
      const next = ensureConversationLoaded(item);
      const freshLoad = loadingConversationTasks.get(key);
      gate.resume();
      await task;
      const pending = loadingConversationTasks.get(key);
      const alreadyLoaded = loadedConversationKeys.has(key);
      const stale = chatHistory.get(key);
      nextGate.resume();
      await next;
      assert.isDefined(freshLoad);
      assert.strictEqual(pending, freshLoad);
      assert.isFalse(alreadyLoaded);
      assert.isUndefined(stale);
      assert.isFalse(selectedImageCache.has(key));
      assert.deepEqual(texts(), []);
    });
  }

  for (const role of ["user", "assistant"]) {
    it(`keeps both messages when the ${role} INSERT fails, including after the next successful send`, async function () {
      db.exec(`CREATE TRIGGER deny BEFORE INSERT ON ${M} WHEN NEW.role='${role}'
        BEGIN SELECT RAISE(ABORT,'insert failed'); END;`);
      await send("First");
      assert.deepEqual(texts(), ["First", "Answer"]);
      assert.isFalse(visible()[1].streaming);
      assert.isUndefined(visible()[1].messageId);
      assert.deepEqual(
        (await loadConversationPath(key, 20)).map((m) => m.text),
        role === "user" ? [] : ["First"],
      );
      db.exec("DROP TRIGGER deny");
      await send("Next");
      assert.deepEqual(texts(), ["First", "Answer", "Next", "Answer"]);
      assert.isNumber(visible()[3].messageId);
    });
  }

  const rejectFinalWrite = () =>
    db.exec(`CREATE TRIGGER deny BEFORE UPDATE OF text ON ${M}
    WHEN OLD.role='assistant' BEGIN SELECT RAISE(ABORT,'final update failed'); END;`);

  for (const [mode, issue] of [
    ["length", "limit"],
    ["error", "interrupted"],
    ["disconnected", "interrupted"],
    ["eof", "unconfirmed"],
    ["stop", undefined],
    ["responses", "limit"],
  ]) {
    it(`persists partial output separately from ${mode} status with one request`, async function () {
      let calls = 0;
      globals.fetch = async () => {
        calls++;
        if (mode === "disconnected") {
          let sent = false;
          return new Response(
            new ReadableStream(
              {
                pull(c) {
                  if (sent) c.error(new Error("disconnected"));
                  else {
                    sent = true;
                    c.enqueue(new TextEncoder().encode(chatChunk("Partial")));
                  }
                },
              },
              { highWaterMark: 0 },
            ),
          );
        }
        if (mode === "responses")
          return new Response(
            'data: {"type":"response.output_text.delta","delta":"Partial"}\n\ndata: {"type":"response.incomplete","response":{"incomplete_details":{"reason":"max_output_tokens"}}}\n\n',
          );
        const tail =
          mode === "error"
            ? { error: { message: "stopped" } }
            : { choices: [{ delta: {}, finish_reason: mode }] };
        return new Response(
          chatChunk("Partial") +
            (mode === "eof"
              ? ""
              : "data: " + JSON.stringify(tail) + "\n\ndata: [DONE]\n\n"),
        );
      };
      if (mode === "responses")
        await sendQuestion(
          body,
          item,
          "Hello",
          undefined,
          config[0],
          config[1] + "/responses",
          config[2],
        );
      else await send("Hello");
      assert.deepEqual(texts(), ["Hello", "Partial"]);
      const stored = (await loadConversationPath(key))[1];
      assert.equal(stored.text, "Partial");
      assert.equal(stored.contextRefs?.streamIssue, issue);
      assert.equal(visible()[1].contextRefs?.streamIssue, issue);
      assert.equal(calls, 1);
    });
  }

  it("retries only local persistence after the disk recovers", async function () {
    let calls = 0;
    globals.fetch = async () => {
      calls++;
      return sse("Answer");
    };
    rejectFinalWrite();
    await send("Hello");
    const answer = visible()[1];
    assert.isTrue(answerNotSaved(answer));
    assert.isFalse(await retryLocalAnswerSave(key, answer));
    db.exec("DROP TRIGGER deny");
    assert.isTrue(await retryLocalAnswerSave(key, answer));
    assert.isFalse(answerNotSaved(answer));
    assert.equal(calls, 1);
    assert.deepEqual(
      (await loadConversationPath(key)).map((m) => m.text),
      ["Hello", "Answer"],
    );
  });
  for (const mode of ["send", "retry", "edit"]) {
    it(`settles the visible ${mode} answer when its final UPDATE rejects after a second panel reloads the active branch`, async function () {
      if (mode !== "send") await send("Original");
      rejectFinalWrite();
      const otherPanel = panel();
      let reloads = 0;
      globals.fetch = async () => {
        const answer = visible().at(-1)!;
        await switchConversationVariant(
          otherPanel,
          item,
          answer.parentMessageId!,
          answer.messageId!,
        );
        reloads++;
        return sse("Final answer");
      };
      if (mode === "send") await send("First");
      if (mode === "retry")
        await retryLatestAssistantResponse(body, item, ...config);
      if (mode === "edit")
        await editUserMessageAndRetry(
          body,
          item,
          visible()[0].messageId!,
          "Edited",
          ...config,
        );
      assert.equal(reloads, 1);
      assert.deepEqual(texts(), [
        mode === "edit" ? "Edited" : mode === "retry" ? "Original" : "First",
        "Final answer",
      ]);
      assert.isFalse(visible()[1].streaming);
      assert.isFalse(isPanelGenerating(body));
      assert.equal((await loadConversationPath(key, 20)).at(-1)?.text, "");
      db.exec("DROP TRIGGER deny");
      globals.fetch = async () => sse("Saved");
      await send("Next");
      assert.deepEqual(texts().slice(1), ["Final answer", "Next", "Saved"]);
    });
  }

  it("does not discard a durable row ID if reference syncing fails after INSERT", async function () {
    db.exec("DROP TABLE zotero_ai_attachment_refs");
    globals.Zotero.DB.queryAsync = async (
      sql: string,
      args: SQLInputValue[] = [],
    ) => {
      if (sql.includes("zotero_ai_attachment_refs"))
        throw new Error("reference sync failed");
      return db.prepare(sql).all(...args);
    };
    await send("First");
    assert.deepEqual(
      (await loadConversationPath(key, 20)).map((m) => m.text),
      ["First", "Answer"],
    );
    assert.equal(visible()[1].parentMessageId, visible()[0].messageId);
  });

  it("keeps a provider failure visible when writing the failure itself rejects", async function () {
    rejectFinalWrite();
    globals.fetch = async () =>
      new Response(
        'data: {"error":{"message":"provider rejected request"}}\n\n',
      );
    await send("First");
    assert.include(visible()[1].text, "provider rejected request");
    assert.notInclude(visible()[1].text, "final update failed");
    assert.isFalse(visible()[1].streaming);
    assert.isFalse(isPanelGenerating(body));
  });

  it("does not replace the sibling selected in another window with the unsaved retry", async function () {
    await send("First");
    const old = visible()[1];
    globals.fetch = async () => {
      await switchConversationVariant(
        panel(),
        item,
        old.parentMessageId!,
        old.messageId!,
      );
      return sse("Hidden retry");
    };
    rejectFinalWrite();
    await retryLatestAssistantResponse(body, item, ...config);
    assert.deepEqual(texts(), ["First", "Answer"]);
    assert.equal(visible()[1].messageId, old.messageId);
    assert.isNotTrue(visible()[1].streaming);
  });

  it("keeps a cancelled partial answer when the final write rejects", async function () {
    rejectFinalWrite();
    globals.fetch = async () => {
      let step = 0;
      return new Response(
        new ReadableStream(
          {
            pull(controller) {
              if (step++ === 0)
                controller.enqueue(
                  new TextEncoder().encode(chatChunk("Partial answer")),
                );
              else {
                cancelPanelRequest(body);
                controller.close();
              }
            },
          },
          { highWaterMark: 0 },
        ),
      );
    };
    await send("First");
    assert.deepEqual(texts(), ["First", "Partial answer"]);
    assert.isFalse(visible()[1].streaming);
    assert.isFalse(isPanelGenerating(body));
  });
});
