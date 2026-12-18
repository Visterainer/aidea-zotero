// A skin stylesheet can arrive a frame later, or be unloaded before a
// detached panel finishes resizing. Never let backing pixels drive layout.
export function positionParticleCanvas(canvas: HTMLCanvasElement) {
  Object.assign(canvas.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
  });
}

export function resizeParticleCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D | null,
  width: number,
  height: number,
  dpr: number,
) {
  if (
    !ctx ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 0 ||
    height < 0
  )
    return;
  // Cap both dimensions and total memory on very tall, high-DPI panels.
  const scale = Math.min(
    Number.isFinite(dpr) && dpr > 0 ? dpr : 1,
    2,
    8192 / Math.max(width, height, 1),
    Math.sqrt(8_388_608 / Math.max(width * height, 1)),
  );
  const w = Math.max(1, Math.floor(width * scale));
  const h = Math.max(1, Math.floor(height * scale));
  if (canvas.width !== w || canvas.height !== h) {
    // Avoid a transient oversized buffer on a portrait/landscape swap.
    if (canvas.height > h) canvas.height = h;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
}
