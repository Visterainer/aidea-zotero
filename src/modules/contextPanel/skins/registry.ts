import { getPanelDisposeSignal } from "../heightSync";
import { christmasRibbon } from "./christmas";

export interface PanelSkin {
  id: `skin:${string}`;
  label: (lang: string) => string;
  offer?: (win: Window, activate: () => void) => boolean;
  closeOffer?: (win: Window) => void;
  mount: (root: HTMLElement, signal: AbortSignal) => void;
}

// Remove a pack from this list to retire it. Its saved IDs then resolve to "default".
export const panelSkins: readonly PanelSkin[] = [christmasRibbon];

export function findPanelSkin(id: unknown) {
  return panelSkins.find((skin) => skin.id === id);
}

const mounted = new WeakMap<
  Element,
  {
    root: HTMLElement;
    id: string;
    dispose: () => void;
  }
>();

export function syncPanelSkin(root: HTMLElement, id: string) {
  if (root.id !== "llm-main" || !root.parentElement) return;
  const host = root.parentElement;
  const previous = mounted.get(host);
  if (previous?.root === root && previous.id === id) return;
  previous?.dispose();
  const skin = findPanelSkin(id);
  if (!skin) return;

  const controller = new root.ownerDocument!.defaultView!.AbortController();
  const hostSignal = getPanelDisposeSignal(root);
  const dispose = () => {
    controller.abort();
    hostSignal?.removeEventListener("abort", dispose);
    mounted.delete(host);
  };
  hostSignal?.addEventListener("abort", dispose, { once: true });
  mounted.set(host, { root, id, dispose });
  try {
    skin.mount(root, controller.signal);
  } catch (error) {
    dispose();
    Zotero.debug(`AIdea: failed to mount ${id}: ${error}`);
  }
}
