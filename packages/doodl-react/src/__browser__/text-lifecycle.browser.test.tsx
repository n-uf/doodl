/**
 * The inline text editor's edges, on `<Doodl>` and on `PageAnnotationLayer`
 * (real Chromium):
 *
 * - the layer's controller is re-created (the page size changes) or the layer
 *   goes away while an editor is open: the text is not lost;
 * - placed text that sits past the edge comes back exactly after Escape, and a
 *   double-click then Enter with no change does not move it;
 * - a double-click opens only text that is editable;
 * - a render that changes `textStyle` and `onTextStyleChange` together reports
 *   to the new callback.
 */

import { userEvent } from "@vitest/browser/context";
import {
  createTextShape,
  DEFAULT_TEXT_STYLE,
  registerBuiltinShapes,
  type DrawShape,
  type DrawTool,
  type TextShape,
  type TextStyle,
} from "@n-uf/doodl";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";
import type { PageAnnotationController } from "../page-annotation-controller";
import { PageAnnotationLayer } from "../page-annotation-layer";

registerBuiltinShapes();

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0;width:600px;height:400px";
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

const canvas = (): HTMLCanvasElement => host.querySelector("canvas")!;
const editor = (): HTMLElement | null =>
  host.querySelector<HTMLElement>("[contenteditable]");

/**
 * Only the double-click event. The two clicks of a real double-click come
 * first, and the core's select tool re-enforces the bounds on a click of
 * selected text (it moves text that sits past the edge, a core matter), which
 * would hide what the editor's own cancel and commit do.
 */
function dblclickEvent(c: HTMLCanvasElement, x: number, y: number): void {
  const r = c.getBoundingClientRect();
  c.dispatchEvent(
    new MouseEvent("dblclick", {
      bubbles: true,
      clientX: r.left + x,
      clientY: r.top + y,
    })
  );
}

/** 12 monospace letters at 20 px are about 144 wide: from x = 250 on a 300 wide page they run past the edge */
const wide = (behavior?: TextShape["behavior"]): TextShape => ({
  ...createTextShape("abcdefghijkl", 250, 80, {
    fontSize: 20,
    fontFamily: "monospace",
    style: { ...DEFAULT_TEXT_STYLE, fill: "#000000" },
  }),
  id: "edge",
  ...(behavior ? { behavior } : null),
});

const placed = (): TextShape => ({
  ...createTextShape("old words", 60, 80, {
    fontSize: 22,
    fontFamily: "monospace",
    maxWidth: 400,
    style: { ...DEFAULT_TEXT_STYLE, fill: "#cc0000" },
  }),
  id: "keep",
  rotation: 0,
});

// ---------------------------------------------------------------------------
// PageAnnotationLayer
// ---------------------------------------------------------------------------

interface LayerProps {
  pageWidth?: number;
  tool?: DrawTool;
  textStyle?: Partial<TextStyle>;
  onTextStyleChange?: (s: TextStyle) => void;
  show?: boolean;
  enabled?: boolean;
  initial?: DrawShape[];
}

const layerSeen = {
  shapes: [] as DrawShape[],
  controller: null as PageAnnotationController | null,
  /** What a host does to its own shapes (not through the layer) */
  setHostShapes: (() => {}) as (shapes: DrawShape[]) => void,
};

function LayerHarness(props: LayerProps): React.ReactElement {
  const [shapes, setShapes] = useState<DrawShape[]>(props.initial ?? []);
  layerSeen.shapes = shapes;
  layerSeen.setHostShapes = setShapes;
  return (
    <div style={{ position: "relative", width: 600, height: 400 }}>
      {props.show !== false && (
        <PageAnnotationLayer
          pageWidth={props.pageWidth ?? 300}
          pageHeight={200}
          enabled={props.enabled}
          scale={1}
          tool={props.tool ?? "select"}
          textStyle={props.textStyle}
          onTextStyleChange={props.onTextStyleChange}
          shapes={shapes}
          onShapesChange={setShapes}
          controllerRef={{
            get current() {
              return layerSeen.controller;
            },
            set current(c) {
              layerSeen.controller = c;
            },
          }}
        />
      )}
    </div>
  );
}

