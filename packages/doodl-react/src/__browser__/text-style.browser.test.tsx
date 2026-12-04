/**
 * The text style of `<Doodl>` in real Chromium.
 *
 * - `textStyle` sets the family, size, weight, colour and opacity of new text,
 *   in the inline editor (computed style, scaled) and in the committed shape;
 * - new text is opaque and never outlined, whatever the drawing style is;
 * - changing the prop affects the next text only;
 * - the double-click hit test uses the text's real width (a serif text is not
 *   0.6 em per character);
 * - editing placed text keeps its own font, and a committed edit keeps its id,
 *   maxWidth and rotation;
 * - new text from the editor is the same shape the core's text tool makes;
 * - the editor's min-height scales; `onTextStyleChange` ignores re-renders with
 *   an inline literal.
 */

import { userEvent } from "@vitest/browser/context";
import {
  createDoodl,
  createTextShape,
  DEFAULT_TEXT_STYLE,
  getShapeBounds,
  registerBuiltinShapes,
  type ShapeStyle,
  type TextShape,
  type TextStyle,
} from "@n-uf/doodl";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";

registerBuiltinShapes();

const W = 600;
const H = 300;
const LONG = "twenty characters!!!";

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

let host: HTMLDivElement;
let root: Root;
const ref = React.createRef<DoodlRef>();

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px`;
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

function render(
  textStyle: Partial<TextStyle> | undefined,
  extra: {
    initialStyle?: ShapeStyle;
    scale?: number;
    onTextStyleChange?: (style: TextStyle) => void;
  } = {}
): void {
  flushSync(() =>
    root.render(
      <Doodl
        ref={ref}
        width={W}
        height={H}
        initialTool="text"
        textStyle={textStyle}
        {...extra}
      />
    )
  );
}

const canvas = (): HTMLCanvasElement => host.querySelector("canvas")!;
const editor = (): HTMLElement | null =>
  host.querySelector<HTMLElement>("[contenteditable]");
const texts = (): TextShape[] =>
  (ref.current?.doodl?.getShapes() ?? []).filter(
    (s): s is TextShape => s.type === "text"
  );

/** Click the text tool's overlay at (x, y) in canvas units */
function clickOverlay(x: number, y: number, scale = 1): void {
  const overlay = host.querySelector<HTMLElement>("div[style*='z-index: 15']");
  if (!overlay) throw new Error("no text tool overlay");
  const r = overlay.getBoundingClientRect();
  overlay.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      clientX: r.left + x * scale,
      clientY: r.top + y * scale,
    })
  );
}

/** Type into the open editor and commit with Enter */
async function typeAndCommit(text: string): Promise<void> {
  await nextFrames(2);
  expect(editor()).not.toBeNull();
  await userEvent.keyboard(text);
  await userEvent.keyboard("{Enter}");
  await nextFrames();
}

describe("textStyle on <Doodl>", () => {
  it("new text has the style's fields; the editor shows the same font while typing", async () => {
    render({ fontFamily: "serif", fontSize: 24, color: "#c00", fontWeight: "bold" });
    await nextFrames();
    clickOverlay(40, 50);
    await nextFrames(2);

    const cs = getComputedStyle(editor()!);
    expect(cs.fontFamily).toBe("serif");
    expect(cs.fontSize).toBe("24px");
    expect(cs.fontWeight).toBe("700");
    expect(cs.fontStyle).toBe("normal");
    expect(cs.color).toBe("rgb(204, 0, 0)");

    await typeAndCommit("hello");
    expect(editor()).toBeNull();
    const [shape] = texts();
    expect(shape).toBeDefined();
    expect(shape!.text).toBe("hello");
    expect(shape!.fontFamily).toBe("serif");
    expect(shape!.fontSize).toBe(24);
    expect(shape!.fontWeight).toBe("bold");
    expect(shape!.style.fill).toBe("#c00");
    expect(shape!.style.fillOpacity).toBe(1);
    expect(shape!.style.stroke).toBe("none");
    expect(shape!.style.strokeWidth).toBe(0);
  });

  it("the editor is scaled by the canvas scale", async () => {
    render({ fontSize: 20, fontFamily: "monospace" }, { scale: 2 });
    await nextFrames();
    clickOverlay(40, 50, 2);
    await nextFrames(2);
    const cs = getComputedStyle(editor()!);
    expect(cs.fontSize).toBe("40px");
    expect(cs.fontFamily).toBe("monospace");
  });

  it("new text is opaque and never outlined, whatever the drawing style is", async () => {
    render(undefined, {
      initialStyle: {
        fill: "#0a0",
        fillOpacity: 0.4,
        stroke: "#f00",
        strokeWidth: 3,
      },
    });
    await nextFrames();
    clickOverlay(40, 50);
    await typeAndCommit("plain");
    const [shape] = texts();
    expect(shape!.style.fill).toBe("#0a0");
    expect(shape!.style.fillOpacity).toBe(1);
    expect(shape!.style.stroke).toBe("none");
    expect(shape!.style.strokeWidth).toBe(0);
    expect(shape!.fontFamily).toBe("sans-serif");
    expect(shape!.fontSize).toBe(16);
  });

  it("the opacity of the style is the text's fillOpacity", async () => {
    render({ color: "#00f", opacity: 0.5 });
    await nextFrames();
    clickOverlay(40, 50);
    await typeAndCommit("faint");
    expect(texts()[0]!.style.fillOpacity).toBe(0.5);
    expect(texts()[0]!.style.fill).toBe("#00f");
  });

  it("changing the prop affects the next text only", async () => {
    render({ fontFamily: "serif", fontSize: 24, color: "#c00" });
    await nextFrames();
    clickOverlay(40, 50);
    await typeAndCommit("first");

    render({ fontFamily: "monospace", fontSize: 30, color: "#00c" });
    await nextFrames();
    expect(ref.current?.getTextStyle()).toMatchObject({
      fontFamily: "monospace",
      fontSize: 30,
      color: "#00c",
    });
    clickOverlay(40, 150);
    await typeAndCommit("second");

    const [first, second] = texts();
    expect(first!.fontFamily).toBe("serif");
    expect(first!.fontSize).toBe(24);
    expect(first!.style.fill).toBe("#c00");
    expect(second!.fontFamily).toBe("monospace");
    expect(second!.fontSize).toBe(30);
    expect(second!.style.fill).toBe("#00c");
  });

  it("an undefined colour in the prop makes new text follow the drawing fill again; a colour left out does not", async () => {
    render({ color: "#c00" }, { initialStyle: { fill: "#0a0" } as ShapeStyle });
    await nextFrames();
    render({ fontSize: 18 }, { initialStyle: { fill: "#0a0" } as ShapeStyle });
    await nextFrames();
    expect(ref.current?.getTextStyle()?.color).toBe("#c00");
    render(
      { fontSize: 18, color: undefined },
      { initialStyle: { fill: "#0a0" } as ShapeStyle }
    );
    await nextFrames();
    expect(ref.current?.getTextStyle()?.color).toBeUndefined();
  });

  it("ref.setTextStyle changes the style for new text", async () => {
    render(undefined);
    await nextFrames();
    ref.current?.setTextStyle({ fontFamily: "cursive", fontStyle: "italic" });
    await nextFrames();
    clickOverlay(40, 50);
    await nextFrames(2);
    const cs = getComputedStyle(editor()!);
    expect(cs.fontFamily).toBe("cursive");
    expect(cs.fontStyle).toBe("italic");
    await typeAndCommit("ital");
    expect(texts()[0]!.fontStyle).toBe("italic");
  });
});

describe("double-click to edit", () => {
  function doubleClick(x: number, y: number): void {
    const r = canvas().getBoundingClientRect();
    canvas().dispatchEvent(
      new MouseEvent("dblclick", {
        bubbles: true,
        clientX: r.left + x,
        clientY: r.top + y,
      })
    );
  }

  it("uses the real width of serif text: a click 10 px past the end opens nothing", async () => {
    render({ fontFamily: "serif", fontSize: 20 });
    await nextFrames();
    clickOverlay(40, 50);
    await typeAndCommit(LONG);
    ref.current?.setTool("select");
    await nextFrames();

    const [shape] = texts();
    expect(shape).toBeDefined();
    const ctx = canvas().getContext("2d")!;
    ctx.font = "20px serif";
    const measured = ctx.measureText(LONG).width;
    // The estimate the component used to use is far from the real width
    expect(Math.abs(LONG.length * 20 * 0.6 - measured)).toBeGreaterThan(20);
    const bounds = getShapeBounds(shape!, ctx);
    const midY = shape!.y + bounds.height / 2;

    doubleClick(shape!.x + measured + 10, midY);
    await nextFrames();
    expect(editor()).toBeNull();
    expect(texts()).toHaveLength(1);

    // Near the visible end, inside the text, it opens the editor on it
    doubleClick(shape!.x + measured - 5, midY);
    await nextFrames(2);
    expect(editor()).not.toBeNull();
    expect(editor()!.textContent).toBe(LONG);
  });

  it("editing placed text keeps its own font, and cancel puts it back as it was", async () => {
    render({ fontFamily: "serif", fontSize: 28, color: "#c00", fontWeight: "bold" });
    await nextFrames();
    clickOverlay(40, 50);
    await typeAndCommit("keep me");
    const original = texts()[0]!;

    // The style for new text moves on; the placed text is edited in its own
    ref.current?.setTextStyle({ fontFamily: "monospace", fontSize: 12, color: "#00c" });
    ref.current?.setTool("select");
    await nextFrames();

    doubleClick(original.x + 5, original.y + 10);
    await nextFrames(2);
    const cs = getComputedStyle(editor()!);
    expect(cs.fontFamily).toBe("serif");
    expect(cs.fontSize).toBe("28px");
    expect(cs.fontWeight).toBe("700");
    expect(cs.color).toBe("rgb(204, 0, 0)");

    await userEvent.keyboard("{Escape}");
    await nextFrames();
    expect(editor()).toBeNull();
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toMatchObject({
      text: "keep me",
      fontFamily: "serif",
      fontSize: 28,
      fontWeight: "bold",
    });
    expect(texts()[0]!.style.fill).toBe("#c00");
  });
});

describe("new text from the inline editor and from the core's text tool", () => {
  const styles: Array<{
    name: string;
    textStyle: Partial<TextStyle> | undefined;
    initialStyle?: ShapeStyle;
  }> = [
    { name: "the default text style", textStyle: undefined },
    {
      name: "a full text style",
      textStyle: {
        fontFamily: "serif",
        fontSize: 26,
        fontWeight: "bold",
        fontStyle: "italic",
        textAlign: "center",
        color: "#c00",
        opacity: 0.5,
      },
    },
    {
      name: "a numeric weight and a drawing style",
      textStyle: { fontWeight: 600, textAlign: "right" },
      initialStyle: {
        fill: "#0a0",
        fillOpacity: 0.4,
        stroke: "#f00",
        strokeWidth: 3,
      } as ShapeStyle,
    },
  ];

  for (const { name, textStyle, initialStyle } of styles) {
    it(`with ${name} they are the same shape, bar id and position`, async () => {
      // The core's tool, driven by a real click; it asks `prompt` for the text
      const realPrompt = window.prompt;
      window.prompt = () => "hello";
      let fromCore: TextShape | undefined;
      const coreCanvas = document.createElement("canvas");
      coreCanvas.width = W;
      coreCanvas.height = H;
      host.appendChild(coreCanvas);
      const instance = createDoodl(coreCanvas, {
        initialTool: "text",
        ...(initialStyle ? { initialStyle } : {}),
        initialTextStyle: textStyle,
      });
      try {
        await userEvent.click(coreCanvas, { position: { x: 40, y: 50 } });
        await nextFrames();
        fromCore = instance
          .getShapes()
          .find((s): s is TextShape => s.type === "text");
      } finally {
        window.prompt = realPrompt;
        instance.destroy();
        coreCanvas.remove();
      }
      expect(fromCore).toBeDefined();

      // The inline editor of <Doodl>
      render(textStyle, initialStyle ? { initialStyle } : {});
      await nextFrames();
      clickOverlay(40, 50);
      await typeAndCommit("hello");
      const [fromReact] = texts();
      expect(fromReact).toBeDefined();

      const strip = ({ id, x, y, ...rest }: TextShape) => {
        expect(typeof id).toBe("string");
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        return rest;
      };
      expect(strip(fromReact!)).toStrictEqual(strip(fromCore!));
      expect(Object.keys(fromReact!).sort()).toStrictEqual(
        Object.keys(fromCore!).sort()
      );
      expect("maxWidth" in fromReact!).toBe(false);
    });
  }
});

describe("committing an edit of placed text", () => {
  it("keeps the shape's id, maxWidth, rotation, font and position; only the words change", async () => {
    render(undefined);
    await nextFrames();
    const original: TextShape = {
      ...createTextShape("old words", 60, 80, {
        fontSize: 22,
        fontFamily: "serif",
        fontWeight: "bold",
        fontStyle: "italic",
        maxWidth: 400,
        style: { ...DEFAULT_TEXT_STYLE, fill: "#c00", fillOpacity: 0.8 },
      }),
      id: "keep-this-id",
      rotation: 10,
    };
    ref.current!.doodl!.addShape(original);
    ref.current!.setTool("select");
    await nextFrames();
    expect(texts()).toHaveLength(1);

    const r = canvas().getBoundingClientRect();
    canvas().dispatchEvent(
      new MouseEvent("dblclick", {
        bubbles: true,
        clientX: r.left + original.x + 8,
        clientY: r.top + original.y + 8,
      })
    );
    await nextFrames(2);
    expect(editor()).not.toBeNull();
    expect(editor()!.textContent).toBe("old words");

    // The editor selects the text on open: typing replaces it. Commit, not cancel.
    await userEvent.keyboard("new words");
    await userEvent.keyboard("{Enter}");
    await nextFrames();

    expect(editor()).toBeNull();
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toStrictEqual({ ...original, text: "new words" });
    expect(texts()[0]!.id).toBe("keep-this-id");
    expect(texts()[0]!.maxWidth).toBe(400);
    expect(texts()[0]!.rotation).toBe(10);
  });
});

describe("the editor under a canvas scale", () => {
  it("min-height is one 1.2 em line at the scaled size", async () => {
    for (const scale of [1, 2]) {
      render({ fontSize: 20, fontFamily: "monospace" }, { scale });
      await nextFrames();
      clickOverlay(40 / scale, 50 / scale, scale);
      await nextFrames(2);
      const cs = getComputedStyle(editor()!);
      expect(cs.fontSize).toBe(`${20 * scale}px`);
      expect(cs.minHeight).toBe(`${20 * 1.2 * scale}px`);
      expect(editor()!.getBoundingClientRect().height).toBeGreaterThanOrEqual(
        20 * 1.2 * scale
      );
      await userEvent.keyboard("{Escape}");
      await nextFrames();
      expect(editor()).toBeNull();
    }
  });
});

describe("onTextStyleChange", () => {
  it("does not fire when the parent re-renders with an inline literal of the same values", async () => {
    const calls: TextStyle[] = [];
    const onTextStyleChange = (s: TextStyle): void => {
      calls.push(s);
    };
    const mount = (textStyle: Partial<TextStyle>): void =>
      render(textStyle, { onTextStyleChange });

    mount({ fontFamily: "serif", fontSize: 24, color: "#c00" });
    await nextFrames();
    expect(calls).toHaveLength(0);

    // A new object with the same values, again and again
    for (let i = 0; i < 3; i++) {
      mount({ fontFamily: "serif", fontSize: 24, color: "#c00" });
      await nextFrames();
    }
    expect(calls).toHaveLength(0);

    // A real change fires once, with the new style
    mount({ fontFamily: "serif", fontSize: 30, color: "#c00" });
    await nextFrames();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ fontFamily: "serif", fontSize: 30, color: "#c00" });

    // And the same literal again does nothing more
    mount({ fontFamily: "serif", fontSize: 30, color: "#c00" });
    await nextFrames();
    expect(calls).toHaveLength(1);
  });
});
