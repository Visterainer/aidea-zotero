import {
  FONT_SCALE_MIN_PERCENT,
  FONT_SCALE_MAX_PERCENT,
  FONT_SCALE_STEP_PERCENT,
  FONT_SCALE_DEFAULT_PERCENT,
} from "./constants";
import { panelFontScalePercent, setPanelFontScalePercent } from "./state";
import { clampNumber } from "./textUtils";
import { applyPanelFontScale } from "./prefHelpers";

const shortcuts = new Map<Document, () => void>();
export function installPanelFontShortcuts(panelDoc: Document): void {
  if (shortcuts.has(panelDoc)) return;
  // The library panel and every reader-tab panel live in this one
  // document, so resolve the panel from the event instead of taking the
  // first #llm-main.
  const isEventWithinActivePanel = (event: Event) => {
    const closestPanel = (node: unknown) =>
      ((node as Element | null)?.closest?.(
        "#llm-main",
      ) as HTMLElement | null) || null;
    return event.type === "command"
      ? closestPanel(panelDoc.activeElement)
      : closestPanel(event.target);
  };

  const applyDelta = (
    event: Event,
    delta: number | null,
    reset: boolean = false,
  ) => {
    if (!reset && delta === null) return;
    const panel = isEventWithinActivePanel(event);
    if (!panel) return;
    setPanelFontScalePercent(
      reset
        ? FONT_SCALE_DEFAULT_PERCENT
        : clampNumber(
            panelFontScalePercent + (delta || 0),
            FONT_SCALE_MIN_PERCENT,
            FONT_SCALE_MAX_PERCENT,
          ),
    );
    event.preventDefault();
    event.stopPropagation();
    // The scale is one shared setting: keep every open panel in step.
    for (const node of Array.from(panelDoc.querySelectorAll("#llm-main"))) {
      applyPanelFontScale(node as HTMLElement);
    }
  };

  const onKeyDown = (e: Event) => {
    const ke = e as KeyboardEvent;
    if (!(ke.metaKey || ke.ctrlKey) || ke.altKey) return;

    if (
      ke.key === "+" ||
      ke.key === "=" ||
      ke.code === "Equal" ||
      ke.code === "NumpadAdd"
    ) {
      applyDelta(ke, FONT_SCALE_STEP_PERCENT);
    } else if (
      ke.key === "-" ||
      ke.key === "_" ||
      ke.code === "Minus" ||
      ke.code === "NumpadSubtract"
    ) {
      applyDelta(ke, -FONT_SCALE_STEP_PERCENT);
    } else if (
      ke.key === "0" ||
      ke.code === "Digit0" ||
      ke.code === "Numpad0"
    ) {
      applyDelta(ke, null, true);
    }
  };

  // Some platforms route Cmd/Ctrl +/- through zoom commands instead of keydown.
  const onCommand = (e: Event) => {
    const target = e.target as Element | null;
    const commandId = target?.id || "";
    if (
      commandId === "cmd_fullZoomEnlarge" ||
      commandId === "cmd_textZoomEnlarge"
    ) {
      applyDelta(e, FONT_SCALE_STEP_PERCENT);
    } else if (
      commandId === "cmd_fullZoomReduce" ||
      commandId === "cmd_textZoomReduce"
    ) {
      applyDelta(e, -FONT_SCALE_STEP_PERCENT);
    } else if (
      commandId === "cmd_fullZoomReset" ||
      commandId === "cmd_textZoomReset"
    ) {
      applyDelta(e, null, true);
    }
  };

  panelDoc.addEventListener("keydown", onKeyDown, true);
  panelDoc.addEventListener("command", onCommand, true);
  shortcuts.set(panelDoc, () => {
    panelDoc.removeEventListener("keydown", onKeyDown, true);
    panelDoc.removeEventListener("command", onCommand, true);
  });
}

export function removePanelFontShortcuts(doc?: Document): void {
  for (const [owner, remove] of shortcuts) {
    if (doc && owner !== doc) continue;
    shortcuts.delete(owner);
    try {
      remove();
    } catch {
      /* a closed window may already be torn down */
    }
  }
}
