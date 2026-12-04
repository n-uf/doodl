/**
 * Text alignment of the inline editor in real Chromium.
 *
 * The editor sits at the text's anchor, and for centred and right-aligned text
 * its box grows around the anchor as the canvas draws the text. The typed text
 * has to be where the canvas draws it, so nothing jumps sideways on commit:
 *
 * - new text, left / centre / right (and under a canvas scale);
 * - placed text opened again with a double-click.
 */

import { userEvent } from "@vitest/browser/context";
import { registerBuiltinShapes, type TextShape } from "@n-uf/doodl";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";

registerBuiltinShapes();

const W = 600;
const H = 300;
const WORD = "abcdef";
const FONT_SIZE = 20;
/** The click, in CSS pixels of the canvas element (shape units are these / scale) */
const ANCHOR_CSS = { x: 300, y: 50 };
const ALIGNS = ["left", "center", "right"] as const;
type Align = (typeof ALIGNS)[number];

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

function render(textAlign: Align, scale: number): void {
  flushSync(() =>
    root.render(
      <Doodl
        ref={ref}
        width={W}
        height={H}
        scale={scale}
        initialTool="text"
        textStyle={{
          textAlign,
          fontFamily: "monospace",
          fontSize: FONT_SIZE,
          color: "#000000",
        }}
      />
    )
  );
}

const canvas = (): HTMLCanvasElement => host.querySelector("canvas")!;
const editor = (): HTMLElement | null =>
  host.querySelector<HTMLElement>("[contenteditable]");

/** Click the text tool's overlay at (x, y) in canvas units */
function clickOverlay(x: number, y: number, scale: number): void {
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

/** Where the typed text is, in canvas-element CSS pixels */
function editorGlyphs(): { left: number; right: number } {
  const range = document.createRange();
  range.selectNodeContents(editor()!);
  const r = range.getBoundingClientRect();
  const c = canvas().getBoundingClientRect();
  return { left: r.left - c.left, right: r.right - c.left };
}

/** Where the canvas draws a text shape's line, from the real font's width */
function canvasAdvance(
  shape: TextShape,
  scale: number
): { left: number; right: number } {
  const ctx = canvas().getContext("2d")!;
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

/** The columns that have ink on the canvas, in canvas-element CSS pixels */
function canvasInk(): { left: number; right: number } | null {
  const c = canvas();
  const ctx = c.getContext("2d")!;
  const ratio = c.width / c.getBoundingClientRect().width;
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let min = Infinity;
  let max = -Infinity;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! > 64) {
        if (x < min) min = x;
        if (x > max) max = x;
      }
    }
  }
  return max < 0 ? null : { left: min / ratio, right: (max + 1) / ratio };
}

const placed = (): TextShape => {
  const shapes = (ref.current?.doodl?.getShapes() ?? []).filter(
    (s): s is TextShape => s.type === "text"
  );
  expect(shapes).toHaveLength(1);
  return shapes[0]!;
};

function expectWithin(
  actual: { left: number; right: number },
  expected: { left: number; right: number },
  tolerance = 1
): void {
  expect(Math.abs(actual.left - expected.left)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual.right - expected.right)).toBeLessThanOrEqual(tolerance);
}

