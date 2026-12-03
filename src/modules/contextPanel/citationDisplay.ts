import { renderMarkdown } from "../../utils/markdown";
import { citationLabel, mapCitationText, withoutCitations } from "./citations";
import type { EvidenceRef } from "./document/evidence";

export function renderAnswer(
  target: HTMLElement,
  text: string,
  refs: EvidenceRef[] = [],
) {
  try {
    const byId = new Map(refs.map((ref) => [ref.id, ref]));
    const markdown = mapCitationText(text, (id) =>
      byId.has(id) ? `[source](aidea-cite:${id})` : "",
    );
    target.innerHTML = renderMarkdown(markdown);
    if (!byId.size) return;
    for (const link of target.querySelectorAll<HTMLAnchorElement>(
      'a[href^="aidea-cite:"]',
    )) {
      const id = link.getAttribute("href")!.slice("aidea-cite:".length);
      const ref = byId.get(id);
      if (!ref) continue;
      const label = citationLabel(ref, true);
      if (ref.url && /^https?:\/\//i.test(ref.url)) link.href = ref.url;
      else if (!(
        ref.mention ||
        ref.itemId > 0 ||
        (ref.itemKey && ref.libraryId)
      )) {
        const span = target.ownerDocument!.createElement("span");
        span.className = "llm-citation-marker";
        span.textContent = `(${label})`;
        link.replaceWith(span);
        continue;
      }
      link.classList.add("llm-citation-marker");
      link.textContent = label;
    }
  } catch (err) {
    ztoolkit.log("LLM render error:", err);
    target.textContent = withoutCitations(text);
  }
}
