/**
 * The Text tool on a PDF page, in real Chromium with a real PDF.
 *
 * `PdfAnnotationPage` opens the same inline editor `<Doodl>` has:
 *
 * - a click with the Text tool opens it at the click point, scaled with the
 *   page, in the text style; Enter puts one text shape on that page's layer,
 *   and the typed text sits where the canvas then draws it (checked at page
 *   zoom 1 and 1.5, left / centre / right);
 * - a double-click on placed text edits it (id, maxWidth and rotation kept);
 * - Escape cancels, and puts edited text back as it was;
 * - `textStyle` and `onTextStyleChange` work per page as on `<Doodl>`;
 * - the text layer, the marker and a find overlay on the page still work.
 */

import { userEvent } from "@vitest/browser/context";
import {
  createRectShape,
  createTextShape,
  DEFAULT_TEXT_STYLE,
  getShapeBounds,
  isPersisted,
  registerBuiltinShapes,
  type DrawShape,
  type DrawTool,
  type TextShape,
  type TextStyle,
} from "@n-uf/doodl";
import type { PageAnnotationController } from "@n-uf/doodl-react";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Document, pdfjs } from "react-pdf";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PdfAnnotationPage } from "../components/pdf-annotation-page";
import { makePdf, until } from "./pdf-fixture";

registerBuiltinShapes();

const WORD = "abcdef";
const FONT_SIZE = 20;
const ALIGNS = ["left", "center", "right"] as const;
type Align = (typeof ALIGNS)[number];

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

// ---------------------------------------------------------------------------
// Harness: a two-page document, each page with its own annotation layer and
// its own shapes (as the viewer and the studio mount them)
// ---------------------------------------------------------------------------

interface HarnessProps {
  file: { data: Uint8Array };
  tool: DrawTool;
  scale: number;
  textStyle?: Partial<TextStyle>;
  onTextStyleChange?: (style: TextStyle) => void;
  readOnly?: boolean;
  /** Shapes each page starts with */
  initial?: Record<number, DrawShape[]>;
  /** Extra shapes passed on top of a page's own (what a find overlay does) */
  overlay?: Record<number, DrawShape[]>;
  /** Which pages are mounted (default both): a page leaving is what a page change or scroll virtualisation does */
  show?: readonly number[];
}

const pages = [1, 2] as const;
/** What the harness last rendered, for the assertions */
const seen = {
  shapes: {} as Record<number, DrawShape[]>,
  changes: [] as Array<{ page: number; shapes: DrawShape[] }>,
  controllers: {} as Record<number, PageAnnotationController | null>,
};