async function mountLayer(props: LayerProps): Promise<void> {
  layerSeen.shapes = [];
  layerSeen.controller = null;
  flushSync(() => root.render(<LayerHarness {...props} />));
  await nextFrames(4);
}
function updateLayer(props: LayerProps): void {
  flushSync(() => root.render(<LayerHarness {...props} />));
}
const layerTexts = (): TextShape[] =>
  layerSeen.shapes.filter((s): s is TextShape => s.type === "text");

describe("PageAnnotationLayer: the controller goes while an editor is open", () => {
  it("re-created for a new page size, placed text: the typed words are kept", async () => {
    const shape = placed();
    await mountLayer({ initial: [shape] });
    await userEvent.dblClick(canvas(), { position: { x: 72, y: 88 } });
    await nextFrames(2);
    expect(editor()).not.toBeNull();
    expect(layerTexts()).toHaveLength(0);
    await userEvent.keyboard("changed words");
    const before = layerSeen.controller;
    updateLayer({ pageWidth: 320, initial: [shape] });
    await nextFrames(6);
    expect(layerSeen.controller).not.toBe(before);
    expect(layerTexts()).toStrictEqual([{ ...shape, text: "changed words" }]);
    expect(editor()).toBeNull();
    // and the new controller has it
    expect(layerSeen.controller!.getShapes()).toStrictEqual([
      { ...shape, text: "changed words" },
    ]);
  });

  it("re-created, new text typed: it is kept", async () => {
    await mountLayer({ tool: "text", textStyle: { fontFamily: "monospace" } });
    const overlay = host.querySelector<HTMLElement>("div[style*='z-index: 15']")!;
    await userEvent.click(overlay, { position: { x: 100, y: 60 } });
    await nextFrames(2);
    await userEvent.keyboard("typed so far");
    updateLayer({ pageWidth: 320, tool: "text", textStyle: { fontFamily: "monospace" } });
    await nextFrames(6);
    expect(layerTexts().map((s) => s.text)).toStrictEqual(["typed so far"]);
  });

  it("the layer unmounts: placed text is not lost, new text is kept", async () => {
    const shape = placed();
    await mountLayer({ initial: [shape] });
    await userEvent.dblClick(canvas(), { position: { x: 72, y: 88 } });
    await nextFrames(2);
    await userEvent.keyboard("last words");
    updateLayer({ show: false, initial: [shape] });
    await nextFrames(4);
    expect(layerTexts()).toStrictEqual([{ ...shape, text: "last words" }]);
  });
});

describe("PageAnnotationLayer: the layer is disabled while an editor is open", () => {
  it("placed text: the typed words are kept", async () => {
    const shape = placed();
    await mountLayer({ initial: [shape] });
    await userEvent.dblClick(canvas(), { position: { x: 72, y: 88 } });
    await nextFrames(2);
    await userEvent.keyboard("typed before");
    updateLayer({ enabled: false, initial: [shape] });
    await nextFrames(4);
    expect(editor()).toBeNull();
    expect(layerTexts()).toStrictEqual([{ ...shape, text: "typed before" }]);
  });

  it("new text: it is kept", async () => {
    await mountLayer({ tool: "text", textStyle: { fontFamily: "monospace" } });
    const overlay = host.querySelector<HTMLElement>("div[style*='z-index: 15']")!;
    await userEvent.click(overlay, { position: { x: 100, y: 60 } });
    await nextFrames(2);
    await userEvent.keyboard("new and typed");
    updateLayer({ enabled: false, tool: "text", textStyle: { fontFamily: "monospace" } });
    await nextFrames(4);
    expect(layerTexts().map((s) => s.text)).toStrictEqual(["new and typed"]);
  });
});

