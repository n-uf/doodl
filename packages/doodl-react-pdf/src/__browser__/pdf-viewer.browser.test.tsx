/**
 * PdfAnnotationViewer on a real two-page PDF (page-aware rework, S4).
 *
 * The viewer owns one annotation document for all its pages: one selection, one
 * undo history, one tool and one keyboard. These checks run the real thing in
 * Chromium: react-pdf renders `fixtures/two-page.pdf`, the viewer's annotation
 * layers sit on top, and input is real pointer and keyboard input through
 * Vitest browser's `userEvent` (Playwright). Assertions go through the public
 * API: the document (`getDocument()`), the viewer's callbacks and its handle.
 */

import { userEvent } from "@vitest/browser/context";
import type { DrawShape } from "@n-uf/doodl";
import { afterEach, describe, expect, it } from "vitest";
import {
  fixturePdfFile,
  hideAndRevealViewer,
  mountViewer,
  until,
  type MountedViewer,
  type PageNumber,
  type ViewerOptions,
} from "./viewer-fixture";

interface Point {
  x: number;
  y: number;
}

interface RectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Vitest's userEvent forwards the options to Playwright, whose `position` and
// `sourcePosition`/`targetPosition` are offsets inside the element. The public
// types of these options are empty, hence the casts. Vitest rescales the position
// objects it is given in place, so every call passes fresh copies.
type PositionedClick = Parameters<typeof userEvent.click>[1] & { position: Point };
type PositionedDrag = Parameters<typeof userEvent.dragAndDrop>[2] & {
  sourcePosition: Point;
  targetPosition: Point;
};

let viewer: MountedViewer | null = null;

async function open(options: ViewerOptions = {}): Promise<MountedViewer> {
  viewer = await mountViewer(options);
  return viewer;
}

function vw(): MountedViewer {
  if (!viewer) throw new Error("viewer is not mounted");
  return viewer;
}

afterEach(() => {
  viewer?.unmount();
  viewer = null;
});

/** Let React effects and pending canvas work settle. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 40));

/** Drag with the current tool on one page, in CSS pixels (page units at scale 1). */
async function drag(page: PageNumber, from: Point, to: Point): Promise<void> {
  const canvas = vw().canvas(page);
  await userEvent.dragAndDrop(canvas, canvas, {
    sourcePosition: { x: from.x, y: from.y },
    targetPosition: { x: to.x, y: to.y },
  } as PositionedDrag);
  await settle();
}

async function click(page: PageNumber, at: Point): Promise<void> {
  await userEvent.click(vw().canvas(page), {
    position: { x: at.x, y: at.y },
  } as PositionedClick);
  await settle();
}

const press = async (keys: string): Promise<void> => {
  await userEvent.keyboard(keys);
  await settle();
};
const pressDelete = (): Promise<void> => press("{Delete}");
const pressUndo = (): Promise<void> => press("{Control>}z{/Control}");
const pressRedo = (): Promise<void> => press("{Control>}{Shift>}z{/Shift}{/Control}");

const shapesOf = (page: PageNumber): readonly DrawShape[] => vw().doc.getPageShapes(String(page));
const rectOf = (page: PageNumber): RectLike => shapesOf(page)[0] as unknown as RectLike;
const selectedIds = (): readonly string[] => vw().doc.getSelection().ids;
const selectedPages = (): string[] => [...vw().doc.getSelection().byPage.keys()];

const RECT_1 = { from: { x: 30, y: 30 }, to: { x: 130, y: 100 } };
const RECT_2 = { from: { x: 50, y: 60 }, to: { x: 200, y: 150 } };
const inside = (r: { from: Point; to: Point }): Point => ({
  x: (r.from.x + r.to.x) / 2,
  y: (r.from.y + r.to.y) / 2,
});

/** Draw a rect on each page (the last one drawn is selected), then switch to the select tool. */
async function drawBothAndSelectTool(): Promise<void> {
  await drag(1, RECT_1.from, RECT_1.to);
  await drag(2, RECT_2.from, RECT_2.to);
  await vw().update({ tool: "select" });
}

