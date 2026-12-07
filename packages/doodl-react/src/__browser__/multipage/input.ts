/**
 * Real pointer and keyboard input for the multi-page tests (Vitest browser's `userEvent`, which
 * drives Chromium through Playwright), written against `MultiPageHarness` only.
 */

import { userEvent } from "@vitest/browser/context";
import type { MultiPageHarness, PageNumber } from "./adapter";

export interface Point {
  x: number;
  y: number;
}

export interface RectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Vitest's userEvent forwards the options to Playwright, whose `position` and
// `sourcePosition`/`targetPosition` are offsets inside the element. The public types of these
// options are empty, hence the casts. Vitest rescales the position objects it is given in place,
// so every call passes fresh copies, never a shared constant.
export type PositionedClick = Parameters<typeof userEvent.click>[1] & {
  position: Point;
};
export type PositionedDrag = Parameters<typeof userEvent.dragAndDrop>[2] & {
  sourcePosition: Point;
  targetPosition: Point;
};

/** Let React effects and pending canvas work settle. */
export const settle = (ms = 30): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export const RECT_1 = { from: { x: 30, y: 30 }, to: { x: 130, y: 100 } };
export const RECT_2 = { from: { x: 50, y: 60 }, to: { x: 200, y: 150 } };
export const inside = (r: { from: Point; to: Point }): Point => ({
  x: (r.from.x + r.to.x) / 2,
  y: (r.from.y + r.to.y) / 2,
});

/** The marks of a page, a rectangle each (the tests draw rects only). */
export const rectsOf = (h: MultiPageHarness, page: PageNumber): RectLike[] =>
  h.pageShapes(page) as unknown as RectLike[];

/** Drag with the current tool on one page, in page units (scale 1). */
export async function drag(
  h: MultiPageHarness,
  page: PageNumber,
  from: Point,
  to: Point,
): Promise<void> {
  const canvas = h.canvas(page);
  await userEvent.dragAndDrop(canvas, canvas, {
    sourcePosition: { x: from.x, y: from.y },
    targetPosition: { x: to.x, y: to.y },
  } as PositionedDrag);
  await settle();
}

export async function click(h: MultiPageHarness, page: PageNumber, at: Point): Promise<void> {
  await userEvent.click(h.canvas(page), {
    position: { x: at.x, y: at.y },
  } as PositionedClick);
  await settle();
}

/** Draw a rect with the rect tool; the engine selects the new mark. */
export const drawRect = drag;

export async function pressKeys(keys: string): Promise<void> {
  await userEvent.keyboard(keys);
  await settle();
}
export const pressDelete = (): Promise<void> => pressKeys("{Delete}");
export const pressUndo = (): Promise<void> => pressKeys("{Control>}z{/Control}");
export const pressRedo = (): Promise<void> => pressKeys("{Control>}{Shift>}z{/Shift}{/Control}");
