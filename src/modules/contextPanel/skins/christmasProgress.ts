import { createElement } from "../../../utils/domHelpers";

type Spark = {
  born: number;
  life: number;
  origin: number | null;
  major: boolean;
  fleck: boolean;
  side: number;
  rise: number;
  reach: number;
  radius: number;
  color: string;
};

const beat = 1.03;

function burst(at: number, pulse: number): Spark[] {
  return Array.from({ length: 9 }, (_, i) => {
    const major = i === 0 || i === 2 || i === 5;
    const upper = (i + pulse) % 4 !== 1;
    return {
      born: at + (i < 5 ? 0 : 0.26) + Math.random() * 0.1,
      life: (major ? 0.94 : 0.63) + Math.random() * 0.16,
      origin: null,
      major,
      fleck: i === 4 || i === 7,
      side: (pulse + i) % 2 ? 1 : -1,
      rise:
        (upper ? -1 : 1) *
        (major ? 10 + Math.random() * 5 : 5 + Math.random() * 8),
      reach: (major ? 33 : 17) + Math.random() * 12,
      radius: major ? 5.55 + Math.random() * 0.95 : 2 + Math.random() * 1.35,
      color: i % 2 ? "#d5ad67" : "#b58648",
    };
  });
}

function drawStar(ctx: CanvasRenderingContext2D, spark: Spark, radius: number) {
  ctx.beginPath();
  if (spark.fleck) {
    ctx.arc(0, 0, 0.95, 0, 2 * Math.PI);
  } else {
    const points = spark.major ? 5 : 4;
    for (let i = 0; i < points * 2; i++) {
      const angle = (i * Math.PI) / points - Math.PI / 2;
      const length = i % 2 ? radius * (spark.major ? 0.45 : 0.21) : radius;
      const x = Math.cos(angle) * length;
      const y = Math.sin(angle) * length;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.fillStyle = spark.major ? "#eec475" : spark.color;
  ctx.fill();
  if (!spark.major) return;
  ctx.strokeStyle = "#ab7b3a";
  ctx.lineWidth = 0.5;
  ctx.stroke();
  // Two facets keep the five-point foil star legible on both panel backgrounds.
  ctx.beginPath();
  ctx.moveTo(0, -radius + 0.4);
  ctx.lineTo(0, 0);
  ctx.lineTo(-radius * 0.26, -radius * 0.32);
  ctx.fillStyle = "#fff5c9";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(radius * 0.54, radius * 0.78);
  ctx.lineTo(0, radius * 0.42);
  ctx.fillStyle = "#be8a45";
  ctx.fill();
}

export function mountChristmasProgress(root: HTMLElement, signal: AbortSignal) {
  const doc = root.ownerDocument!;
  const win = doc.defaultView;
  const bar = root.querySelector<HTMLElement>(".llm-tr-progress-bar");
  if (!win || !bar || signal.aborted) return;

  const stage = createElement(doc, "div", "aidea-progress-stage");
  stage.setAttribute("aria-hidden", "true");
  const rail = createElement(doc, "div", "aidea-progress-rail");
  const ribbon = createElement(doc, "div", "aidea-progress-ribbon");
  const gift = createElement(doc, "img", "aidea-progress-gift", {
    alt: "",
    src: "chrome://aidea/content/themes/christmas/progress-gift.svg",
    draggable: false,
  });
  const canvas = createElement(doc, "canvas", "aidea-progress-stars");
  rail.append(ribbon, gift);
  stage.append(rail, canvas);
  bar.prepend(stage);

  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
  const motion = win.matchMedia("(prefers-reduced-motion: reduce)")!;
  const section = root.querySelector("#llm-tr-sec-exec-toggle");
  let width = 0,
    height = 0,
    railLeft = 0,
    railWidth = 0;
  let rtl = false,
    inView = false;
  let frame = 0,
    last = 0,
    time = 0,
    lastPulse = -1;
  let percent = 0,
    from = 0,
    target = 0,
    changedAt = 0;
  let sparks: Spark[] = [];

  function position(value: number) {
    const fraction = rtl ? 1 - value / 100 : value / 100;
    return railLeft + railWidth * fraction;
  }

  function paintSparks(head: number) {
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    const pulse = Math.floor(time / beat);
    if (pulse !== lastPulse) {
      sparks.push(...burst(pulse * beat, pulse));
      lastPulse = pulse;
    }
    sparks = sparks.filter((spark) => time - spark.born < spark.life);
    for (const spark of sparks) {
      const age = time - spark.born;
      if (age <= 0) continue;
      // Capture the real marker position when this star leaves the bow.
      spark.origin ??= percent;
      const origin = position(spark.origin);
      const side = origin < 52 ? 1 : origin > width - 52 ? -1 : spark.side;
      const u = age / spark.life;
      const startX = origin + (head - origin) * 0.73 + side * 6;
      const startY = height / 2 - (spark.rise < 0 ? 5 : 0);
      const x = (p: number) => startX + side * spark.reach * p * (2 - p);
      const y = (p: number) =>
        startY + spark.rise * Math.sin(Math.PI * 0.88 * p) + 1.7 * p * p;
      ctx.save();
      ctx.globalAlpha = Math.min(1, age / 0.09) * (1 - u ** 2.7);
      if (spark.major) {
        const back = Math.max(0, u - 0.24),
          mid = (u + back) / 2;
        ctx.beginPath();
        ctx.moveTo(x(back), y(back));
        ctx.quadraticCurveTo(
          x(mid),
          2 * y(mid) - (y(back) + y(u)) / 2,
          x(u),
          y(u),
        );
        ctx.strokeStyle = "#c69c59";
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
      ctx.translate(x(u), y(u));
      ctx.rotate(
        ((spark.major ? side * (6 + 40 * u) : 8 + 14 * u) * Math.PI) / 180,
      );
      drawStar(ctx, spark, spark.radius * (1 - 0.13 * u));
      ctx.restore();
    }
  }

  function place(value: number) {
    percent = value;
    stage.style.setProperty("--aidea-progress", value + "%");
  }

  function tick(now: number) {
    time += last ? Math.min((now - last) / 1000, 0.12) : 0;
    last = now;
    const fraction = Math.max(0, Math.min(1, (now - changedAt) / 320));
    if (percent !== target)
      place(
        fraction === 1
          ? target
          : from + (target - from) * (1 - (1 - fraction) ** 3),
      );
    const length = (railWidth * percent) / 100;
    const gleam = -74 + (length + 82) * ((time % 2.9) / 2.9);
    stage.style.setProperty("--aidea-progress-gleam", gleam + "px");
    const impulse = (time % beat) / 0.3;
    const flex = impulse < 1 ? Math.sin(Math.PI * impulse) ** 2 : 0;
    stage.style.setProperty("--aidea-progress-lift", -0.5 * flex + "px");
    stage.style.setProperty("--aidea-progress-tilt", -2.5 * flex + "deg");
    paintSparks(position(percent));
    frame = win!.requestAnimationFrame(tick);
  }

  function sync() {
    if (signal.aborted) return;
    const raw = Number(bar!.getAttribute("aria-valuenow"));
    const next = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
    section?.setAttribute(
      "data-aidea-progress-label",
      bar!.getAttribute("aria-valuetext") || Math.round(next) + "%",
    );
    const animating =
      bar!.dataset.progressState === "running" &&
      inView &&
      width > 0 &&
      height > 0 &&
      !motion.matches &&
      !doc.hidden &&
      root.dataset.activeTab === "translate" &&
      section?.getAttribute("aria-expanded") !== "false";
    if (next !== target) {
      from = percent;
      changedAt = win!.performance!.now();
      if (next < target) {
        place(next);
        time = last = 0;
        lastPulse = -1;
        sparks = [];
      }
      target = next;
    }
    if (animating) {
      if (!frame) frame = win!.requestAnimationFrame(tick);
      return;
    }
    win!.cancelAnimationFrame(frame);
    frame = last = time = 0;
    lastPulse = -1;
    sparks = [];
    place(target);
    ctx?.clearRect(0, 0, width, height);
    stage.style.setProperty("--aidea-progress-gleam", "-80px");
    stage.style.setProperty("--aidea-progress-lift", "0px");
    stage.style.setProperty("--aidea-progress-tilt", "0deg");
  }

  const resize = new win.ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    railLeft = rail.offsetLeft;
    railWidth = rail.clientWidth;
    rtl = win.getComputedStyle(rail)?.direction === "rtl";
    const scale = Math.min(win.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx?.setTransform(scale, 0, 0, scale, 0, 0);
    sync();
  });
  const visibility = new win.IntersectionObserver(
    (entries: IntersectionObserverEntry[]) => {
      inView = entries[entries.length - 1].isIntersecting;
      sync();
    },
  );
  const observer = new win.MutationObserver(sync);
  observer.observe(bar, {
    attributes: true,
    attributeFilter: ["aria-valuenow", "aria-valuetext", "data-progress-state"],
  });
  observer.observe(root, {
    attributes: true,
    attributeFilter: ["data-active-tab"],
  });
  if (section)
    observer.observe(section, {
      attributes: true,
      attributeFilter: ["aria-expanded"],
    });
  resize.observe(canvas);
  visibility.observe(stage);
  motion.addEventListener("change", sync, { signal });
  doc.addEventListener("visibilitychange", sync, { signal });
  signal.addEventListener(
    "abort",
    () => {
      resize.disconnect();
      visibility.disconnect();
      observer.disconnect();
      win.cancelAnimationFrame(frame);
      section?.removeAttribute("data-aidea-progress-label");
      stage.remove();
    },
    { once: true },
  );
  sync();
}
