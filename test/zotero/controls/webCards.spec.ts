import { assert } from "chai";
import { enhanceBubbleLinkCards } from "../../../src/modules/webAccess/cardView";

const labels = {
  sourcesTitle: String,
  expandAll: String,
  collapse: "Collapse",
  preview: "Preview",
  copyLink: "Copy",
  copied: "Copied",
  openInBrowser: "Open",
  switchToLink: "Link",
  switchToCard: "Card",
  loginRequiredHint: "Sign in",
};

describe("web source cards in Zotero", function () {
  it("renders sources and persisted cards before a message is attached", function () {
    const url = "https://example.com/Doc?id=A";
    for (const isUser of [false, true]) {
      const bubble = document.createElementNS(
        "http://www.w3.org/1999/xhtml",
        "div",
      ) as HTMLDivElement;
      assert.isFalse(bubble.isConnected);
      const source = { title: "Saved source", url, domain: "example.com" };
      let opened: string;
      enhanceBubbleLinkCards({
        doc: document,
        bubble,
        isUser,
        urls: [{ url }],
        ...(isUser
          ? {
              cachedCards: [
                {
                  ...source,
                  siteName: "Example",
                  brand: "web" as const,
                  badge: "Web",
                },
              ],
            }
          : { webSources: [source] }),
        handlers: {
          onOpenUrl: (value) => {
            opened = value;
          },
          onCopyUrl: () => true,
        },
        labels,
      });
      const card = bubble.querySelector<HTMLElement>(".llm-link-card")!;
      assert.equal(
        card.querySelector(".llm-link-card-title")?.textContent,
        source.title,
      );
      const action = card.querySelector("button")!;
      for (const key of ["Enter", " "]) {
        const press = () =>
          new document.defaultView!.KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
          });
        opened = "";
        assert.isTrue(action.dispatchEvent(press()));
        assert.equal(opened, "");
        assert.isFalse(card.dispatchEvent(press()));
        assert.equal(opened, url);
      }
      opened = "";
      card.click();
      assert.equal(opened, url);
    }
  });

  it("keeps the expand control attached and reports its state when toggled", function () {
    const bubble = document.createElementNS(
      "http://www.w3.org/1999/xhtml",
      "div",
    ) as HTMLDivElement;
    const sources = [1, 2, 3].map((index) => ({
      title: String(index),
      url: "https://example.com/" + index,
      domain: "example.com",
    }));
    enhanceBubbleLinkCards({
      doc: document,
      bubble,
      isUser: false,
      urls: [],
      webSources: sources,
      handlers: { onOpenUrl: () => {}, onCopyUrl: () => true },
      labels,
    });
    const button = bubble.querySelector<HTMLButtonElement>(
      ".llm-link-cards-more-btn",
    )!;
    assert.equal(button.getAttribute("aria-expanded"), "false");
    for (const expanded of [true, false, true]) {
      button.click();
      assert.strictEqual(
        bubble.querySelector(".llm-link-cards-more-btn"),
        button,
      );
      assert.equal(button.getAttribute("aria-expanded"), String(expanded));
      assert.lengthOf(
        bubble.querySelectorAll(".llm-link-card"),
        expanded ? 3 : 2,
      );
    }
  });
});
