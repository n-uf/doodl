/**
 * The text marker and the eraser by touch and pen on `<Doodl>` with a text
 * layer (real Chromium, real touch input), inside a scrollable box like a page
 * on a phone.
 *
 * A finger drag across words with the marker makes the highlight a mouse drag
 * over the same words makes (same rects, same text). A touch the browser
 * cancels makes none. The eraser by finger removes a highlight. With Select a
 * finger drag over the text scrolls the box and makes nothing. The text layer
 * takes `touch-action: none` only while a text tool is active, and gets its
 * own value back afterwards; with `touch: false` nothing is set and nothing is
 * listened to.
 *
 * The touches are CDP `Input.dispatchTouchEvent`s with touch emulation on (the
 * pointer events are the browser's own, `pointerType` "touch"); the pen is
 * `Input.dispatchMouseEvent` with `pointerType: "pen"`.
 */

/// <reference types="@vitest/browser/providers/playwright" />

import { cdp } from "@vitest/browser/context";
import { createDoodl, registerBuiltinShapes, type DrawShape } from "@n-uf/doodl";
import { createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";

registerBuiltinShapes();

const W = 600;
const H = 400;
/** The visible height of the scrolling box: the content is taller */
const BOX = 300;
const TEXT = "alpha beta gamma delta";
const CHAR = 16;

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 60));
};

let host: HTMLDivElement;
let root: Root;
let seen: DrawShape[] = [];
const ref = createRef<DoodlRef>();