function Harness(props: HarnessProps): React.ReactElement {
  const [shapes, setShapes] = useState<Record<number, DrawShape[]>>(
    props.initial ?? {}
  );
  seen.shapes = shapes;
  return (
    <Document file={props.file}>
      {pages
        .filter((n) => (props.show ?? pages).includes(n))
        .map((n) => (
        <PdfAnnotationPage
          key={n}
          pageNumber={n}
          scale={props.scale}
          tool={props.tool}
          textStyle={props.textStyle}
          onTextStyleChange={props.onTextStyleChange}
          readOnly={props.readOnly}
          shapes={[...(shapes[n] ?? []), ...(props.overlay?.[n] ?? [])]}
          onShapesChange={(next) => {
            seen.changes.push({ page: n, shapes: next });
            // a host keeps what is saved: the find overlay is not
            setShapes((prev) => ({
              ...prev,
              [n]: next.filter((s) => isPersisted(s.behavior)),
            }));
          }}
          controllerRef={{
            get current() {
              return seen.controllers[n] ?? null;
            },
            set current(c) {
              seen.controllers[n] = c;
            },
          }}
        />
      ))}
    </Document>
  );
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let file: { data: Uint8Array };

beforeAll(() => {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = host = null;
});

type Props = Omit<HarnessProps, "file">;

/** Mount the two pages and wait until both have an overlay canvas and a text layer */
async function mount(props: Props): Promise<void> {
  seen.shapes = {};
  seen.changes = [];
  seen.controllers = {};
  file = { data: makePdf(2) };
  host = document.createElement("div");
  host.style.cssText = "margin:20px 0 0 30px";
  document.body.appendChild(host);
  root = createRoot(host);
  flushSync(() => root!.render(<Harness file={file} {...props} />));
  await until(
    () =>
      pageEl(1) &&
      pageEl(2) &&
      layerCanvas(1) &&
      layerCanvas(2) &&
      pageEl(1)!.querySelector(".textLayer span") &&
      pageEl(2)!.querySelector(".textLayer span")
  );
  // the layer measures the text layer and settles
  await nextFrames(6);
}

function update(props: Props): void {
  flushSync(() => root!.render(<Harness file={file} {...props} />));
}

const pageEl = (n: number): HTMLElement | undefined =>
  host?.querySelectorAll<HTMLElement>("[data-doodl-page]")[n - 1];
const layerCanvas = (n: number): HTMLCanvasElement | null =>
  pageEl(n)?.querySelector<HTMLCanvasElement>(
    "canvas:not(.react-pdf__Page__canvas)"
  ) ?? null;
const overlay = (n: number): HTMLElement | null =>
  pageEl(n)?.querySelector<HTMLElement>("div[style*='z-index: 15']") ?? null;
const editor = (): HTMLElement | null =>
  host?.querySelector<HTMLElement>("[contenteditable]") ?? null;
const texts = (n: number): TextShape[] =>
  (seen.shapes[n] ?? []).filter((s): s is TextShape => s.type === "text");

/** Click the Text tool's overlay of page `n` at (x, y) in page units, as a user does */
async function clickPage(n: number, x: number, y: number, scale: number): Promise<void> {
  const o = overlay(n);
  if (!o) throw new Error(`no text tool overlay on page ${n}`);
  await userEvent.click(o, { position: { x: x * scale, y: y * scale } });
  await nextFrames(2);
}

// ---------------------------------------------------------------------------
// Where the typed text is, and where the canvas draws it (canvas-element CSS px)
// ---------------------------------------------------------------------------

function editorGlyphs(n: number): {
  left: number;
  right: number;
  top: number;
  bottom: number;
} {
  const range = document.createRange();
  range.selectNodeContents(editor()!);
  const r = range.getBoundingClientRect();
  const c = layerCanvas(n)!.getBoundingClientRect();
  return {
    left: r.left - c.left,
    right: r.right - c.left,
    top: r.top - c.top,
    bottom: r.bottom - c.top,
  };
}

function canvasAdvance(
  n: number,
  shape: TextShape,
  scale: number
): { left: number; right: number } {
  const ctx = layerCanvas(n)!.getContext("2d")!;
  ctx.save();
  ctx.font = `${shape.fontSize * scale}px ${shape.fontFamily}`;
  const w = ctx.measureText(shape.text).width;
  ctx.restore();
  const x = shape.x * scale;
  const left =
    shape.textAlign === "center"
      ? x - w / 2
      : shape.textAlign === "right"
        ? x - w
        : x;
  return { left, right: left + w };
}

/** The pixels with ink on the layer's canvas, in canvas-element CSS pixels */
function canvasInk(
  n: number
): { left: number; right: number; top: number; bottom: number } | null {
  const c = layerCanvas(n)!;
  const ctx = c.getContext("2d")!;
  const ratio = c.width / c.getBoundingClientRect().width;
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! > 64) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX < 0
    ? null
    : {
        left: minX / ratio,
        right: (maxX + 1) / ratio,
        top: minY / ratio,
        bottom: (maxY + 1) / ratio,
      };
}

/**
 * How many pixels with ink there are inside a text shape's own bounds (its box
 * shrunk by 3 px, so an outline drawn around it does not count)
 */
