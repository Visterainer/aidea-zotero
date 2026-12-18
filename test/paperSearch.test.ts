import { assert } from "chai";
import {
  __paperSearchTest,
  readPaperQuery,
  registerPaperSearchObserver,
  shutdownPaperSearch,
  searchPaperCandidates,
} from "../src/modules/contextPanel/paperSearch";
import { resolvePaperContextRefFromAttachment } from "../src/modules/contextPanel/paperAttribution";

describe("paper search", function () {
  describe("reference paper query", function () {
    it("keeps a multiword title entered from the reference menu", function () {
      const value =
        "Compare these sources:\n@Optical Calibration Study\nNext question";
      const start = value.indexOf("@");
      const caretEnd = value.indexOf("\nNext");
      assert.deepEqual(readPaperQuery(value, caretEnd, start), {
        query: "Optical Calibration Study",
        start,
        caretEnd,
      });
      assert.isNull(readPaperQuery(value, value.length, start));
    });

    it("preserves whitespace before an inline mention and ends it at a space", function () {
      const value = "Compare:\n\t@Optical";
      assert.deepEqual(readPaperQuery(value, value.length, null), {
        query: "Optical",
        start: value.indexOf("@"),
        caretEnd: value.length,
      });
      assert.isNull(readPaperQuery(`${value} again`, value.length + 6, null));
    });
  });

  it("indexes 10,000 PDFs once, refreshes after notification, keeps the preferred result and ignores cancelled requests", async function () {
    const g = globalThis as any,
      prior = g.Zotero;
    let fields = 0,
      itemsLoaded = 0,
      notify: (event: string) => void = () => {},
      unregistered = 0;
    const items = Array.from({ length: 10000 }, (_, idx) => ({
      id: idx + 1,
      attachmentContentType: "application/pdf",
      isAttachment: () => true,
      isRegularItem: () => false,
      getField: (k: string) => {
        fields++;
        return k === "title" ? "Test paper " + idx : "";
      },
    }));
    g.Zotero = {
      Items: {
        getAll: async () => {
          itemsLoaded += items.length;
          return items;
        },
      },
      Notifier: {
        registerObserver(observer: any) {
          notify = observer.notify;
          return "papers";
        },
        unregisterObserver() {
          unregistered++;
        },
      },
    };
    try {
      registerPaperSearchObserver();
      const results = await Promise.all(
        ["test", "test p", "test paper"].map((q) =>
          searchPaperCandidates(1, q),
        ),
      );
      assert.deepEqual(
        results.map((r) => r.length),
        [20, 20, 20],
      );
      results[0][0].attachments[0].title = "changed";
      assert.equal(
        (await searchPaperCandidates(1, "test"))[0].attachments[0].title,
        "Test paper 0",
      );
      assert.equal(
        (await searchPaperCandidates(1, "", null, 1, 9999))[0].itemId,
        9999,
      );
      assert.equal(itemsLoaded, 10000);
      assert.equal(fields, 40000);
      notify("modify");
      assert.deepEqual(
        await searchPaperCandidates(1, "", null, 20, undefined, () => true),
        [],
      );
      assert.equal(itemsLoaded, 10000);
      items.splice(1);
      items[0].getField = (k: string) => (k === "title" ? "Café 光学" : "");
      assert.equal((await searchPaperCandidates(1, "cafe 光学"))[0].itemId, 1);
      assert.equal(itemsLoaded, 10001);
      assert.deepEqual(await searchPaperCandidates(1, "", 1), []);
    } finally {
      shutdownPaperSearch();
      g.Zotero = prior;
    }
    assert.equal(unregistered, 1);
  });

  describe("paperSearch normalization", function () {
    it("includes EPUB-only books and standalone EPUBs while excluding unsupported attachments", async function () {
      const previous = (globalThis as any).Zotero;
      const attachment = (id: number, mime: string, parentID?: number) => ({
        id,
        parentID,
        attachmentContentType: mime,
        isAttachment: () => true,
        isRegularItem: () => false,
        getField: (field: string) => (field === "title" ? "Reading EPUB" : ""),
      });
      const epub = attachment(2, "application/epub+zip", 1);
      const standalone = attachment(3, "application/epub+zip");
      const unsupported = attachment(4, "text/plain");
      const book = {
        id: 1,
        isAttachment: () => false,
        isRegularItem: () => true,
        getAttachments: () => [2],
        getField: (field: string) => (field === "title" ? "EPUB Book" : ""),
      };
      const items = [book, epub, standalone, unsupported];
      (globalThis as any).Zotero = {
        Items: {
          getAll: async () => items,
          get: (id: number) => items.find((item) => item.id === id),
        },
      };
      try {
        const results = await searchPaperCandidates(1, "EPUB");
        assert.sameMembers(
          results.map((result) => result.itemId),
          [1, 3],
        );
        assert.equal(
          results.find((result) => result.itemId === 1)?.attachments[0]
            .contextItemId,
          2,
        );
        assert.equal(
          resolvePaperContextRefFromAttachment(epub as any)?.itemId,
          1,
        );
        assert.isNull(resolvePaperContextRefFromAttachment(unsupported as any));
        assert.sameMembers(
          (await searchPaperCandidates(1, "EPUB", 2)).map(
            (result) => result.itemId,
          ),
          [3],
        );
      } finally {
        (globalThis as any).Zotero = previous;
      }
    });

    it("normalizes case, full-width forms, punctuation, and accents", function () {
      assert.equal(
        __paperSearchTest.normalizeSearchToken("Ｆáctor-Miner"),
        "factor miner",
      );
    });

    it("splits English query into tokens by whitespace", function () {
      assert.deepEqual(
        __paperSearchTest.splitSearchTokens("machine learning"),
        ["machine", "learning"],
      );
    });

    it("splits CJK, Kana, and Hangul characters individually", function () {
      assert.deepEqual(__paperSearchTest.splitSearchTokens("机器学習모델"), [
        "机",
        "器",
        "学",
        "習",
        "모",
        "델",
      ]);
    });
  });
});