describe("PageAnnotationLayer: enabled again after a change while it was off", () => {
  const typeNewText = async (word: string): Promise<void> => {
    const overlay = host.querySelector<HTMLElement>("div[style*='z-index: 15']")!;
    await userEvent.click(overlay, { position: { x: 100, y: 150 } });
    await nextFrames(2);
    await userEvent.keyboard(word);
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
  };
  const props = (enabled: boolean, initial: DrawShape[]): LayerProps => ({
    enabled,
    initial,
    tool: "text",
    textStyle: { fontFamily: "monospace", fontSize: 18 },
  });

  it("the text kept when it was disabled is there after one more edit", async () => {
    const shape = placed();
    await mountLayer({ ...props(true, [shape]), tool: "select" });
    await userEvent.dblClick(canvas(), { position: { x: 72, y: 88 } });
    await nextFrames(2);
    await userEvent.keyboard("kept on disable");
    updateLayer({ ...props(false, [shape]), tool: "select" });
    await nextFrames(4);
    expect(layerTexts().map((s) => s.text)).toStrictEqual(["kept on disable"]);

    updateLayer(props(true, [shape]));
    await nextFrames(6);
    await typeNewText("after");
    const hostTexts = layerTexts().map((s) => s.text).sort();
    expect(hostTexts).toStrictEqual(["after", "kept on disable"]);
    expect(
      layerSeen.controller!
        .getShapes()
        .filter((s) => s.type === "text")
        .map((s) => (s as TextShape).text)
        .sort()
    ).toStrictEqual(["after", "kept on disable"]);
  });

  it("a host change to the shapes while it was off is there too", async () => {
    const shape = placed();
    await mountLayer(props(true, [shape]));
    updateLayer(props(false, [shape]));
    await nextFrames(3);
    // the host adds a text of its own while the layer is off
    const own: TextShape = { ...placed(), id: "host-own", text: "host text", y: 30 };
    flushSync(() => layerSeen.setHostShapes([shape, own]));
    updateLayer(props(true, [shape]));
    await nextFrames(6);
    expect(layerSeen.controller!.getShapes().map((s) => s.id)).toStrictEqual([
      "keep",
      "host-own",
    ]);
    await typeNewText("one more");
    expect(layerTexts().map((s) => s.text).sort()).toStrictEqual([
      "host text",
      "old words",
      "one more",
    ]);
  });
});

describe("PageAnnotationLayer: a lengthened edit of placed text", () => {
  it("is held to the page, as new text is (the unchanged text is not moved)", async () => {
    // "abcd" at x = 330 fits a 400 wide page; 12 letters (144 wide) do not
    const short: TextShape = {
      ...createTextShape("abcd", 330, 80, {
        fontSize: 20,
        fontFamily: "monospace",
        style: { ...DEFAULT_TEXT_STYLE, fill: "#000000" },
      }),
      id: "grow",
    };
    await mountLayer({ pageWidth: 400, initial: [short] });
    dblclickEvent(canvas(), 340, 90);
    await nextFrames(2);
    await userEvent.keyboard("abcdefghijkl");
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    const [edited] = layerTexts();
    expect(edited!.text).toBe("abcdefghijkl");
    expect(edited!.id).toBe("grow");
    expect(edited!.x).toBeLessThan(330);
    expect(edited!.x + 144).toBeLessThanOrEqual(400.5);
  });
});

describe("PageAnnotationLayer: placed text past the page edge", () => {
  it("Escape puts it back exactly, and a double-click then Enter does not move it", async () => {
    const shape = wide();
    await mountLayer({ initial: [shape] });
    dblclickEvent(canvas(), 262, 90);
    await nextFrames(2);
    await userEvent.keyboard("{Escape}");
    await nextFrames();
    expect(layerTexts()).toStrictEqual([shape]);

    dblclickEvent(canvas(), 262, 90);
    await nextFrames(2);
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    expect(layerTexts()).toStrictEqual([shape]);
  });
});

describe("PageAnnotationLayer: a text that is not editable", () => {
  it("is not opened by a double-click", async () => {
    const shape = wide("anchored");
    await mountLayer({ initial: [shape] });
    await userEvent.dblClick(canvas(), { position: { x: 262, y: 90 } });
    await nextFrames(2);
    expect(editor()).toBeNull();
    expect(layerTexts()).toStrictEqual([shape]);
  });
});

