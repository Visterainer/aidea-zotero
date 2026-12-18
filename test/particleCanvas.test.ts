import { assert } from "chai";
import {
  positionParticleCanvas,
  resizeParticleCanvas,
} from "../src/modules/contextPanel/skins/particleCanvas";

describe("Christmas particle backing canvas", function () {
  it("does not grow the panel while CSS loads or exceed the budget during a resize", function () {
    let width = 300,
      height = 150;
    const sizes: number[] = [];
    const canvas = {
      style: {},
      get width() {
        return width;
      },
      get height() {
        return height;
      },
      set width(n: number) {
        width = n;
        sizes.push(width * height);
      },
      set height(n: number) {
        height = n;
        sizes.push(width * height);
      },
    } as HTMLCanvasElement;
    const scales: number[] = [];
    const ctx = {
      setTransform: (scale: number) => {
        scales.push(scale);
      },
    } as CanvasRenderingContext2D;
    positionParticleCanvas(canvas);
    assert.include(canvas.style, {
      position: "absolute",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
    });
    for (const [w, h] of [
      [1000, 20000],
      [20000, 1000],
      [4096, 4096],
      [0, 0],
      [320, 760],
    ]) {
      resizeParticleCanvas(canvas, ctx, w, h, 3);
      assert.isAtMost(Math.max(width, height), 8192);
      assert.isAtLeast(Math.min(width, height), 1);
    }
    assert.isAtMost(Math.max(...sizes), 8388608);
    assert.isTrue(scales.every((v) => v > 0 && v <= 2));
    const changes = sizes.length;
    resizeParticleCanvas(canvas, ctx, 320, 760, 3);
    resizeParticleCanvas(canvas, ctx, NaN, 760, 3);
    resizeParticleCanvas(canvas, null, 999, 999, 1);
    assert.equal(sizes.length, changes);
    assert.equal(width, 640);
    assert.equal(height, 1520);
  });
});