describe("PdfAnnotationViewer, scroll mode: one document for all pages", () => {
  it("renders the PDF and draws a rect in page units on the page that was dragged", async () => {
    await open();

    await drag(1, RECT_1.from, RECT_1.to);

    expect(shapesOf(1)).toHaveLength(1);
    expect(shapesOf(2)).toHaveLength(0);
    const rect = rectOf(1);
    expect(rect.x).toBeCloseTo(30, 0);
    expect(rect.y).toBeCloseTo(30, 0);
    expect(rect.width).toBeCloseTo(100, 0);
    expect(rect.height).toBeCloseTo(70, 0);
  });

  it("select on page 1, then on page 2: only one mark is selected", async () => {
    await open();
    await drawBothAndSelectTool();
    const [id1] = shapesOf(1).map((s) => s.id);
    const [id2] = shapesOf(2).map((s) => s.id);

    await click(1, inside(RECT_1));
    expect(selectedIds()).toEqual([id1]);
    expect(selectedPages()).toEqual(["1"]);

    await click(2, inside(RECT_2));
    expect(selectedIds()).toEqual([id2]);
    expect(selectedPages()).toEqual(["2"]);
    // the document-wide onSelectionChange heard both steps, the last one is the truth
    expect(vw().log.selection.at(-1)?.ids).toEqual([id2]);
    expect(vw().log.selection.at(-1)?.byPage.get("1")).toBeUndefined();
  });

  it("Delete removes only the selection and the host hears it per page", async () => {
    await open({ controlled: true });
    await drawBothAndSelectTool();
    await click(1, inside(RECT_1));
    expect(selectedPages()).toEqual(["1"]);

    await pressDelete();

    expect(shapesOf(1)).toHaveLength(0);
    expect(shapesOf(2)).toHaveLength(1);
    expect(selectedIds()).toEqual([]);
    // controlled mode: onAnnotationsChange(page, shapes) with the page number
    const last = vw().log.annotations.at(-1);
    expect(last?.page).toBe(1);
    expect(last?.shapes).toEqual([]);
  });

  it("undo goes back one step at a time across pages, redo forwards", async () => {
    await open();
    await drag(1, RECT_1.from, RECT_1.to);
    await drag(2, RECT_2.from, RECT_2.to);
    await vw().update({ tool: "select" });
    await click(1, inside(RECT_1));
    const before = { ...rectOf(1) };
    const mid = inside(RECT_1);
    await drag(1, mid, { x: mid.x + 40, y: mid.y + 20 });
    expect(rectOf(1).x).toBeCloseTo(before.x + 40, 0);

    // 1st undo: the move of the page 1 mark
    await pressUndo();
    expect(shapesOf(1)).toHaveLength(1);
    expect(rectOf(1).x).toBeCloseTo(before.x, 0);
    expect(rectOf(1).y).toBeCloseTo(before.y, 0);
    expect(shapesOf(2)).toHaveLength(1);

    // 2nd undo: the page 2 rect goes, page 1 stays
    await pressUndo();
    expect(shapesOf(2)).toHaveLength(0);
    expect(shapesOf(1)).toHaveLength(1);

    // 3rd undo: the page 1 rect goes
    await pressUndo();
    expect(shapesOf(1)).toHaveLength(0);
    expect(vw().doc.canUndo()).toBe(false);
    // onHistoryChange is document-wide: it ended on "nothing to undo, redo possible"
    expect(vw().log.history.at(-1)?.canUndo).toBe(false);
    expect(vw().log.history.at(-1)?.canRedo).toBe(true);

    // redo replays in the original order: page 1 rect, page 2 rect, the move
    await pressRedo();
    expect(shapesOf(1)).toHaveLength(1);
    expect(shapesOf(2)).toHaveLength(0);
    await pressRedo();
    expect(shapesOf(2)).toHaveLength(1);
    await pressRedo();
    expect(rectOf(1).x).toBeCloseTo(before.x + 40, 0);
  });

  it("zoom keeps the undo history and the selection", async () => {
    await open();
    await drag(1, RECT_1.from, RECT_1.to);
    const [id] = shapesOf(1).map((s) => s.id);
    expect(selectedIds()).toEqual([id]);

    await vw().update({ scale: 1.5 });

    expect(vw().doc.canUndo()).toBe(true);
    expect(selectedIds()).toEqual([id]);
    expect(shapesOf(1)).toHaveLength(1);

    await pressUndo();
    expect(shapesOf(1)).toHaveLength(0);
  });

  it("an undo on a page that is not shown still reaches the annotations (controlled)", async () => {
    // single mode shows one page: draw on page 1, show page 2, undo
    await open({ controlled: true, viewMode: "single" });
    await drag(1, RECT_1.from, RECT_1.to);
    expect(vw().log.annotations.at(-1)?.page).toBe(1);

    vw().handle.goToPage(2);
    await vw().waitForPage(2);
    // keys act while focus is inside the document root
    vw().root().focus();
    await pressUndo();

    expect(vw().doc.getPageShapes("1")).toHaveLength(0);
    const last = vw().log.annotations.at(-1);
    expect(last?.page).toBe(1);
    expect(last?.shapes).toEqual([]);
  });
});