function inkInside(n: number, shape: TextShape, scale: number): number {
  const c = layerCanvas(n)!;
  const ctx = c.getContext("2d")!;
  const ratio = c.width / c.getBoundingClientRect().width;
  const b = getShapeBounds(shape, ctx);
  const inset = 3;
  const x0 = Math.round((b.x * scale + inset) * ratio);
  const y0 = Math.round((b.y * scale + inset) * ratio);
  const w = Math.round((b.width * scale - 2 * inset) * ratio);
  const h = Math.round((b.height * scale - 2 * inset) * ratio);
  if (w <= 0 || h <= 0) return 0;
  const { data } = ctx.getImageData(x0, y0, w, h);
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 64) count++;
  return count;
}

function expectWithin(
  actual: { left: number; right: number },
  expected: { left: number; right: number },
  tolerance = 1
): void {
  expect(Math.abs(actual.left - expected.left)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual.right - expected.right)).toBeLessThanOrEqual(tolerance);
}

const style = (
  textAlign: Align,
  extra: Partial<TextStyle> = {}
): Partial<TextStyle> => ({
  textAlign,
  fontFamily: "monospace",
  fontSize: FONT_SIZE,
  color: "#000000",
  ...extra,
});

// ---------------------------------------------------------------------------

describe("a click with the Text tool opens the editor on the PDF page", () => {
  for (const [align, scale] of [
    ["left", 1],
    ["center", 1],
    ["right", 1],
    ["left", 1.5],
    ["center", 1.5],
    ["right", 1.5],
  ] as const) {
    it(`${align} text at page zoom ${scale}: one text shape on page 2, the editor's text where the canvas draws it`, async () => {
      await mount({ tool: "text", scale, textStyle: style(align) });
      // The click is over the page's own text, and the overlay takes it
      const ax = 150;
      const ay = 40;
      await clickPage(2, ax, ay, scale);
      expect(editor()).not.toBeNull();
      expect(pageEl(2)!.contains(editor())).toBe(true);
      expect(pageEl(1)!.contains(editor())).toBe(false);
      // Scaled with the page: the editor's font is the style's times the zoom
      expect(getComputedStyle(editor()!).fontSize).toBe(`${FONT_SIZE * scale}px`);
      await userEvent.keyboard(WORD);
      await nextFrames(1);

      // While typing: the anchor is the start (left), middle (centre) or end (right)
      const typing = editorGlyphs(2);
      const approx =
        align === "left"
          ? typing.left
          : align === "center"
            ? (typing.left + typing.right) / 2
            : typing.right;
      expect(Math.abs(approx - ax * scale)).toBeLessThanOrEqual(1);

      await userEvent.keyboard("{Enter}");
      await nextFrames();
      expect(editor()).toBeNull();

      // One text shape, on page 2 only, at the click point in page units
      expect(texts(1)).toHaveLength(0);
      expect(texts(2)).toHaveLength(1);
      const shape = texts(2)[0]!;
      expect(shape.text).toBe(WORD);
      expect(shape.textAlign).toBe(align);
      expect(shape.fontSize).toBe(FONT_SIZE);
      expect(Math.abs(shape.x - ax)).toBeLessThanOrEqual(1 / scale);
      expect(Math.abs(shape.y - ay)).toBeLessThanOrEqual(1 / scale);
      expect(seen.changes.every((c) => c.page === 2)).toBe(true);
      expect(seen.controllers[2]!.getShapes()).toHaveLength(1);
      expect(seen.controllers[1]!.getShapes()).toHaveLength(0);

      // After commit the canvas draws the text where the editor had it
      const drawn = canvasAdvance(2, shape, scale);
      expectWithin(typing, drawn);
      const ink = canvasInk(2);
      expect(ink).not.toBeNull();
      expect(ink!.left).toBeGreaterThanOrEqual(drawn.left - 1);
      expect(ink!.right).toBeLessThanOrEqual(drawn.right + 1);
      expect(ink!.left - drawn.left).toBeLessThan(4 * scale);
      expect(drawn.right - ink!.right).toBeLessThan(4 * scale);
      // and the same rows: the ink is inside the editor's line
      expect(ink!.top).toBeGreaterThanOrEqual(typing.top - 1);
      expect(ink!.bottom).toBeLessThanOrEqual(typing.bottom + 1);
      // The page 1 layer stayed empty
      expect(canvasInk(1)).toBeNull();
    });
  }

  it("a click on page 1 puts the text on page 1", async () => {
    await mount({ tool: "text", scale: 1, textStyle: style("left") });
    await clickPage(1, 60, 150, 1);
    await userEvent.keyboard("first");
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    expect(texts(1).map((s) => s.text)).toStrictEqual(["first"]);
    expect(texts(2)).toHaveLength(0);
    expect(canvasInk(2)).toBeNull();
  });

  it("while the text tool is on, only its overlay takes the click (the page's own text layer is below it)", async () => {
    await mount({ tool: "text", scale: 1 });
    const span = pageEl(1)!.querySelector<HTMLElement>(
      ".textLayer span:not(.markedContent)"
    )!;
    const r = span.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    expect(top).toBe(overlay(1));
    // with another tool the overlay is gone
    update({ tool: "select", scale: 1 });
    await nextFrames();
    expect(overlay(1)).toBeNull();
  });

  it("a read-only page opens no editor", async () => {
    await mount({ tool: "text", scale: 1, readOnly: true });
    expect(overlay(1)).toBeNull();
    expect(editor()).toBeNull();
  });
});

