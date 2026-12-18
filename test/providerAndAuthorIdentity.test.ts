import { getSelectedModelInfo } from "../src/modules/contextPanel/setupHandlers/controllers/modelSelectionController";
import { getSelectedProfileForItem } from "../src/modules/contextPanel/prefHelpers";
import { populateTranslateModelSelector } from "../src/modules/pdfTranslator/translateTabController";
import {
  selectedModelCache,
  selectedModelProviderCache,
} from "../src/modules/contextPanel/state";
import { assert } from "chai";
import { createAuthor } from "../src/modules/authorProfiles/utils";
import { mergeAuthors } from "../src/modules/authorProfiles/resolver";
import {
  resolveModelCredentials,
  resolveModelCredentialsOrThrow,
} from "../src/modules/pdfTranslator/modelResolver";

describe("explicit translation routes and author identity", function () {
  describe("translation provider binding", function () {
    const global = globalThis as any;
    let saved: unknown;
    let prefs: Map<string, string>;
    const cache = (
      providers: Record<
        string,
        { id: string; apiBase?: string; apiKey?: string }[]
      >,
    ) => prefs.set("oauthModelListCache", JSON.stringify(providers));

    beforeEach(function () {
      saved = global.Zotero;
      prefs = new Map([
        ["primaryConnectionMode", "custom"],
        ["apiBase", "https://primary.invalid/v1"],
        ["apiKey", "primary-fixture"],
        ["model", "shared"],
      ]);
      global.Zotero = {
        Prefs: {
          get: (key: string) =>
            prefs.get(key.replace(/^extensions\.zotero\.aidea\./, "")) || "",
        },
      };
    });

    afterEach(function () {
      global.Zotero = saved;
    });

    for (const [id, model, endpoints, enabled, expected] of [
      [
        81001,
        "shared",
        {
          zeta: [{ id: "shared", apiBase: "https://zeta.invalid/v1" }],
          alpha: [{ id: "shared", apiBase: "https://alpha.invalid/v1" }],
        },
        { alpha: ["shared"], zeta: ["shared"] },
        "https://alpha.invalid/v1",
      ],
      [
        81002,
        "gpt-4o",
        {
          "openai-codex": [{ id: "gpt-4o" }],
          "github-copilot": [{ id: "gpt-4o" }],
        },
        { "openai-codex": [], "github-copilot": ["gpt-4o"] },
        "oauth://github-copilot",
      ],
    ] as const) {
      it("binds the first displayed model to " + expected, function () {
        prefs.set("primaryConnectionMode", "oauth");
        prefs.set("oauthModelListCache", JSON.stringify(endpoints));
        prefs.set("oauthModelSelectionCache", JSON.stringify(enabled));
        try {
          const view = getSelectedModelInfo(id);
          assert.equal(view.currentModel, model);
          assert.equal(
            selectedModelProviderCache.get(id),
            view.currentProviderId,
          );
          assert.equal(getSelectedProfileForItem(id).apiBase, expected);
          prefs.set("oauthModelListCache", "{}");
          assert.isEmpty(getSelectedModelInfo(id).currentModel);
          assert.isTrue(getSelectedProfileForItem(id).unavailable);
        } finally {
          selectedModelCache.delete(id);
          selectedModelProviderCache.delete(id);
        }
      });
    }

    it("does not save a replacement when the translation selector refreshes", function () {
      cache({
        public: [{ id: "shared", apiBase: "https://public.invalid/v1" }],
      });
      prefs.set("lastUsedModelName.translate", "shared");
      prefs.set("lastUsedModelProvider.translate", "private");
      global.Zotero.Prefs.set = (k: string, v: string) =>
        prefs.set(k.replace(/^extensions\.zotero\.aidea\./, ""), v);
      const ctl = {
        classList: { remove() {}, toggle() {} },
        style: {},
        dataset: {},
        appendChild() {},
        addEventListener() {},
        querySelectorAll() {
          return [];
        },
      };
      const drop = {
        ...ctl,
        querySelector: () => ctl,
        closest: () => null,
        ownerDocument: {
          createElementNS: () => ({ ...ctl }),
          querySelector: () => null,
        },
      };
      assert.equal(
        populateTranslateModelSelector(drop as unknown as HTMLElement),
        "",
      );
      assert.equal(prefs.get("lastUsedModelProvider.translate"), "private");
    });

    it("blocks a changed address even if the queue still knows the provider and model names", async function () {
      const { resolveQueueModel } =
        await import("../src/modules/pdfTranslator/translationQueueService");
      const { selectedModelRouteCache } =
        await import("../src/modules/contextPanel/state");
      const id = 82001;
      prefs.set("lastUsedModelProvider.translate", "acme");
      prefs.set("lastUsedModelName.translate", "shared");
      cache({
        acme: [
          {
            id: "shared",
            apiBase: "https://first.invalid/v1",
            apiKey: "test-secret",
          },
        ],
      });
      try {
        const task = await resolveQueueModel();
        assert.isNotEmpty(task.routeStamp);
        assert.notInclude(JSON.stringify(task), "first.invalid");
        assert.notInclude(JSON.stringify(task), "test-secret");
        assert.equal(
          getSelectedProfileForItem(id).apiBase,
          "https://first.invalid/v1",
        );
        prefs.set("lastUsedModelRoute.translate", task.routeStamp!);
        // Changing credentials at the same address is legitimate.
        cache({
          acme: [
            {
              id: "shared",
              apiBase: "https://first.invalid/v1/",
              apiKey: "renewed",
            },
          ],
        });
        assert.equal(
          (
            await resolveModelCredentials(
              task.modelName,
              task.providerId,
              task.routeStamp,
            )
          )?.oauthProxy?.apiKey,
          "renewed",
        );
        cache({
          acme: [{ id: "shared", apiBase: "https://second.invalid/v1" }],
        });
        assert.isNull(
          await resolveModelCredentials(
            task.modelName,
            task.providerId,
            task.routeStamp,
          ),
        );
        assert.isEmpty((await resolveQueueModel()).modelName);
        assert.isTrue(getSelectedProfileForItem(id).unavailable);
      } finally {
        selectedModelCache.delete(id);
        selectedModelProviderCache.delete(id);
        selectedModelRouteCache.delete(id);
      }
    });

    it("requires an explicit route for a legacy name shared by two providers", async function () {
      cache({
        a: [{ id: "shared", apiBase: "https://a.invalid" }],
        b: [{ id: "shared", apiBase: "https://b.invalid" }],
      });
      assert.isNull(await resolveModelCredentials("shared"));
    });

    it("does not select the public endpoint after the queued private provider disappears", async function () {
      cache({
        public: [{ id: "shared", apiBase: "https://public.invalid/v1" }],
      });
      assert.isNull(await resolveModelCredentials("shared", "removed-private"));
      let error = "";
      try {
        await resolveModelCredentialsOrThrow("shared", "removed-private");
      } catch (err) {
        error = String(err);
      }
      assert.include(error, "removed-private");
      assert.equal(
        (await resolveModelCredentials("shared"))?.oauthProxy?.apiBase,
        "https://public.invalid/v1",
      );
    });

    it("refuses a stale custom row instead of inheriting the primary profile or a different OAuth route", async function () {
      for (const apiBase of [undefined, "oauth://openai-codex"]) {
        cache({ private: [{ id: "shared", apiBase }] });
        assert.isNull(await resolveModelCredentials("shared", "private"));
      }
    });

    it("accepts a normalized model name only within the same selected provider", async function () {
      cache({
        public: [{ id: "shared", apiBase: "https://public.invalid/v1" }],
        private: [
          {
            id: "Shared",
            apiBase: "https://private.invalid/v1",
            apiKey: "private-fixture",
          },
        ],
      });
      const creds = await resolveModelCredentials("SHARED", "private");
      assert.equal(creds?.modelId, "Shared");
      assert.include(creds?.oauthProxy, {
        apiBase: "https://private.invalid/v1",
        apiKey: "private-fixture",
      });
    });
  });

  describe("author disambiguation", function () {
    function author(first: string, sequence: number) {
      return createAuthor({
        name: `${first} Zhang`,
        givenName: first,
        familyName: "Zhang",
        sequence,
      });
    }

    it("does not merge adjacent Wei and Wen or mix their evidence", function () {
      const wei = author("Wei", 1),
        wen = author("Wen", 2),
        row = author("Wen", 2);
      row.affiliations = ["Research Institute B"];
      const result = mergeAuthors({ creators: [wei, wen] }, [row]);
      assert.lengthOf(result, 2);
      assert.deepEqual(wei.affiliations, []);
      assert.deepEqual(wen.affiliations, row.affiliations);
    });

    it("merges a genuine unambiguous abbreviation but never assigns ambiguous initials to the first author", function () {
      const abbrev = author("W.", 1);
      abbrev.emails = ["author@example.invalid"];
      assert.lengthOf(
        mergeAuthors({ creators: [author("Wei", 1)] }, [abbrev]),
        1,
      );
      for (const creators of [
        [author("Wen", 1), author("Wei", 2)],
        [author("Wei", 1), author("Wen", 2)],
      ]) {
        const rows = mergeAuthors({ creators: [abbrev, ...creators] }, []);
        assert.lengthOf(rows, 3);
        assert.isTrue(creators.every((a) => a.emails.length === 0));
      }
    });
  });
});