describe("PdfAnnotationViewer with a host-created document", () => {
  it("adopts the document: its tool is the host's, one selection and history for the pages", async () => {
    // The viewer is given no `tool`: the document's own tool (rect, set by the host) draws.
    await open({ externalDocument: true });
    await drag(1, RECT_1.from, RECT_1.to);
    await drag(2, RECT_2.from, RECT_2.to);

    expect(shapesOf(1)).toHaveLength(1);
    expect(shapesOf(2)).toHaveLength(1);
    expect(selectedPages()).toEqual(["2"]);

    await pressUndo();
    expect(shapesOf(2)).toHaveLength(0);
    expect(shapesOf(1)).toHaveLength(1);
  });

  it("getDocument() returns the adopted document", async () => {
    await open({ externalDocument: true });

    expect(vw().handle.getDocument()).toBe(vw().doc);
  });
});

describe("PdfAnnotationViewer, single mode", () => {
  it("leaving a page drops its marks from the selection, so Delete cannot reach what is not shown", async () => {
    await open({ viewMode: "single" });
    await drag(1, RECT_1.from, RECT_1.to);
    expect(selectedPages()).toEqual(["1"]);

    vw().handle.goToPage(2);
    await vw().waitForPage(2);

    expect(selectedIds()).toEqual([]);
    expect(shapesOf(1)).toHaveLength(1);
  });

  it("an undo that changes another page shows that page", async () => {
    await open({ viewMode: "single" });
    await drag(1, RECT_1.from, RECT_1.to);
    vw().handle.goToPage(2);
    await vw().waitForPage(2);
    await drag(2, RECT_2.from, RECT_2.to);

    // the newest step is on page 2 (shown): stay
    await pressUndo();
    expect(shapesOf(2)).toHaveLength(0);
    expect(vw().handle.getCurrentPage()).toBe(2);

    // the next step is the page 1 rect: the viewer shows page 1
    await pressUndo();
    await until(() => vw().handle.getCurrentPage() === 1);
    expect(shapesOf(1)).toHaveLength(0);
  });

  it("arrows nudge a selected mark and leave page navigation alone; with nothing selected they navigate", async () => {
    await open({ viewMode: "single" });
    await drag(1, RECT_1.from, RECT_1.to);
    expect(selectedIds()).toHaveLength(1);
    const before = { ...rectOf(1) };

    await press("{ArrowRight}");

    expect(vw().handle.getCurrentPage()).toBe(1);
    expect(rectOf(1).x).toBeCloseTo(before.x + 1, 0);

    await press("{Escape}");
    expect(selectedIds()).toEqual([]);
    await press("{ArrowRight}");

    expect(vw().handle.getCurrentPage()).toBe(2);
    expect(shapesOf(1)).toHaveLength(1);
  });
});

describe("PdfAnnotationViewer with a File source", () => {
  it("renders both pages after StrictMode and a Suspense reveal replay its effects (no detached buffer)", async () => {
    const file = await fixturePdfFile();

    await open({ source: file, strict: true });
    // A Suspense boundary around the viewer hides it and reveals it again, as a lazy page does
    await hideAndRevealViewer();

    // The revealed viewer loads its document again and renders both pages
    const pages = await until(() => {
      const found = vw().root()?.querySelectorAll(".react-pdf__Page");
      return found?.length === 2 ? found : null;
    });
    expect([...pages].map((page) => page.getAttribute("data-page-number"))).toEqual(["1", "2"]);
    expect(vw().root().textContent).not.toContain("Failed to load PDF");

    // The pages are live: a drag on the second one draws there
    await vw().waitForPage(2);
    await drag(2, RECT_2.from, RECT_2.to);
    expect(shapesOf(2)).toHaveLength(1);
    expect(shapesOf(1)).toHaveLength(0);
  });
});