beforeEach(() => {
  seen = [];
  host = document.createElement("div");
  host.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${BOX}px;overflow:auto`;
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

const canvas = (): HTMLCanvasElement => host.querySelector("canvas")!;
const textLayer = (): HTMLElement => host.querySelector<HTMLElement>("[data-text]")!.parentElement!;
const marks = (): DrawShape[] => seen.filter((s) => s.type === "text-highlight");
const rectsOf = (s: DrawShape): { x: number; y: number; width: number; height: number }[] =>
  (s as unknown as { rects: { x: number; y: number; width: number; height: number }[] }).rects;
const textOf = (s: DrawShape): string => (s as unknown as { text: string }).text;

async function mount(tool: string): Promise<void> {
  flushSync(() =>
    root.render(
      <div style={{ height: H + 900, position: "relative", width: W }}>
        <Doodl
          ref={ref}
          width={W}
          height={H}
          initialTool={tool as never}
          withTextLayer
          textLayerContent={
            <p
              data-text
              style={{
                position: "absolute",
                left: 40,
                top: 60,
                margin: 0,
                font: `${CHAR}px monospace`,
                whiteSpace: "pre",
              }}
            >
              {TEXT}
            </p>
          }
          onShapesChange={(s) => (seen = s)}
        />
      </div>
    )
  );
  await nextFrames(4);
}

/** The client point on the text line at character `i` (0 = the left edge of "alpha") */
function pointAt(i: number): [number, number] {
  const node = host.querySelector("[data-text]")!.firstChild!;
  const range = document.createRange();
  range.setStart(node, Math.min(i, TEXT.length - 1));
  range.setEnd(node, Math.min(i, TEXT.length - 1) + 1);
  const r = range.getBoundingClientRect();
  const canvasRect = canvas().getBoundingClientRect();
  return [r.left - canvasRect.left + (i >= TEXT.length ? r.width : 0) + 1, r.top - canvasRect.top + r.height / 2];
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

type Cdp = ReturnType<typeof cdp>;
let session: Cdp;

beforeAll(async () => {
  session = cdp();
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
});
afterAll(async () => {
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
});

interface Pt {
  x: number;
  y: number;
}

/** Canvas-relative (x, y) to the main frame's viewport (the test runs in an iframe) */
function toViewport(x: number, y: number): Pt {
  const r = canvas().getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const k = frame ? frame.width / window.innerWidth : 1;
  return { x: (frame?.left ?? 0) + (r.left + x) * k, y: (frame?.top ?? 0) + (r.top + y) * k };
}

type TouchType = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";

const touch = (type: TouchType, points: (Pt & { id: number })[]): Promise<unknown> =>
  session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : points,
  });

/** One finger from `a` to `b` (canvas coordinates at the time of the call), then lifted (or cancelled) */
async function swipe(
  a: [number, number],
  b: [number, number],
  { steps = 10, end = "touchEnd" as TouchType } = {}
): Promise<void> {
  const from = toViewport(...a);
  const to = toViewport(...b);
  await touch("touchStart", [{ ...from, id: 1 }]);
  for (let i = 1; i <= steps; i++) {
    await touch("touchMove", [
      {
        x: from.x + ((to.x - from.x) * i) / steps,
        y: from.y + ((to.y - from.y) * i) / steps,
        id: 1,
      },
    ]);
    await new Promise((r) => setTimeout(r, 16));
  }
  await touch(end, []);
  await nextFrames(4);
}

/** A mouse (or pen) drag from `a` to `b` */
async function drag(
  a: [number, number],
  b: [number, number],
  pointerType: "mouse" | "pen" = "mouse"
): Promise<void> {
  const send = (type: "mouseMoved" | "mousePressed" | "mouseReleased", p: Pt, buttons: number) =>
    session.send("Input.dispatchMouseEvent", {
      type,
      x: p.x,
      y: p.y,
      pointerType,
      // a move with a button down carries that button, or nothing is dragged
      ...(type === "mouseMoved" && !buttons ? null : { button: "left", clickCount: type === "mouseMoved" ? 0 : 1 }),
      buttons,
    });
  const from = toViewport(...a);
  const to = toViewport(...b);
  // A mouse is a mouse only with touch emulation off (a pen goes by its type)
  const emulate = (enabled: boolean) =>
    session.send("Emulation.setTouchEmulationEnabled", { enabled, maxTouchPoints: 2 });
  if (pointerType === "mouse") await emulate(false);
  await send("mouseMoved", from, 0);
  await send("mousePressed", from, 1);
  for (let i = 1; i <= 8; i++) {
    await send(
      "mouseMoved",
      { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 },
      1
    );
  }
  await send("mouseReleased", to, 0);
  if (pointerType === "mouse") await emulate(true);
  await nextFrames(4);
}

/** Across "beta gamma" */
const FROM = (): [number, number] => pointAt(6);
const TO = (): [number, number] => pointAt(16);

describe("the marker by touch on <Doodl>", () => {
  it("a finger drag across words makes the highlight a mouse drag makes", async () => {
    await mount("text-highlight");
    await drag(FROM(), TO());
    const byMouse = marks();
    expect(byMouse).toHaveLength(1);
    expect(textOf(byMouse[0]!)).toBe("beta gamma");

    root.unmount();
    root = createRoot(host);
    seen = [];
    await mount("text-highlight");
    expect(marks()).toHaveLength(0);
    await swipe(FROM(), TO());
    const byTouch = marks();
    expect(byTouch).toHaveLength(1);
    expect(textOf(byTouch[0]!)).toBe("beta gamma");
    expect(rectsOf(byTouch[0]!)).toStrictEqual(rectsOf(byMouse[0]!));
    expect(host.scrollTop).toBe(0);
    expect(ref.current!.doodl!.canUndo()).toBe(true);
  });

  it("a pen drag makes one highlight too (the mouse events after it add none)", async () => {
    await mount("text-highlight");
    await drag(FROM(), TO(), "pen");
    expect(marks()).toHaveLength(1);
    expect(textOf(marks()[0]!)).toBe("beta gamma");
  });

  it("a drag backwards (right to left) makes the same highlight", async () => {
    await mount("text-highlight");
    await swipe(TO(), FROM());
    expect(marks()).toHaveLength(1);
    expect(textOf(marks()[0]!)).toBe("beta gamma");
  });

  it("a touch the browser cancels mid-drag makes no highlight and leaves no selection", async () => {
    await mount("text-highlight");
    await swipe(FROM(), TO(), { steps: 5, end: "touchCancel" });
    expect(marks()).toHaveLength(0);
    expect(ref.current!.doodl!.canUndo()).toBe(false);
    expect(window.getSelection()!.isCollapsed).toBe(true);
    // and the next drag is a fresh one
    await swipe(FROM(), TO());
    expect(marks()).toHaveLength(1);
  });

  it("a tap makes no highlight", async () => {
    await mount("text-highlight");
    await swipe(FROM(), FROM(), { steps: 0 });
    expect(marks()).toHaveLength(0);
    expect(ref.current!.doodl!.canUndo()).toBe(false);
  });

  it("a second finger changes nothing: the first one's selection stands", async () => {
    await mount("text-highlight");
    const a = toViewport(...FROM());
    const b = toViewport(...pointAt(0));
    await touch("touchStart", [{ ...a, id: 1 }]);
    await touch("touchStart", [{ ...a, id: 1 }, { ...b, id: 2 }]);
    for (let i = 1; i <= 6; i++) {
      const to = toViewport(...pointAt(6 + Math.round((i * 10) / 6)));
      await touch("touchMove", [
        { ...to, id: 1 },
        { ...b, x: b.x + i * 3, id: 2 },
      ]);
      await new Promise((r) => setTimeout(r, 16));
    }
    await touch("touchEnd", []);
    await nextFrames(4);
    expect(marks()).toHaveLength(1);
    expect(textOf(marks()[0]!)).toBe("beta gamma");
  });

  it("the eraser by finger removes a highlight", async () => {
    await mount("text-highlight");
    await swipe(FROM(), TO());
    expect(marks()).toHaveLength(1);
    ref.current!.setTool("text-unhighlight");
    await nextFrames(2);
    expect(textLayer().style.touchAction).toBe("none");
    await swipe(pointAt(5), pointAt(17));
    expect(marks()).toHaveLength(0);
  });

  it("the eraser by finger takes part of a highlight and keeps the rest", async () => {
    await mount("text-highlight");
    await swipe(pointAt(0), pointAt(16));
    expect(marks()).toHaveLength(1);
    ref.current!.setTool("text-unhighlight");
    await nextFrames(2);
    await swipe(pointAt(6), pointAt(16));
    const left = marks();
    expect(left.length).toBeGreaterThan(0);
    expect(left.map(textOf).join(" ")).toContain("alpha");
    expect(left.map(textOf).join(" ")).not.toContain("gamma");
  });

  it("with Select a finger drag over the text scrolls the box and makes nothing", async () => {
    await mount("select");
    expect(textLayer().style.touchAction).toBe("");
    await swipe([FROM()[0], 200], [FROM()[0], 20]);
    expect(host.scrollTop).toBeGreaterThan(40);
    expect(seen).toHaveLength(0);
    expect(window.getSelection()!.isCollapsed).toBe(true);
  });

  it("with the marker a finger drag outside the text layer still scrolls the box", async () => {
    await mount("text-highlight");
    host.scrollTop = 300; // the box now shows what is below the Doodl
    await nextFrames(2);
    const r = host.getBoundingClientRect();
    const frame = window.frameElement?.getBoundingClientRect();
    const k = frame ? frame.width / window.innerWidth : 1;
    const at = (y: number): Pt => ({
      x: (frame?.left ?? 0) + (r.left + 300) * k,
      y: (frame?.top ?? 0) + (r.top + y) * k,
    });
    // (the finger lands below the Doodl, on the host's own content)
    expect(canvas().getBoundingClientRect().bottom).toBeLessThanOrEqual(r.top + 100);
    await touch("touchStart", [{ ...at(150), id: 1 }]);
    for (let i = 1; i <= 10; i++) {
      await touch("touchMove", [{ ...at(150 + i * 10), id: 1 }]);
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    await touch("touchEnd", []);
    await nextFrames(4);
    expect(host.scrollTop).toBeLessThan(260);
    expect(seen).toHaveLength(0);
    expect(window.getSelection()!.isCollapsed).toBe(true);
  });

  it("a tool change during a press leaves no selection and no highlight", async () => {
    await mount("text-highlight");
    const a = toViewport(...FROM());
    await touch("touchStart", [{ ...a, id: 1 }]);
    for (let i = 1; i <= 4; i++) {
      await touch("touchMove", [{ ...toViewport(...pointAt(6 + i)), id: 1 }]);
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    expect(window.getSelection()!.isCollapsed).toBe(false);
    ref.current!.setTool("rect");
    await nextFrames(2);
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(textLayer().style.touchAction).toBe("");
    await touch("touchMove", [{ ...toViewport(...TO()), id: 1 }]);
    await touch("touchEnd", []);
    await nextFrames(4);
    expect(marks()).toHaveLength(0);
    expect(window.getSelection()!.isCollapsed).toBe(true);
  });

  /** A mouse press, moves and release with the button down (touch emulation stays on) */
  const mouse = (type: "mouseMoved" | "mousePressed" | "mouseReleased", p: Pt, down: boolean) =>
    session.send("Input.dispatchMouseEvent", {
      type,
      x: p.x,
      y: p.y,
      pointerType: "mouse",
      ...(type === "mouseMoved" && !down ? null : { button: "left", clickCount: type === "mouseMoved" ? 0 : 1 }),
      buttons: down ? 1 : 0,
    });

  it("a mouse click during a finger drag does not change the finger's highlight", async () => {
    await mount("text-highlight");
    await touch("touchStart", [{ ...toViewport(...FROM()), id: 1 }]);
    await touch("touchMove", [{ ...toViewport(...pointAt(9)), id: 1 }]);
    const m = toViewport(...pointAt(1));
    await mouse("mouseMoved", m, false);
    await mouse("mousePressed", m, true);
    await mouse("mouseReleased", m, false);
    await nextFrames(3);
    expect(marks()).toHaveLength(0); // the finger is still down
    await touch("touchMove", [{ ...toViewport(...TO()), id: 1 }]);
    await touch("touchEnd", []);
    await nextFrames(4);
    expect(marks()).toHaveLength(1);
    expect(textOf(marks()[0]!)).toBe("beta gamma");
  });

  it("a finger landing during a mouse drag does not change the mouse's highlight", async () => {
    await mount("text-highlight");
    const from = toViewport(...FROM());
    const to = toViewport(...TO());
    await mouse("mouseMoved", from, false);
    await mouse("mousePressed", from, true);
    await mouse("mouseMoved", toViewport(...pointAt(11)), true);
    // a finger drags elsewhere in the text, and lifts
    await touch("touchStart", [{ ...toViewport(...pointAt(0)), id: 1 }]);
    await touch("touchMove", [{ ...toViewport(...pointAt(4)), id: 1 }]);
    await touch("touchEnd", []);
    await nextFrames(3);
    expect(marks()).toHaveLength(0); // the mouse is still down
    await mouse("mouseMoved", to, true);
    await mouse("mouseReleased", to, false);
    await nextFrames(4);
    expect(marks()).toHaveLength(1);
    expect(textOf(marks()[0]!)).toBe("beta gamma");
  });

  it("the text layer takes touch-action none only while a text tool is active", async () => {
    await mount("select");
    textLayer().style.touchAction = "pan-y";
    ref.current!.setTool("text-highlight");
    await nextFrames(2);
    expect(textLayer().style.touchAction).toBe("none");
    ref.current!.setTool("text-unhighlight");
    await nextFrames(2);
    expect(textLayer().style.touchAction).toBe("none");
    ref.current!.setTool("rect");
    await nextFrames(2);
    expect(textLayer().style.touchAction).toBe("pan-y");
    ref.current!.setTool("text-highlight");
    await nextFrames(2);
    const layer = textLayer();
    root.unmount();
    expect(layer.style.touchAction).toBe("pan-y");
    root = createRoot(host);
  });

  it("with touch off (createDoodl) the text layer keeps its own touch-action and a finger drag makes nothing", async () => {
    const box = document.createElement("div");
    box.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px`;
    const layer = document.createElement("div");
    layer.style.cssText = "position:absolute;inset:0;touch-action:pan-y";
    const text = document.createElement("p");
    text.dataset.text = "";
    text.textContent = TEXT;
    text.style.cssText = `position:absolute;left:40px;top:60px;margin:0;font:${CHAR}px monospace;white-space:pre`;
    layer.append(text);
    const cv = document.createElement("canvas");
    cv.style.cssText = "position:absolute;inset:0";
    box.append(layer, cv);
    host.append(box);
    const added: Event[] = [];
    const real = document.addEventListener.bind(document);
    document.addEventListener = ((type: string, ...rest: unknown[]) => {
      if (type.startsWith("pointer") || type.startsWith("touch")) added.push(new Event(type));
      return (real as (...a: unknown[]) => void)(type, ...rest);
    }) as typeof document.addEventListener;
    const instance = createDoodl(cv, { initialTool: "text-highlight", textLayer: layer, touch: false });
    document.addEventListener = real;
    await nextFrames(2);
    expect(layer.style.touchAction).toBe("pan-y");
    expect(added).toHaveLength(0);
    const r = text.getBoundingClientRect();
    const frame = window.frameElement?.getBoundingClientRect();
    const k = frame ? frame.width / window.innerWidth : 1;
    const y = (frame?.top ?? 0) + (r.top + r.height / 2) * k;
    const x0 = (frame?.left ?? 0) + (r.left + 4) * k;
    await touch("touchStart", [{ x: x0, y, id: 1 }]);
    for (let i = 1; i <= 6; i++) {
      await touch("touchMove", [{ x: x0 + i * 20, y, id: 1 }]);
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    await touch("touchEnd", []);
    await nextFrames(4);
    expect(instance.getShapes()).toHaveLength(0);
    instance.destroy();
    expect(layer.style.touchAction).toBe("pan-y");
  });

  /**
   * Over no letter a browser may name any element (Chromium up to 150 a PDF.js text layer, at
   * offset 0; see doodl-react-pdf's touch-marker tests): here the text layer, at every such
   * point. The text is an ordinary page's: a paragraph of two lines, and one after it.
   */
  for (const where of ["on the page", "in a shadow root"] as const) {
    it(`a drag that ends over no letter of ordinary text ${where} goes to the nearest place in it`, async () => {
      const box = document.createElement("div");
      box.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${BOX}px`;
      host.append(box);
      const tree = where === "on the page" ? box : box.attachShadow({ mode: "open" });
      const layer = document.createElement("div");
      layer.style.cssText = `position:absolute;inset:0;padding:60px 40px;box-sizing:border-box;font:${CHAR}px/24px monospace`;
      layer.innerHTML = `<p style="margin:0;white-space:pre-line">alpha beta gamma\ndelta</p><p style="margin:60px 0 0">second paragraph</p>`;
      const cv = document.createElement("canvas");
      cv.style.cssText = "position:absolute;inset:0";
      tree.append(layer, cv);

      const texts = [...layer.querySelectorAll("p")].map((p) => p.firstChild as Text);
      const boxes = (): DOMRect[] =>
        texts.flatMap((text) => {
          const range = document.createRange();
          range.selectNodeContents(text);
          return [...range.getClientRects()].filter((r) => r.width > 0); // (a line break has one of no width)
        });
      const doc = document as unknown as Record<"caretPositionFromPoint", (x: number, y: number, o?: unknown) => unknown>;
      const real = doc.caretPositionFromPoint.bind(document);
      let missed = 0;
      doc.caretPositionFromPoint = (x, y, o) => {
        if (boxes().some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) return real(x, y, o);
        missed++;
        return { offsetNode: layer, offset: 0 };
      };

      const instance = createDoodl(cv, { textLayer: layer });
      instance.setTool("text-highlight");
      const frame = window.frameElement?.getBoundingClientRect();
      const k = frame ? frame.width / window.innerWidth : 1;
      const put = (x: number, y: number) => ({ x: (frame?.left ?? 0) + x * k, y: (frame?.top ?? 0) + y * k, id: 1 });
      try {
        await nextFrames(2);
        const [first, short, last] = boxes() as [DOMRect, DOMRect, DOMRect];
        const char = first.width / "alpha beta gamma".length;
        /** From the middle of the text's first line ("beta gamma" on) to a point: the text highlighted */
        const to = async (x: number, y: number): Promise<string> => {
          instance.setShapes([]);
          const from = [first.left + 6 * char + 1, first.top + first.height / 2] as const;
          await touch("touchStart", [put(...from)]);
          for (let i = 1; i <= 6; i++) {
            await touch("touchMove", [put(from[0] + ((x - from[0]) * i) / 6, from[1] + ((y - from[1]) * i) / 6)]);
            await new Promise((resolve) => setTimeout(resolve, 16));
          }
          await touch("touchEnd", []);
          await nextFrames(4);
          return instance.getShapes().map(textOf).join("|").replace(/\s+/g, " ").trim();
        };
        expect(await to(first.left - 20, first.top + 5)).toBe("alpha");
        expect(await to(first.left + 100, first.top - 40)).toBe("alpha");
        expect(await to(first.right + 60, first.top + 5)).toBe("beta gamma");
        // level with the short line, far to its right
        expect(await to(short.right + 200, short.top + short.height / 2)).toBe("beta gamma delta");
        // between the paragraphs, nearer the second: its sixth letter
        expect(await to(last.left + 6 * char + 1, last.top - 15)).toBe("beta gamma delta second");
        expect(await to(last.left + 20, last.bottom + 40)).toBe("beta gamma delta second paragraph");
        expect(missed).toBeGreaterThan(5);
      } finally {
        delete (document as Partial<Document>).caretPositionFromPoint;
        instance.destroy();
      }
    });
  }

  it("the mouse path is unchanged: a mouse drag still highlights", async () => {
    await mount("text-highlight");
    await drag(FROM(), TO());
    expect(marks()).toHaveLength(1);
  });
});