describe("PageAnnotationLayer: textStyle with onTextStyleChange", () => {
  it("a render that changes both reports to the new callback", async () => {
    const toOld: TextStyle[] = [];
    const toNew: TextStyle[] = [];
    await mountLayer({
      textStyle: { fontSize: 18 },
      onTextStyleChange: (s) => toOld.push(s),
    });
    updateLayer({
      textStyle: { fontSize: 24 },
      onTextStyleChange: (s) => toNew.push(s),
    });
    await nextFrames(3);
    expect(toOld).toHaveLength(0);
    expect(toNew.map((s) => s.fontSize)).toStrictEqual([24]);
  });
});

// ---------------------------------------------------------------------------
// <Doodl>
// ---------------------------------------------------------------------------

const doodlRef = React.createRef<DoodlRef>();

function renderDoodl(props: React.ComponentProps<typeof Doodl>): void {
  flushSync(() =>
    root.render(<Doodl ref={doodlRef} width={300} height={200} {...props} />)
  );
}

describe("<Doodl>: placed text and the double-click", () => {
  it("text past the edge: Escape puts it back exactly, and Enter with no change does not move it", async () => {
    const shape = wide();
    renderDoodl({ initialTool: "select" });
    await nextFrames();
    const d = doodlRef.current!.doodl!;
    d.setBoundsPolicy("allow");
    d.addShape(shape);
    d.setBoundsPolicy("constrain");
    await nextFrames();
    const texts = (): TextShape[] =>
      d.getShapes().filter((s): s is TextShape => s.type === "text");
    expect(texts()).toStrictEqual([shape]);

    dblclickEvent(canvas(), 262, 90);
    await nextFrames(2);
    await userEvent.keyboard("{Escape}");
    await nextFrames();
    expect(texts()).toStrictEqual([shape]);

    dblclickEvent(canvas(), 262, 90);
    await nextFrames(2);
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    expect(texts()).toStrictEqual([shape]);
    // the policy is back where it was
    expect(d.getBoundsPolicy()).toBe("constrain");
  });

  it("a lengthened edit is held to the canvas, as on develop", async () => {
    const short: TextShape = {
      ...createTextShape("abcd", 330, 80, {
        fontSize: 20,
        fontFamily: "monospace",
        style: { ...DEFAULT_TEXT_STYLE, fill: "#000000" },
      }),
      id: "grow",
    };
    renderDoodl({ width: 400, height: 200, initialTool: "select", initialShapes: [short] });
    await nextFrames(4);
    dblclickEvent(canvas(), 340, 90);
    await nextFrames(2);
    await userEvent.keyboard("abcdefghijkl");
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    const [edited] = doodlRef
      .current!.doodl!.getShapes()
      .filter((s): s is TextShape => s.type === "text");
    expect(edited!.text).toBe("abcdefghijkl");
    expect(edited!.x).toBeLessThan(330);
    expect(edited!.x + 144).toBeLessThanOrEqual(400.5);
  });

  it("a text that is not editable is not opened", async () => {
    const shape = wide("anchored");
    renderDoodl({ initialTool: "select", boundsPolicy: "allow", initialShapes: [shape] });
    await nextFrames(4);
    await userEvent.dblClick(canvas(), { position: { x: 262, y: 90 } });
    await nextFrames(2);
    expect(editor()).toBeNull();
  });

  it("a render that changes textStyle and onTextStyleChange together reports to the new callback", async () => {
    const toOld: TextStyle[] = [];
    const toNew: TextStyle[] = [];
    renderDoodl({ textStyle: { fontSize: 18 }, onTextStyleChange: (s) => toOld.push(s) });
    await nextFrames();
    renderDoodl({ textStyle: { fontSize: 24 }, onTextStyleChange: (s) => toNew.push(s) });
    await nextFrames(3);
    expect(toOld).toHaveLength(0);
    expect(toNew.map((s) => s.fontSize)).toStrictEqual([24]);
  });
});
