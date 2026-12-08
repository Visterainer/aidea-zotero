import { config } from "../../../../package.json";
import { getPanelLang } from "../i18n";
import type { PanelSkin } from "./registry";
import { createElement } from "../../../utils/domHelpers";
import { mountChristmasProgress } from "./christmasProgress";

const offerKey = `${config.prefsPrefix}.christmas2026.offerAnswered`;
let invitation: HTMLDialogElement | null = null;

export const christmasRibbon: PanelSkin = {
  id: "skin:christmas-ribbon",
  label: (lang) =>
    lang.startsWith("zh")
      ? "圣诞 · 丝绒缎带"
      : lang.startsWith("fa")
        ? "کریسمس · روبان مخملی"
        : "Christmas · Velvet Ribbon",
  mount: mountChristmas,
  offer(win, activate) {
    if (invitation?.isConnected) return true;
    if (Zotero.Prefs.get(offerKey, true)) return false;
    const doc = win.document;
    const zh = getPanelLang().startsWith("zh");
    const dialog = createElement(doc, "dialog", "", {
      id: "aidea-christmas-invitation",
    });
    const title = createElement(doc, "h2", "", {
      id: "aidea-christmas-title",
      textContent: "Merry Christmas",
    });
    const question = createElement(doc, "p", "", {
      id: "aidea-christmas-question",
      textContent: zh
        ? "是否切换到圣诞皮肤？"
        : "Switch to the Christmas skin?",
    });
    const actions = createElement(doc, "div", "aidea-christmas-actions");
    const later = createElement(doc, "button", "", {
      type: "button",
      autofocus: true,
      textContent: zh ? "暂不切换" : "Not now",
    });
    const switchSkin = createElement(doc, "button", "primary", {
      type: "button",
      textContent: zh ? "切换到丝绒缎带" : "Switch to Velvet Ribbon",
    });
    const close = createElement(doc, "button", "close", {
      type: "button",
      textContent: "×",
    });
    close.setAttribute("aria-label", zh ? "关闭" : "Close");
    const stylesheet = createElement(doc, "link", "", {
      rel: "stylesheet",
      href: "chrome://aidea/content/themes/christmas/invitation.css",
    });
    dialog.setAttribute("aria-labelledby", title.id);
    dialog.setAttribute("aria-describedby", question.id);
    actions.append(later, switchSkin);
    dialog.append(stylesheet, close, title, question, actions);
    function answer(accepted: boolean) {
      if (invitation !== dialog) return;
      if (accepted) activate();
      Zotero.Prefs.set(offerKey, true, true);
      dialog.close();
      dialog.remove();
      invitation = null;
    }
    switchSkin.addEventListener("click", () => answer(true));
    later.addEventListener("click", () => answer(false));
    close.addEventListener("click", () => answer(false));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      answer(false);
    });
    doc.documentElement!.append(dialog);
    try {
      dialog.showModal();
      invitation = dialog;
    } catch (error) {
      dialog.remove();
      throw error;
    }
    return true;
  },
  closeOffer(win) {
    if (invitation && invitation.ownerDocument === win.document) {
      invitation.remove();
      invitation = null;
    }
  },
};