describe("double-click edits placed text", () => {
  const original = (): TextShape => ({
    ...createTextShape("old words", 60, 80, {
      fontSize: 22,
      fontFamily: "monospace",
      fontWeight: "bold",
      maxWidth: 400,
      style: { ...DEFAULT_TEXT_STYLE, fill: "#cc0000" },
    }),
    id: "keep-this-id",
    rotation: 0,
  });

  for (const scale of [1, 1.5]) {
    it(`opens on the text at page zoom ${scale}, where the canvas drew it; a commit keeps id, maxWidth and rotation`, async () => {
      const shape = original();
      await mount({ tool: "select", scale, initial: { 2: [shape] } });
      expect(texts(2)).toHaveLength(1);
      const before = canvasInk(2);
      expect(before).not.toBeNull();

      await userEvent.dblClick(layerCanvas(2)!, {
        position: { x: (shape.x + 12) * scale, y: (shape.y + 8) * scale },
      });
      await nextFrames(2);
      expect(editor()).not.toBeNull();
      expect(pageEl(2)!.contains(editor())).toBe(true);
      expect(editor()!.textContent).toBe("old words");
      // The text is out of the layer while it is edited, and the editor is
      // where it was (the left edge of the drawn text, within 1 px)
      // (the selection outline of the double-click's first click may leave a
      // stray column at the old edge at a fractional zoom: it is not the text)
      expect(inkInside(2, shape, scale)).toBe(0);
      expect(Math.abs(editorGlyphs(2).left - shape.x * scale)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(editorGlyphs(2).left - (before as { left: number }).left)
      ).toBeLessThanOrEqual(3 * scale);

      // The editor selects the text on open: typing replaces it
      await userEvent.keyboard("new words");
      await userEvent.keyboard("{Enter}");
      await nextFrames();

      expect(editor()).toBeNull();
      expect(texts(2)).toHaveLength(1);
      expect(texts(2)[0]).toStrictEqual({ ...shape, text: "new words" });
      expect(texts(2)[0]!.id).toBe("keep-this-id");
      expect(texts(2)[0]!.maxWidth).toBe(400);
      expect(texts(2)[0]!.rotation).toBe(0);
      expect(canvasInk(2)).not.toBeNull();
    });
  }

  it("a double-click that misses the text opens nothing", async () => {
    const shape = original();
    await mount({ tool: "select", scale: 1, initial: { 2: [shape] } });
    await userEvent.dblClick(layerCanvas(2)!, { position: { x: 250, y: 180 } });
    await nextFrames(2);
    expect(editor()).toBeNull();
    expect(texts(2)).toHaveLength(1);
  });
});

