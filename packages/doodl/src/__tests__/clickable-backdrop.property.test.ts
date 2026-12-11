// @vitest-environment jsdom
/**
 * Seeded contract property suite for clickable backdrop marks (i1676).
 *
 * Deterministic Mulberry32 PRNG across 5 invariants x 60 cases = 300 cases:
 *  (A) Selectable-over-clickable priority regardless of zOrder.
 *  (B) Clickable z-order (sortShapesByBehavior paint order) & opt-in.
 *  (C) Drag threshold (CLICK_DRAG_THRESHOLD_PX = 4 CSS px).
 *  (D) Zero state pollution (selection, undo history, deleteSelected).
 *  (E) Multi-page duplicate backdrop IDs emit clicked page's exact pageId, shape, bounds.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { createAnnotationDocument } from "../document/annotation-document";
import type { ShapeClickEvent } from "../document/types";
import { createPageView, type PageView } from "../page-view";
import {
  getShapeBounds,
  isPointInShape,
  sortShapesByBehavior,
} from "../shapes/common/dispatch";
import type { RectShape } from "../shapes/rect/types";
import {
  extendBehavior,
  isClickable,
  isSelectable,
  type ShapeBehaviorPreset,
  type ShapeBehaviorValue,
} from "../types/behavior";
import { click, installCanvasStubs, pointer } from "./doodl-harness";

const CASES_PER_PROPERTY = 60;
const CLICK_DRAG_THRESHOLD_PX = 4;

const NO_PAINT_STYLE: RectShape["style"] = {
  stroke: "none",
  strokeWidth: 0,
  fill: "none",
};

const SELECTABLE_NO_STROKE_STYLE: RectShape["style"] = {
  stroke: "none",
  strokeWidth: 0,
  fill: "#ff0",
  fillOpacity: 0.35,
};

const STROKED_FILL_STYLE: RectShape["style"] = {
  stroke: "#111",
  strokeWidth: 1,
  fill: "#ff0",
  fillOpacity: 0.3,
};

const SELECTABLE_PRESETS: readonly ShapeBehaviorPreset[] = [
  "interactive",
  "staged",
  "anchored",
  "pinned",
  "transient",
];

interface Rng {
  next(): number;
  int(min: number, max: number): number;
  float(min: number, max: number): number;
  bool(prob?: number): boolean;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: T[]): T[];
}

function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(min: number, max: number): number {
      return min + Math.floor(next() * (max - min + 1));
    },
    float(min: number, max: number): number {
      return min + next() * (max - min);
    },
    bool(prob = 0.5): boolean {
      return next() < prob;
    },
    pick<T>(items: readonly T[]): T {
      return items[Math.floor(next() * items.length)]!;
    },
    shuffle<T>(items: T[]): T[] {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        const tmp = out[i]!;
        out[i] = out[j]!;
        out[j] = tmp;
      }
      return out;
    },
  };
}

function makeRect(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  behavior: ShapeBehaviorValue,
  style: RectShape["style"]
): RectShape {
  return { id, type: "rect", x, y, width, height, behavior, style };
}

function makeCoveringRect(
  rng: Rng,
  id: string,
  px: number,
  py: number,
  behavior: ShapeBehaviorValue,
  style: RectShape["style"]
): RectShape {
  const left = rng.int(4, 30);
  const right = rng.int(4, 30);
  const top = rng.int(4, 24);
  const bottom = rng.int(4, 24);
  return makeRect(id, px - left, py - top, left + right, top + bottom, behavior, style);
}

const CLEANUP: (() => void)[] = [];

afterEach(() => {
  while (CLEANUP.length > 0) {
    CLEANUP.pop()?.();
  }
});

function mountView(
  doc: ReturnType<typeof createAnnotationDocument>,
  pageId: string | number,
  width = 300,
  height = 200,
  scale = 1
): { canvas: HTMLCanvasElement; view: PageView } {
  installCanvasStubs();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  document.body.appendChild(canvas);
  const view = createPageView(doc, pageId, canvas, { scale });
  CLEANUP.push(() => {
    view.destroy();
    canvas.remove();
  });
  return { canvas, view };
}

describe("clickable backdrop contract properties (seeded)", () => {
  it(`(A) selectable-over-clickable priority (${CASES_PER_PROPERTY} seeded cases)`, () => {
    const seed = 0x1676a001;
    const rng = createRng(seed);
    const doc = createAnnotationDocument();
    const { canvas } = mountView(doc, "1", 300, 200, 1);
    const events: ShapeClickEvent[] = [];
    doc.on("shapeClick", (e) => events.push(e));

    for (let c = 0; c < CASES_PER_PROPERTY; c++) {
      const px = rng.int(40, 260);
      const py = rng.int(35, 165);
      const shapes: RectShape[] = [];

      // 1..4 clickable backdrops overlapping (px, py) with arbitrary (including very high) zOrder
      const backdropCount = rng.int(1, 4);
      let maxBackdropZ = -100;
      for (let i = 0; i < backdropCount; i++) {
        const zOrder = rng.int(-50, 1000);
        if (zOrder > maxBackdropZ) maxBackdropZ = zOrder;
        const style = rng.bool(0.7) ? NO_PAINT_STYLE : STROKED_FILL_STYLE;
        shapes.push(
          makeCoveringRect(
            rng,
            `bg-${c}-${i}`,
            px,
            py,
            extendBehavior("backdrop", { clickable: true, zOrder }),
            style
          )
        );
      }

      // 1..3 selectable marks; at least one overlaps (px, py) and often has strictly lower zOrder
      const selCount = rng.int(1, 3);
      for (let i = 0; i < selCount; i++) {
        const preset = rng.pick(SELECTABLE_PRESETS);
        const zOrder = i === 0 ? rng.int(-200, maxBackdropZ - 1) : rng.int(-100, 1000);
        const behavior = extendBehavior(preset, { zOrder });
        const style = rng.bool() ? SELECTABLE_NO_STROKE_STYLE : STROKED_FILL_STYLE;
        if (i === 0 || rng.bool(0.6)) {
          shapes.push(makeCoveringRect(rng, `sel-${c}-${i}`, px, py, behavior, style));
        } else {
          shapes.push(
            makeRect(
              `sel-${c}-${i}`,
              rng.int(0, 220),
              rng.int(0, 140),
              rng.int(15, 50),
              rng.int(15, 40),
              behavior,
              style
            )
          );
        }
      }

      doc.setReadOnly(rng.bool(0.35));
      doc.setPageShapes("1", rng.shuffle(shapes));
      doc.clearSelection();
      events.length = 0;

      click(canvas, px, py);

      expect(events, `seed=${seed} case=${c}`).toHaveLength(0);
      expect(doc.getSelection().ids.length, `seed=${seed} case=${c}`).toBe(1);
    }
  });

  it(`(B) clickable z-order paint order & opt-in (${CASES_PER_PROPERTY} seeded cases)`, () => {
    const seed = 0x1676b002;
    const rng = createRng(seed);
    const doc = createAnnotationDocument();
    const { canvas } = mountView(doc, "1", 300, 200, 1);
    const events: ShapeClickEvent[] = [];
    doc.on("shapeClick", (e) => events.push(e));

    // Deliberately include ties in zOrder
    const zPool = [0, 10, 10, 25, 25, 50, 75, 100];

    for (let c = 0; c < CASES_PER_PROPERTY; c++) {
      const px = rng.int(40, 260);
      const py = rng.int(35, 165);
      const forceOptOutOnly = c % 4 === 0;
      const shapes: RectShape[] = [];
      const backdropCount = rng.int(2, 8);

      for (let i = 0; i < backdropCount; i++) {
        const zOrder = rng.pick(zPool);
        let behavior: ShapeBehaviorValue;
        if (forceOptOutOnly) {
          behavior = rng.bool()
            ? "backdrop"
            : extendBehavior("backdrop", { clickable: false, zOrder });
        } else {
          const mode = rng.int(0, 3);
          if (mode === 0) behavior = "backdrop";
          else if (mode === 1) behavior = extendBehavior("backdrop", { clickable: false, zOrder });
          else behavior = extendBehavior("backdrop", { clickable: true, zOrder });
        }

        const style = rng.bool(0.7) ? NO_PAINT_STYLE : STROKED_FILL_STYLE;
        const covers = rng.bool(0.65);
        const shape = covers
          ? makeCoveringRect(rng, `bg-${c}-${i}`, px, py, behavior, style)
          : makeRect(
              `bg-${c}-${i}`,
              rng.int(5, 250),
              rng.int(5, 155),
              rng.int(12, 45),
              rng.int(12, 35),
              behavior,
              style
            );
        shapes.push(shape);
      }

      // Add 0..2 disjoint selectable marks that do not hit (px, py)
      const selCount = rng.int(0, 2);
      for (let i = 0; i < selCount; i++) {
        const candidate = makeRect(
          `sel-${c}-${i}`,
          rng.int(0, 260),
          rng.int(0, 160),
          rng.int(10, 30),
          rng.int(10, 30),
          "interactive",
          SELECTABLE_NO_STROKE_STYLE
        );
        if (!isPointInShape({ x: px, y: py }, candidate)) {
          shapes.push(candidate);
        }
      }

      const shuffled = rng.shuffle(shapes);
      doc.setPageShapes("1", shuffled);
      doc.clearSelection();
      events.length = 0;

      // Oracle: visually topmost clickable non-selectable shape in sortShapesByBehavior order
      const clickableOrdered = sortShapesByBehavior(
        shuffled.filter((s) => !isSelectable(s.behavior) && isClickable(s.behavior))
      );
      let expectedWinner: RectShape | null = null;
      for (let i = clickableOrdered.length - 1; i >= 0; i--) {
        const s = clickableOrdered[i]!;
        if (isPointInShape({ x: px, y: py }, s)) {
          expectedWinner = s;
          break;
        }
      }

      click(canvas, px, py);

      if (expectedWinner === null) {
        expect(events, `seed=${seed} case=${c}`).toHaveLength(0);
      } else {
        expect(events, `seed=${seed} case=${c}`).toHaveLength(1);
        expect(events[0]!.id, `seed=${seed} case=${c}`).toBe(expectedWinner.id);
        expect(events[0]!.bounds, `seed=${seed} case=${c}`).toEqual(
          getShapeBounds(expectedWinner)
        );
        expect(events[0]!.point, `seed=${seed} case=${c}`).toEqual({ x: px, y: py });
      }
    }
  });

  it(`(C) drag threshold (${CLICK_DRAG_THRESHOLD_PX} CSS px) (${CASES_PER_PROPERTY} seeded cases)`, () => {
    const seed = 0x1676c003;
    const rng = createRng(seed);
    const scales = [0.5, 1, 1.5, 2] as const;
    const doc = createAnnotationDocument();
    const events: ShapeClickEvent[] = [];
    doc.on("shapeClick", (e) => events.push(e));

    const mounted = scales.map((scale, idx) => {
      const pageId = String(idx + 1);
      // Cover the entire 300x200 CSS canvas at any scale >= 0.5
      doc.setPageShapes(pageId, [
        makeRect(
          `bg-${pageId}`,
          0,
          0,
          640,
          440,
          extendBehavior("backdrop", { clickable: true }),
          NO_PAINT_STYLE
        ),
      ]);
      const { canvas } = mountView(doc, pageId, 300, 200, scale);
      return { pageId, canvas, scale };
    });

    for (let c = 0; c < CASES_PER_PROPERTY; c++) {
      const target = mounted[c % mounted.length]!;
      const x0 = rng.int(80, 220);
      const y0 = rng.int(60, 140);
      const mode = c % 4;
      events.length = 0;

      if (mode === 0) {
        // Plain click staying <= 4 CSS px across 0..3 intermediate moves + up
        pointer(target.canvas, "down", x0, y0);
        const steps = rng.int(0, 3);
        let lastX = x0;
        let lastY = y0;
        for (let s = 0; s < steps; s++) {
          if (s === 0 && c % 8 === 0) {
            // Exact boundary: 4.0 CSS px along a cardinal axis
            const dir = rng.int(0, 3);
            lastX = x0 + (dir === 0 ? 4 : dir === 1 ? -4 : 0);
            lastY = y0 + (dir === 2 ? 4 : dir === 3 ? -4 : 0);
          } else {
            const angle = rng.float(0, Math.PI * 2);
            const dist = rng.float(0, CLICK_DRAG_THRESHOLD_PX - 0.01);
            lastX = x0 + Math.cos(angle) * dist;
            lastY = y0 + Math.sin(angle) * dist;
          }
          pointer(target.canvas, "move", lastX, lastY);
        }
        pointer(target.canvas, "up", lastX, lastY);

        expect(events, `seed=${seed} case=${c} scale=${target.scale}`).toHaveLength(1);
        expect(events[0]!.id, `seed=${seed} case=${c}`).toBe(`bg-${target.pageId}`);
        expect(events[0]!.pageId, `seed=${seed} case=${c}`).toBe(target.pageId);
      } else if (mode === 1) {
        // Drag exceeding 4 CSS px during move and releasing there
        const angle = rng.float(0, Math.PI * 2);
        const dist = rng.float(CLICK_DRAG_THRESHOLD_PX + 0.05, 35);
        const x1 = x0 + Math.cos(angle) * dist;
        const y1 = y0 + Math.sin(angle) * dist;
        pointer(target.canvas, "down", x0, y0);
        pointer(target.canvas, "move", x1, y1);
        pointer(target.canvas, "up", x1, y1);
        expect(events, `seed=${seed} case=${c} mode=drag`).toHaveLength(0);
      } else if (mode === 2) {
        // Excursion > 4 CSS px during move, then returning to exact origin before up (latched)
        const angle = rng.float(0, Math.PI * 2);
        const dist = rng.float(CLICK_DRAG_THRESHOLD_PX + 0.05, 35);
        pointer(target.canvas, "down", x0, y0);
        pointer(target.canvas, "move", x0 + Math.cos(angle) * dist, y0 + Math.sin(angle) * dist);
        pointer(target.canvas, "move", x0, y0);
        pointer(target.canvas, "up", x0, y0);
        expect(events, `seed=${seed} case=${c} mode=return`).toHaveLength(0);
      } else {
        // Direct pointerup > 4 CSS px without intermediate pointermove
        const angle = rng.float(0, Math.PI * 2);
        const dist = rng.float(CLICK_DRAG_THRESHOLD_PX + 0.05, 35);
        pointer(target.canvas, "down", x0, y0);
        pointer(target.canvas, "up", x0 + Math.cos(angle) * dist, y0 + Math.sin(angle) * dist);
        expect(events, `seed=${seed} case=${c} mode=direct-up`).toHaveLength(0);
      }
    }
  });

  it(`(D) zero state pollution in selection, history, and deleteSelected (${CASES_PER_PROPERTY} seeded cases)`, () => {
    const seed = 0x1676d004;
    const rng = createRng(seed);

    for (let c = 0; c < CASES_PER_PROPERTY; c++) {
      const doc = createAnnotationDocument();
      const { canvas } = mountView(doc, "1", 300, 200, 1);
      const clickEvents: ShapeClickEvent[] = [];
      let historyChangeEvents = 0;
      doc.on("shapeClick", (e) => clickEvents.push(e));

      // Place 1..4 clickable backdrops in left region [10, 140] x [10, 180]
      const backdropCount = rng.int(1, 4);
      const backdrops: RectShape[] = [];
      for (let i = 0; i < backdropCount; i++) {
        const bx = rng.int(10, 80);
        const by = rng.int(10, 110);
        backdrops.push(
          makeRect(
            `bg-${i}`,
            bx,
            by,
            rng.int(30, 60),
            rng.int(25, 50),
            extendBehavior("backdrop", { clickable: true, zOrder: rng.int(1, 50) }),
            NO_PAINT_STYLE
          )
        );
      }

      // Place 0..3 selectable marks in disjoint right region [170, 280] x [10, 180]
      const selCount = rng.int(0, 3);
      const selectables: RectShape[] = [];
      for (let i = 0; i < selCount; i++) {
        selectables.push(
          makeRect(
            `sel-${i}`,
            rng.int(175, 230),
            rng.int(10, 130),
            rng.int(20, 45),
            rng.int(20, 40),
            "interactive",
            SELECTABLE_NO_STROKE_STYLE
          )
        );
      }

      doc.setPageShapes("1", [...backdrops, ...selectables]);

      // Optionally seed 1..2 prior undoable transactions so we test non-empty history too
      const priorOps = rng.int(0, 2);
      for (let op = 0; op < priorOps; op++) {
        const extra = makeRect(
          `extra-${op}`,
          rng.int(175, 235),
          rng.int(10, 130),
          20,
          20,
          "interactive",
          SELECTABLE_NO_STROKE_STYLE
        );
        doc.transact("Add", (tx) => tx.add("1", extra));
      }

      // Optionally pre-select a selectable mark before clicking backdrops
      if (selectables.length > 0 && rng.bool()) {
        doc.select([selectables[0]!.id]);
      }

      const undoCountBefore = doc.undoCount;
      const redoCountBefore = doc.redoCount;
      const historyBefore = doc.historyState();
      const backdropIds = new Set(backdrops.map((b) => b.id));
      const offHistory = doc.on("historyChange", () => {
        historyChangeEvents++;
      });

      // Click 1..4 times on clickable backdrops
      const clickCount = rng.int(1, 4);
      for (let k = 0; k < clickCount; k++) {
        const target = rng.pick(backdrops);
        const cx = target.x + Math.floor(target.width / 2);
        const cy = target.y + Math.floor(target.height / 2);
        click(canvas, cx, cy);

        // No backdrop ever enters selection
        for (const id of doc.getSelection().ids) {
          expect(backdropIds.has(id), `seed=${seed} case=${c}`).toBe(false);
        }
        expect(doc.getSelection().ids, `seed=${seed} case=${c}`).toEqual([]);
      }

      offHistory();

      // Every click emitted a shapeClick, with zero history pollution
      expect(clickEvents, `seed=${seed} case=${c}`).toHaveLength(clickCount);
      expect(historyChangeEvents, `seed=${seed} case=${c}`).toBe(0);
      expect(doc.undoCount, `seed=${seed} case=${c}`).toBe(undoCountBefore);
      expect(doc.redoCount, `seed=${seed} case=${c}`).toBe(redoCountBefore);
      expect(doc.historyState(), `seed=${seed} case=${c}`).toBe(historyBefore);

      // Programmatic select() rejects clickable backdrops
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        doc.select([...backdropIds]);
      } finally {
        warnSpy.mockRestore();
      }
      expect(doc.getSelection().ids, `seed=${seed} case=${c}`).toEqual([]);

      // selectAll() selects only selectable marks, and deleteSelected() preserves every backdrop
      doc.selectAll();
      for (const id of doc.getSelection().ids) {
        expect(backdropIds.has(id), `seed=${seed} case=${c}`).toBe(false);
      }
      doc.deleteSelected();
      const remainingIds = new Set(doc.getPageShapes("1").map((s) => s.id));
      for (const id of backdropIds) {
        expect(remainingIds.has(id), `seed=${seed} case=${c} missing ${id}`).toBe(true);
      }
    }
  });

  it(`(E) multi-page duplicate backdrop IDs emit clicked page's exact pageId, shape, and bounds (${CASES_PER_PROPERTY} seeded cases)`, () => {
    const seed = 0x1676e005;
    const rng = createRng(seed);
    const scales = [0.5, 1, 1.5, 2] as const;

    for (let c = 0; c < CASES_PER_PROPERTY; c++) {
      const doc = createAnnotationDocument();
      const pageCount = rng.int(2, 5);
      const dupCount = rng.int(1, 3);
      const dupIds = Array.from({ length: dupCount }, (_, i) => `dup-${i}`);

      const pages: {
        pageId: string;
        scale: number;
        canvas: HTMLCanvasElement;
        shapes: RectShape[];
      }[] = [];

      for (let p = 0; p < pageCount; p++) {
        const pageId = String(p + 1);
        const scale = rng.pick(scales);
        const { canvas } = mountView(doc, pageId, 320, 220, scale);
        const pageShapes: RectShape[] = [];

        // Place each duplicate ID in its own non-overlapping horizontal lane on every page
        // with page-distinct geometry so bounds strictly distinguish every page.
        for (let d = 0; d < dupCount; d++) {
          const laneX = 10 + d * 48 + (p % 3) * 3;
          const laneY = 12 + p * 8 + rng.int(0, 12);
          const width = 26 + p * 2 + rng.int(0, 8);
          const height = 22 + d * 3 + rng.int(0, 8);
          pageShapes.push(
            makeRect(
              dupIds[d]!,
              laneX,
              laneY,
              width,
              height,
              extendBehavior("backdrop", { clickable: true, zOrder: 10 + d }),
              NO_PAINT_STYLE
            )
          );
        }

        doc.setPageShapes(pageId, pageShapes);
        pages.push({ pageId, scale, canvas, shapes: pageShapes });
      }

      const events: ShapeClickEvent[] = [];
      doc.on("shapeClick", (e) => events.push(e));

      // Heavily exercise non-first pages as well as page 1
      const targetPageIndex = c % 5 === 0 ? 0 : rng.int(1, pageCount - 1);
      const targetPage = pages[targetPageIndex]!;
      const targetShape = rng.pick(targetPage.shapes);

      const pagePoint = {
        x: targetShape.x + targetShape.width / 2,
        y: targetShape.y + targetShape.height / 2,
      };
      const cssX = pagePoint.x * targetPage.scale;
      const cssY = pagePoint.y * targetPage.scale;

      click(targetPage.canvas, cssX, cssY);

      expect(events, `seed=${seed} case=${c} page=${targetPage.pageId}`).toHaveLength(1);
      const ev = events[0]!;
      expect(ev.id, `seed=${seed} case=${c}`).toBe(targetShape.id);
      expect(ev.pageId, `seed=${seed} case=${c}`).toBe(targetPage.pageId);
      expect(ev.shape.id, `seed=${seed} case=${c}`).toBe(targetShape.id);
      expect(ev.shape.pageId, `seed=${seed} case=${c}`).toBe(targetPage.pageId);
      expect(ev.bounds, `seed=${seed} case=${c}`).toEqual(getShapeBounds(targetShape));
      expect(ev.point.x, `seed=${seed} case=${c}`).toBeCloseTo(pagePoint.x, 5);
      expect(ev.point.y, `seed=${seed} case=${c}`).toBeCloseTo(pagePoint.y, 5);
    }
  });
});