describe("the editor's text sits where the canvas draws it", () => {
  for (const [align, scale] of [
    ["left", 1],
    ["center", 1],
    ["right", 1],
    ["center", 2],
    ["right", 2],
  ] as const) {
    it(`new ${align} text at scale ${scale}: editor, then committed text`, async () => {
      render(align, scale);
      await nextFrames();
      clickOverlay(ANCHOR_CSS.x / scale, ANCHOR_CSS.y / scale, scale);
      await nextFrames(2);
      await userEvent.keyboard(WORD);
      await nextFrames(1);

      // While typing: the anchor is where the typed text starts (left), is
      // its middle (centre) or is its end (right)
      const typing = editorGlyphs();
      const ax = ANCHOR_CSS.x;
      const approx =
        align === "left"
          ? typing.left
          : align === "center"
            ? (typing.left + typing.right) / 2
            : typing.right;
      expect(Math.abs(approx - ax)).toBeLessThanOrEqual(1);

      await userEvent.keyboard("{Enter}");
      await nextFrames();
      expect(editor()).toBeNull();

      // After commit: the canvas draws the text where the editor had it
      const shape = placed();
      expect(shape.textAlign).toBe(align);
      const drawn = canvasAdvance(shape, scale);
      expectWithin(typing, drawn);

      // The pixels on the canvas agree (ink is inside the advance box, bar the
      // side bearings of the first and last letters)
      const ink = canvasInk();
      expect(ink).not.toBeNull();
      expect(ink!.left).toBeGreaterThanOrEqual(drawn.left - 1);
      expect(ink!.right).toBeLessThanOrEqual(drawn.right + 1);
      expect(ink!.left - drawn.left).toBeLessThan(4 * scale);
      expect(drawn.right - ink!.right).toBeLessThan(4 * scale);
    });
  }

  for (const [align, scale] of [
    ["center", 1],
    ["right", 1],
    ["center", 2],
    ["right", 2],
  ] as const) {
    it(`${align} text anchored near the right edge stays on one line (scale ${scale})`, async () => {
      render(align, scale);
      await nextFrames();
      const anchor = 560; // CSS px; the canvas is 600 wide, the text is wider than what is left
      clickOverlay(anchor / scale, ANCHOR_CSS.y / scale, scale);
      await nextFrames(2);
      await userEvent.keyboard("hello wide world text");
      await nextFrames(1);

      const range = document.createRange();
      range.selectNodeContents(editor()!);
      expect(range.getClientRects()).toHaveLength(1);
      expect(range.getBoundingClientRect().height).toBeLessThan(
        FONT_SIZE * scale * 1.5
      );
      const g = editorGlyphs();
      const approx = align === "center" ? (g.left + g.right) / 2 : g.right;
      expect(Math.abs(approx - anchor)).toBeLessThanOrEqual(1);
      // The text is wider than the room to the right of the anchor
      expect(g.right - g.left).toBeGreaterThan(600 - anchor);
    });
  }

  it("a Shift+Enter newline still breaks the line in centred text, and the box keeps its minimum width", async () => {
    render("center", 1);
    await nextFrames();
    clickOverlay(560, ANCHOR_CSS.y, 1);
    await nextFrames(2);
    expect(editor()!.getBoundingClientRect().width).toBeGreaterThanOrEqual(20);
    await userEvent.keyboard("ab");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    await userEvent.keyboard("cd");
    await nextFrames(1);
    const range = document.createRange();
    range.selectNodeContents(editor()!);
    expect(range.getBoundingClientRect().height).toBeGreaterThan(
      FONT_SIZE * 1.2 * 1.5
    );
    // Two letters wide: the box is as wide as its widest line, not the room left
    const g = editorGlyphs();
    expect(g.right - g.left).toBeLessThan(40);
    expect(editor()!.getBoundingClientRect().width).toBeGreaterThanOrEqual(20);
  });

  for (const align of ALIGNS) {
    it(`placed ${align} text opened with a double-click: the editor starts where the canvas drew it`, async () => {
      render(align, 1);
      await nextFrames();
      clickOverlay(ANCHOR_CSS.x, ANCHOR_CSS.y, 1);
      await nextFrames(2);
      await userEvent.keyboard(WORD);
      await userEvent.keyboard("{Enter}");
      await nextFrames();
      ref.current?.setTool("select");
      await nextFrames();

      const shape = placed();
      const drawn = canvasAdvance(shape, 1);
      const inkBefore = canvasInk();
      expect(inkBefore).not.toBeNull();

      const r = canvas().getBoundingClientRect();
      canvas().dispatchEvent(
        new MouseEvent("dblclick", {
          bubbles: true,
          clientX: r.left + (drawn.left + drawn.right) / 2,
          clientY: r.top + shape.y + FONT_SIZE / 2,
        })
      );
      await nextFrames(2);
      expect(editor()).not.toBeNull();
      expect(editor()!.textContent).toBe(WORD);
      expectWithin(editorGlyphs(), drawn);

      // Committing it unchanged puts the text where it was
      await userEvent.keyboard("{Enter}");
      await nextFrames();
      const after = placed();
      expect(after.x).toBe(shape.x);
      expect(after.y).toBe(shape.y);
      expectWithin(canvasInk()!, inkBefore!, 0.5);
    });
  }
});