describe("Escape cancels", () => {
  it("new text: nothing is added", async () => {
    await mount({ tool: "text", scale: 1, textStyle: style("left") });
    await clickPage(1, 80, 60, 1);
    await userEvent.keyboard("not kept");
    await userEvent.keyboard("{Escape}");
    await nextFrames();
    expect(editor()).toBeNull();
    expect(texts(1)).toHaveLength(0);
    expect(seen.controllers[1]!.getShapes()).toHaveLength(0);
    expect(canvasInk(1)).toBeNull();
    // the tool is still on: the next click opens a new editor
    expect(overlay(1)).not.toBeNull();
  });

  it("placed text: it comes back as it was", async () => {
    const shape: TextShape = {
      ...createTextShape("as it was", 60, 80, {
        fontSize: 22,
        fontFamily: "monospace",
        style: { ...DEFAULT_TEXT_STYLE, fill: "#0000cc" },
      }),
      id: "stay",
    };
    await mount({ tool: "select", scale: 1, initial: { 1: [shape] } });
    await userEvent.dblClick(layerCanvas(1)!, { position: { x: 70, y: 88 } });
    await nextFrames(2);
    expect(editor()!.textContent).toBe("as it was");
    await userEvent.keyboard("changed my mind");
    await userEvent.keyboard("{Escape}");
    await nextFrames();
    expect(editor()).toBeNull();
    expect(texts(1)).toStrictEqual([shape]);
    expect(canvasInk(1)).not.toBeNull();
  });
});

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

describe("placed text past the page edge comes back exactly", () => {
  // 12 monospace letters at 20 px are about 144 wide: from x = 250 on a 300 pt
  // page the text runs past the edge. Loading leaves it; the bounds policy
  // would move it (to about x = 128) if it were added as new.
  const wide = (): TextShape => ({
    ...createTextShape("abcdefghijkl", 250, 80, {
      fontSize: 20,
      fontFamily: "monospace",
      style: { ...DEFAULT_TEXT_STYLE, fill: "#000000" },
    }),
    id: "edge",
  });

  it("Escape puts it back where it was", async () => {
    const shape = wide();
    await mount({ tool: "select", scale: 1, initial: { 2: [shape] } });
    dblclickEvent(layerCanvas(2)!, 262, 90);
    await nextFrames(2);
    expect(editor()!.textContent).toBe("abcdefghijkl");
    await userEvent.keyboard("{Escape}");
    await nextFrames();
    expect(texts(2)).toStrictEqual([shape]);
  });

  it("a double-click then Enter with no change does not move it", async () => {
    const shape = wide();
    await mount({ tool: "select", scale: 1, initial: { 2: [shape] } });
    dblclickEvent(layerCanvas(2)!, 262, 90);
    await nextFrames(2);
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    expect(texts(2)).toStrictEqual([shape]);
  });

  it("a lengthened edit is held to the page (only unchanged text is left where it was)", async () => {
    // "abcd" at x = 230 fits the 300 wide page; 12 letters (144 wide) do not
    const short: TextShape = {
      ...createTextShape("abcd", 230, 80, {
        fontSize: 20,
        fontFamily: "monospace",
        style: { ...DEFAULT_TEXT_STYLE, fill: "#000000" },
      }),
      id: "grow",
    };
    await mount({ tool: "select", scale: 1, initial: { 2: [short] } });
    dblclickEvent(layerCanvas(2)!, 240, 90);
    await nextFrames(2);
    await userEvent.keyboard("abcdefghijkl");
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    const [edited] = texts(2);
    expect(edited!.text).toBe("abcdefghijkl");
    expect(edited!.id).toBe("grow");
    expect(edited!.x).toBeLessThan(230);
    expect(edited!.x + 144).toBeLessThanOrEqual(300.5);
  });

  it("new text typed past the edge is still held to the page", async () => {
    await mount({
      tool: "text",
      scale: 1,
      textStyle: style("left", { fontSize: 20 }),
    });
    await clickPage(2, 250, 80, 1);
    await userEvent.keyboard("abcdefghijkl");
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    expect(texts(2)).toHaveLength(1);
    expect(texts(2)[0]!.x).toBeLessThan(250);
  });
});

