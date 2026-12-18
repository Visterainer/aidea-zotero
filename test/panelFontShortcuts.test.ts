import { assert } from "chai";
import {
  installPanelFontShortcuts,
  removePanelFontShortcuts,
} from "../src/modules/contextPanel/panelFontShortcuts";
import {
  panelFontScalePercent,
  setPanelFontScalePercent,
} from "../src/modules/contextPanel/state";
import { FONT_SCALE_DEFAULT_PERCENT } from "../src/modules/contextPanel/constants";

describe("panel font shortcut lifecycle", function () {
  it("handles each command once across three reloads and ignores keys outside panels", function () {
    let writes = 0;
    const original = panelFontScalePercent;
    const panel = {
      closest: () => panel,
      style: {
        setProperty() {
          writes++;
        },
      },
    };
    const listeners = new Map<string, Set<(event: any) => void>>();
    const doc = {
      activeElement: panel,
      querySelectorAll: () => [panel],
      addEventListener(type: string, fn: any, capture: boolean) {
        assert.isTrue(capture);
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: any, capture: boolean) {
        if (capture) listeners.get(type)?.delete(fn);
      },
    } as unknown as Document;
    const dispatch = (type: string, key: string, target: unknown) => {
      let consumed = 0;
      for (const fn of listeners.get(type) || [])
        fn({
          type,
          target,
          key,
          metaKey: true,
          preventDefault() {
            consumed++;
          },
          stopPropagation() {},
        });
      return consumed;
    };
    try {
      for (let i = 0; i < 3; i++) {
        installPanelFontShortcuts(doc);
        installPanelFontShortcuts(doc);
        assert.equal(dispatch("keydown", "+", {}), 0);
        assert.equal(dispatch("keydown", "+", panel), 1);
        assert.equal(dispatch("keydown", "-", panel), 1);
        assert.equal(dispatch("command", "", { id: "cmd_fullZoomReset" }), 1);
        assert.equal(panelFontScalePercent, FONT_SCALE_DEFAULT_PERCENT);
        removePanelFontShortcuts(i % 2 ? doc : undefined);
        assert.equal(dispatch("keydown", "+", panel), 0);
        assert.equal(dispatch("command", "", { id: "cmd_fullZoomReduce" }), 0);
      }
      assert.equal(writes, 9);
    } finally {
      removePanelFontShortcuts();
      setPanelFontScalePercent(original);
    }
  });
});