function random(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function newFlake(scatter: boolean) {
  const size = random(0.95, 2.4);
  return {
    x: Math.random(),
    progress: scatter ? Math.random() : 0,
    radius: size / 2,
    speed: random(20, 30) * (0.68 + size / 2.4),
    alpha: 0.45 + (size / 2.4) * 0.5,
    drift: random(-65, 65),
    sway: random(5, 32),
    phase: random(0, 2 * Math.PI),
    turns: random(0.65, 1.55) * 2 * Math.PI,
  };
}

function mountChristmas(root: HTMLElement, signal: AbortSignal) {
  const doc = root.ownerDocument!;
  const win = doc.defaultView;
  const icon = root.querySelector<HTMLImageElement>(".llm-header-icon");
  const composer = root.querySelector<HTMLElement>(".llm-input-section");
  const send = root.querySelector<HTMLButtonElement>("#llm-send");
  if (!win || !icon || !send) return;
  const css = createElement(doc, "link", "", {
    rel: "stylesheet",
    href: "chrome://aidea/content/themes/christmas/skin.css",
  });
  root.append(css);
  signal.addEventListener("abort", () => css.remove(), { once: true });

  // The tabs share the same particles. Only the visible area changes.
  const canvas = createElement(doc, "canvas", "aidea-snow");
  canvas.setAttribute("aria-hidden", "true");
  root.append(canvas);
  signal.addEventListener("abort", () => canvas.remove(), { once: true });
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
  const flakes: ReturnType<typeof newFlake>[] = [];
  let visible = false;
  let width = 0;
  let height = 0;
  const media = win.matchMedia("(prefers-reduced-motion: reduce)")!;
  let snowEnabled = !media.matches;
  let raf = 0,
    last = 0;
  const draw = (now: number) => {
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    if (root.dataset.activeTab === "discussion" && composer) {
      const frame = canvas.getBoundingClientRect();
      const box = composer.getBoundingClientRect();
      if (frame.height && box.height) {
        // The shortcut row above the composer can wrap or change height.
        // Use the green frame's current top edge in canvas coordinates.
        const snowLine = Math.floor(
          ((box.top - frame.top) / frame.height) * height,
        );
        ctx.beginPath();
        ctx.rect(0, 0, width, Math.max(0, snowLine));
        ctx.clip();
      }
    }
    ctx.fillStyle = "#f7fcff";
    ctx.strokeStyle = "rgba(74, 111, 131, 0.55)";
    ctx.lineWidth = 0.65;
    for (let i = 0; i < flakes.length; i++) {
      let f = flakes[i];
      f.progress += (dt * f.speed) / (height + 8);
      if (f.progress >= 1) f = flakes[i] = newFlake(false);
      const angle = f.phase + f.turns * f.progress;
      const wind = Math.sin(angle) - Math.sin(f.phase);
      const flutter =
        0.2 *
        (Math.cos(f.phase + 2.3 * f.turns * f.progress) - Math.cos(f.phase));
      const x = f.x * width + f.drift * f.progress + f.sway * (wind + flutter);
      ctx.globalAlpha = f.alpha;
      ctx.beginPath();
      ctx.arc(x, f.progress * (height + 8) - 4, f.radius, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    raf = win.requestAnimationFrame(draw);
  };
  const sync = () => {
    if (
      !signal.aborted &&
      snowEnabled &&
      !doc.hidden &&
      ctx &&
      visible &&
      width &&
      height
    ) {
      if (!raf) raf = win.requestAnimationFrame(draw);
    } else {
      win.cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      ctx?.clearRect(0, 0, width, height);
    }
  };
  const resize = new win.ResizeObserver(() => {
    const scale = Math.min(win.devicePixelRatio || 1, 2);
    width = root.clientWidth;
    height = root.clientHeight;
    const pixelWidth = Math.round(width * scale);
    const pixelHeight = Math.round(height * scale);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx?.setTransform(scale, 0, 0, scale, 0, 0);
    if (width && height) {
      const count = Math.min(320, Math.ceil((width * height) / 1500));
      while (flakes.length < count) flakes.push(newFlake(true));
      flakes.length = count;
    }
    sync();
  });
  const visibility = new win.IntersectionObserver(
    (entries: IntersectionObserverEntry[]) => {
      visible = entries[entries.length - 1].isIntersecting;
      sync();
    },
  );
  resize.observe(root);
  visibility.observe(root);
  const saved = new Map(
    ["role", "title", "aria-label", "aria-pressed", "tabindex"].map(
      (key) => [key, icon.getAttribute(key)] as const,
    ),
  );
  icon.setAttribute("role", "button");
  icon.tabIndex = 0;
  function updateSnow(on: boolean) {
    snowEnabled = on;
    const label = root.lang.startsWith("zh")
      ? "飘落细雪"
      : root.lang.startsWith("fa")
        ? "بارش برف"
        : "Falling snow";
    icon!.title = label;
    icon!.setAttribute("aria-label", label);
    icon!.setAttribute("aria-pressed", String(on));
    sync();
  }
  updateSnow(snowEnabled);
  icon.addEventListener("click", () => updateSnow(!snowEnabled), { signal });
  icon.addEventListener(
    "keydown",
    (event) => {
      const e = event as KeyboardEvent;
      if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
        e.preventDefault();
        updateSnow(!snowEnabled);
      }
    },
    { signal },
  );
  const clearThrows = mountSnowballThrows(root, send, media, signal);
  mountChristmasProgress(root, signal);
  media.addEventListener(
    "change",
    () => {
      updateSnow(!media.matches);
      if (media.matches) clearThrows();
    },
    { signal },
  );
  doc.addEventListener(
    "visibilitychange",
    () => {
      sync();
      if (doc.hidden) clearThrows();
    },
    { signal },
  );
  signal.addEventListener(
    "abort",
    () => {
      resize.disconnect();
      visibility.disconnect();
      win.cancelAnimationFrame(raf);
      clearThrows();
      for (const [key, value] of saved) {
        if (value === null) icon.removeAttribute(key);
        else icon.setAttribute(key, value);
      }
    },
    { once: true },
  );
}

// Refreshing the chat can replace every wrapper during a single flight.
function mountSnowballThrows(
  root: HTMLElement,
  send: HTMLElement,
  media: MediaQueryList,
  signal: AbortSignal,
) {
  const doc = root.ownerDocument!;
  const win = doc.defaultView!;
  const box = root.querySelector<HTMLElement>("#llm-chat-box")!;
  const layer = createElement(doc, "div", "aidea-snowball-layer");
  layer.setAttribute("aria-hidden", "true");
  root.append(layer);
  signal.addEventListener("abort", () => layer.remove(), { once: true });
  const flights = new Map<HTMLElement, number>();

  function burst(x: number, y: number) {
    for (let i = 0; i < 12; i++) {
      const dot = createElement(doc, "span", "aidea-snowburst");
      dot.style.left = x + "px";
      dot.style.top = y + "px";
      dot.style.width = dot.style.height = random(2, 5) + "px";
      layer.append(dot);
      const angle = (2 * Math.PI * i) / 12;
      const radius = random(12, 28);
      dot.animate(
        [
          { transform: "translate(-50%, -50%)" },
          {
            transform: `translate(${radius * Math.cos(angle)}px, ${radius * Math.sin(angle)}px)`,
            opacity: 0,
          },
        ],
        { duration: 350, easing: "ease-out" },
      ).onfinish = () => dot.remove();
    }
  }

  box.addEventListener(
    "aidea-user-message-rendered",
    (event: Event) => {
      const id = (event as CustomEvent<number>).detail;
      if (!Number.isSafeInteger(id) || id <= 0 || media.matches || doc.hidden)
        return;
      const selector = `.llm-message-wrapper.user[data-message-id="${id}"] > .llm-bubble.user`;
      let bubble = box.querySelector<HTMLElement>(selector);
      if (!bubble) return;
      // The busy state replaces Send with Cancel in the same toolbar slot.
      const sourceButton = send.clientWidth
        ? send
        : root.querySelector<HTMLElement>("#llm-cancel");
      const source = sourceButton?.getBoundingClientRect();
      if (!source?.width || !source.height) return;
      const origin = layer.getBoundingClientRect();
      const x0 = source.left + source.width / 2 - origin.left;
      const y0 = source.top + source.height / 2 - origin.top;
      const ball = createElement(doc, "span", "aidea-snowball");
      ball.hidden = true;
      layer.append(ball);
      const queued = win.performance!.now();
      let started: number | undefined;

      function finish() {
        flights.delete(ball);
        ball.remove();
      }
      function frame(now: number) {
        if (!box.isConnected || doc.hidden || media.matches) return finish();
        if (!bubble?.isConnected)
          bubble = box.querySelector<HTMLElement>(selector);
        if (!bubble || !box.contains(bubble)) return finish();
        const target = bubble.getBoundingClientRect();
        const viewport = box.getBoundingClientRect();
        const plane = layer.getBoundingClientRect();
        const left = Math.max(target.left, viewport.left, plane.left, 0);
        const right = Math.min(
          target.right,
          viewport.right,
          plane.right,
          win.innerWidth,
        );
        const top = Math.max(target.top, viewport.top, plane.top, 0);
        const bottom = Math.min(
          target.bottom,
          viewport.bottom,
          plane.bottom,
          win.innerHeight,
        );
        if (right <= left || bottom <= top) {
          // Bottom-follow can settle a few frames after the new row renders.
          if (started !== undefined || now - queued > 350) return finish();
        } else {
          started ??= now;
          ball.hidden = false;
          const endX = right - Math.min(22, (right - left) / 2) - plane.left;
          const endY = (top + bottom) / 2 - plane.top;
          const elapsed = Math.min(1, (now - started) / 650);
          if (elapsed === 1) {
            finish();
            burst(endX, endY);
            return;
          }
          const t = elapsed * elapsed * (3 - 2 * elapsed);
          const u = 1 - t;
          const cx = Math.min(x0, endX) - Math.min(140, plane.width / 4);
          const cy = Math.min(y0, endY) - 75;
          const x = u * u * x0 + 2 * u * t * cx + t * t * endX;
          const y = u * u * y0 + 2 * u * t * cy + t * t * endY;
          ball.style.transform = `translate(${x - 15}px, ${y - 15}px) rotate(${-240 * t}deg) scale(${1 - 0.35 * t})`;
        }
        flights.set(ball, win.requestAnimationFrame(frame));
      }
      flights.set(ball, win.requestAnimationFrame(frame));
    },
    { signal },
  );
  return () => {
    for (const raf of flights.values()) win.cancelAnimationFrame(raf);
    flights.clear();
    for (const animation of layer.getAnimations({ subtree: true }))
      animation.cancel();
    layer.replaceChildren();
  };
}