describe("the page goes away with an editor open", () => {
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

  it("placed text being edited, nothing typed: it is still on the page", async () => {
    const shape = placed();
    await mount({ tool: "select", scale: 1, initial: { 2: [shape] } });
    await userEvent.dblClick(layerCanvas(2)!, { position: { x: 72, y: 88 } });
    await nextFrames(2);
    expect(editor()).not.toBeNull();
    expect(texts(2)).toHaveLength(0); // taken off the page for the edit
    update({ tool: "select", scale: 1, show: [1] });
    await nextFrames(4);
    expect(pageEl(2)).toBeUndefined();
    expect(texts(2)).toStrictEqual([shape]);
  });

  it("placed text being edited, words typed: they are kept (id, maxWidth, rotation too)", async () => {
    const shape = placed();
    await mount({ tool: "select", scale: 1, initial: { 2: [shape] } });
    await userEvent.dblClick(layerCanvas(2)!, { position: { x: 72, y: 88 } });
    await nextFrames(2);
    await userEvent.keyboard("changed words");
    update({ tool: "select", scale: 1, show: [1] });
    await nextFrames(4);
    expect(texts(2)).toStrictEqual([{ ...shape, text: "changed words" }]);
    // the page comes back with the text on it
    update({ tool: "select", scale: 1, show: [1, 2] });
    await until(() => pageEl(2) && layerCanvas(2));
    await nextFrames(6);
    expect(canvasInk(2)).not.toBeNull();
  });

  it("new text being typed is kept", async () => {
    await mount({ tool: "text", scale: 1, textStyle: style("left") });
    await clickPage(2, 80, 60, 1);
    await userEvent.keyboard("typed so far");
    update({ tool: "text", scale: 1, textStyle: style("left"), show: [1] });
    await nextFrames(4);
    expect(texts(2).map((s) => s.text)).toStrictEqual(["typed so far"]);
  });

  it("nothing typed in a new editor: nothing is added, and nothing is left over", async () => {
    await mount({ tool: "text", scale: 1, textStyle: style("left") });
    await clickPage(2, 80, 60, 1);
    update({ tool: "text", scale: 1, textStyle: style("left"), show: [1] });
    await nextFrames(4);
    // not even after the blur timer of the removed editor
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(texts(2)).toHaveLength(0);
  });
});

describe("what a double-click may open, and the canvas after a zoom", () => {
  it("a text that is not editable (behavior) is not opened", async () => {
    const shape: TextShape = {
      ...createTextShape("locked", 60, 80, {
        fontSize: 22,
        fontFamily: "monospace",
      }),
      id: "locked",
      behavior: "anchored",
    };
    await mount({ tool: "select", scale: 1, initial: { 1: [shape] } });
    await userEvent.dblClick(layerCanvas(1)!, { position: { x: 72, y: 88 } });
    await nextFrames(2);
    expect(editor()).toBeNull();
    expect(texts(1)).toStrictEqual([shape]);
  });

  it("a canvas made by a zoom has the Text tool's pointer events (the overlay takes the click)", async () => {
    await mount({ tool: "text", scale: 1 });
    expect(layerCanvas(1)!.style.pointerEvents).toBe("none");
    update({ tool: "text", scale: 1.5 });
    await nextFrames(6);
    expect(layerCanvas(1)!.style.pointerEvents).toBe("none");
    update({ tool: "select", scale: 1.5 });
    await nextFrames(3);
    expect(layerCanvas(1)!.style.pointerEvents).toBe("auto");
    update({ tool: "select", scale: 2 });
    await nextFrames(6);
    expect(layerCanvas(1)!.style.pointerEvents).toBe("auto");
  });
});

describe("textStyle on a PDF page", () => {
  it("the prop reaches the next text (editor and shape), per page", async () => {
    await mount({
      tool: "text",
      scale: 1,
      textStyle: {
        fontFamily: "serif",
        fontSize: 31,
        fontWeight: "bold",
        fontStyle: "italic",
        textAlign: "center",
        color: "#ff0000",
        opacity: 0.5,
      },
    });
    await clickPage(1, 150, 60, 1);
    const cs = getComputedStyle(editor()!);
    expect(cs.fontSize).toBe("31px");
    expect(cs.fontWeight).toBe("700");
    expect(cs.fontStyle).toBe("italic");
    expect(cs.textAlign).toBe("center");
    await userEvent.keyboard("styled");
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    const [shape] = texts(1);
    expect(shape).toMatchObject({
      text: "styled",
      fontFamily: "serif",
      fontSize: 31,
      fontWeight: "bold",
      fontStyle: "italic",
      textAlign: "center",
    });
    expect(shape!.style.fill).toBe("#ff0000");
    expect(shape!.style.fillOpacity).toBe(0.5);
    expect(shape!.style.stroke).toBe("none");
    // page 2's layer took the same style
    expect(seen.controllers[2]!.getTextStyle()).toMatchObject({
      fontSize: 31,
      textAlign: "center",
      color: "#ff0000",
    });
  });

  it("changing the prop affects the next text only", async () => {
    await mount({ tool: "text", scale: 1, textStyle: style("left", { fontSize: 18 }) });
    await clickPage(1, 40, 40, 1);
    await userEvent.keyboard("one");
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    update({ tool: "text", scale: 1, textStyle: style("left", { fontSize: 26 }) });
    await nextFrames();
    await clickPage(1, 40, 120, 1);
    await userEvent.keyboard("two");
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    expect(texts(1).map((s) => [s.text, s.fontSize])).toStrictEqual([
      ["one", 18],
      ["two", 26],
    ]);
  });

  it("a value set through the controller survives a change of another field; onTextStyleChange reports it", async () => {
    const reported: TextStyle[] = [];
    const onTextStyleChange = (s: TextStyle): void => {
      reported.push(s);
    };
    await mount({
      tool: "text",
      scale: 1,
      textStyle: { fontFamily: "monospace", fontSize: 18 },
      onTextStyleChange,
    });
    seen.controllers[1]!.setTextStyle({ color: "#00aa00", fontWeight: "bold" });
    await nextFrames(1);
    expect(reported.at(-1)).toMatchObject({ color: "#00aa00", fontWeight: "bold" });
    // Another field of the prop changes: the colour and weight stay
    update({
      tool: "text",
      scale: 1,
      textStyle: { fontFamily: "monospace", fontSize: 24 },
      onTextStyleChange,
    });
    await nextFrames(2);
    expect(seen.controllers[1]!.getTextStyle()).toMatchObject({
      fontSize: 24,
      color: "#00aa00",
      fontWeight: "bold",
    });
    await clickPage(1, 40, 40, 1);
    await userEvent.keyboard("green");
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    expect(texts(1)[0]).toMatchObject({ fontSize: 24, fontWeight: "bold" });
    expect(texts(1)[0]!.style.fill).toBe("#00aa00");
    // an inline literal with the same values reports nothing
    const count = reported.length;
    update({
      tool: "text",
      scale: 1,
      textStyle: { fontFamily: "monospace", fontSize: 24 },
      onTextStyleChange,
    });
    await nextFrames(2);
    expect(reported.length).toBe(count);
  });

  it("a render that changes textStyle and onTextStyleChange together reports to the new callback", async () => {
    const toOld: TextStyle[] = [];
    const toNew: TextStyle[] = [];
    await mount({
      tool: "text",
      scale: 1,
      textStyle: { fontSize: 18 },
      onTextStyleChange: (s) => toOld.push(s),
    });
    update({
      tool: "text",
      scale: 1,
      textStyle: { fontSize: 24 },
      onTextStyleChange: (s) => toNew.push(s),
    });
    await nextFrames(3);
    expect(toOld).toHaveLength(0);
    expect(toNew.length).toBeGreaterThan(0);
    expect(toNew.at(-1)!.fontSize).toBe(24);
  });

  it("the text style survives a zoom (the layer is re-attached at the new size)", async () => {
    await mount({ tool: "text", scale: 1, textStyle: style("left", { fontSize: 20 }) });
    seen.controllers[1]!.setTextStyle({ fontSize: 28 });
    update({ tool: "text", scale: 1.5, textStyle: style("left", { fontSize: 20 }) });
    await nextFrames(6);
    expect(seen.controllers[1]!.getTextStyle().fontSize).toBe(28);
    await clickPage(1, 40, 60, 1.5);
    expect(getComputedStyle(editor()!).fontSize).toBe(`${28 * 1.5}px`);
    await userEvent.keyboard("{Escape}");
  });
});

describe("the text layer, the marker and find overlays on the page", () => {
  it("with another tool the page's text layer is reachable (nothing sits over it)", async () => {
    for (const tool of ["select", "text-highlight"] as const) {
      await mount({ tool, scale: 1 });
      const span = pageEl(1)!.querySelector<HTMLElement>(
        ".textLayer span:not(.markedContent)"
      )!;
      const r = span.getBoundingClientRect();
      const top = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + r.height / 2
      );
      if (tool === "text-highlight") {
        expect(pageEl(1)!.querySelector(".textLayer")!.contains(top)).toBe(true);
      }
      expect(overlay(1)).toBeNull();
      root!.unmount();
      host!.remove();
      root = host = null;
    }
  });

  it("the marker still highlights a selection of the page's text", async () => {
    await mount({ tool: "text-highlight", scale: 1 });
    const span = await until(() =>
      pageEl(1)!.querySelector<HTMLElement>(".textLayer span:not(.markedContent)")
    );
    // The gesture the marker listens for: a mouse-down on the text layer, a
    // selection inside it, a mouse-up
    const r = span.getBoundingClientRect();
    const at = { bubbles: true, clientX: r.left + 2, clientY: r.top + r.height / 2 };
    span.dispatchEvent(new MouseEvent("mousedown", at));
    const range = document.createRange();
    range.selectNodeContents(span);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    span.dispatchEvent(new MouseEvent("mouseup", { ...at, clientX: r.right - 2 }));
    // the marker finalises the selection a frame after the mouse-up
    const marks = await until(() => {
      const found = (seen.shapes[1] ?? []).filter((s) => s.type === "text-highlight");
      return found.length > 0 ? found : null;
    });
    expect(marks.length).toBeGreaterThan(0);
    expect(texts(1)).toHaveLength(0);
  });

  it("a find overlay in the page's shapes stays while text is added", async () => {
    // what `usePdfFind` makes: an ephemeral backdrop rectangle over a match
    const find: DrawShape = {
      ...(createRectShape(20, 90, 60, 20) as DrawShape),
      id: "find-1",
      behavior: {
        persisted: false,
        selectable: false,
        editable: false,
        tracked: false,
        deletable: false,
        zOrder: 30,
        styleMode: "glass",
      },
    };
    await mount({
      tool: "text",
      scale: 1,
      textStyle: style("left"),
      overlay: { 1: [find] },
    });
    await clickPage(1, 120, 150, 1);
    await userEvent.keyboard("beside");
    await userEvent.keyboard("{Enter}");
    await nextFrames();
    expect(texts(1).map((s) => s.text)).toStrictEqual(["beside"]);
    const all = seen.controllers[1]!.getShapes();
    expect(all.some((s) => s.id === "find-1")).toBe(true);
    expect(all.some((s) => s.type === "text")).toBe(true);
  });
});
