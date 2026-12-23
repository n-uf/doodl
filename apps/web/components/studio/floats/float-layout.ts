/**
 * Float geometry core: where each floating element of the studio card goes. Pure: no DOM, no React, runs in Node.
 * This is the only file in the repo that imports `@n-uf/placement` (pinned to an exact version in apps/web), and it
 * imports exactly three things: `fitFloat` from `/stack`, `positionPopup` and the `PositionerRule` type from `/popup`.
 * If a release of that package ever breaks them, the imports can be replaced by in-house code here; the golden tests in
 * float-layout.test.ts guard the behaviour either way.
 *
 * Coordinate convention: every rect is `{ x, y, w, h }` in ONE coordinate space chosen by the caller (the hook uses
 * viewport px from getBoundingClientRect), and the card, the homes and the viewport passed to one call share it. The
 * package's own rects use `width`/`height`; they are converted at the edge of this file and never leak out.
 */

import { fitFloat } from "@n-uf/placement/stack";
import { positionPopup, type PositionerRule } from "@n-uf/placement/popup";

export type Rect = { x: number; y: number; w: number; h: number };
export type Size = { w: number; h: number };

export type FloatId = "addr" | "actions" | "pdfbar" | "find" | "status" | "tools" | "panel";

/** `addr` is the document pill, `panel` the Data / Marker FX / Shortcuts sheet. */
export const FLOAT_IDS: readonly FloatId[] = ["addr", "actions", "pdfbar", "find", "status", "tools", "panel"];

/** Higher is kept first by keep-clear; a lower one moves out of its way. */
export const FLOAT_PRIORITY: Readonly<Record<FloatId, number>> = {
  tools: 6,
  panel: 5,
  addr: 4,
  actions: 4,
  pdfbar: 3,
  find: 3,
  status: 1,
};

export type Corner = "tl" | "tr" | "bl" | "br";

/** Distance from the nearest card corner to the float's matching corner (both axes, px; may be below 0 if outside). */
export type Anchor = { corner: Corner; x: number; y: number };

const CORNERS: readonly Corner[] = ["tl", "tr", "bl", "br"];

// ---------------------------------------------------------------------------------------------------------------------
// Edge conversion to and from the package's rect shape

type PkgRect = { x: number; y: number; width: number; height: number };
const toPkg = (r: Rect): PkgRect => ({ x: r.x, y: r.y, width: r.w, height: r.h });
const fromPkg = (r: PkgRect): Rect => ({ x: r.x, y: r.y, w: r.width, h: r.height });
/** `r` grown by `by` on every side (shrunk when negative, never below zero size). */
const grow = (r: Rect, by: number): Rect => {
  const w = Math.max(0, r.w + 2 * by);
  const h = Math.max(0, r.h + 2 * by);
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
};
/** -0 becomes 0, so offsets compare cleanly. */
const num = (n: number): number => n + 0;

// ---------------------------------------------------------------------------------------------------------------------
// Anchors

/** The anchor of `rect` on `card`: the nearest card corner (by the rect's centre) and the gaps to it. */
export function toAnchor(rect: Rect, card: Rect): Anchor {
  const left = rect.x + rect.w / 2 < card.x + card.w / 2;
  const top = rect.y + rect.h / 2 < card.y + card.h / 2;
  return {
    corner: `${top ? "t" : "b"}${left ? "l" : "r"}` as Corner,
    x: num(left ? rect.x - card.x : card.x + card.w - (rect.x + rect.w)),
    y: num(top ? rect.y - card.y : card.y + card.h - (rect.y + rect.h)),
  };
}

/** Where a float of `size` sits for `anchor` on `card`. Not clamped: `resolveFloats` clamps. */
export function fromAnchor(anchor: Anchor, size: Size, card: Rect): Rect {
  const left = anchor.corner === "tl" || anchor.corner === "bl";
  const top = anchor.corner === "tl" || anchor.corner === "tr";
  return {
    x: num(left ? card.x + anchor.x : card.x + card.w - anchor.x - size.w),
    y: num(top ? card.y + anchor.y : card.y + card.h - anchor.y - size.h),
    w: size.w,
    h: size.h,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Resolve

export type FloatInput = {
  id: FloatId;
  /** where the CSS puts it with no user offset, measured in the card's coordinate space */
  home: Rect;
  /** where the user dropped it; absent means "at home" */
  anchor?: Anchor;
  priority: number;
};

/**
 * The offset (dx, dy) each float needs from its home so it lies inside the card inset by `margin`.
 *
 * Floats are resolved from the highest priority down (ties keep the input order):
 * - with an anchor: placed by `fromAnchor`, then only clamped into the inset card. User intent wins: it is never pushed
 *   clear of another float, so it may overlap one;
 * - without one: moved from `home` to the nearest place clear of the floats already placed (each grown by `margin`),
 *   inside the card inset by `margin`. When no clear place exists the least-covering place is accepted: no retry, no
 *   resize.
 * A float larger than the inset card keeps its top-left corner on the inset card's. The offset is final minus home.
 *
 * `kept` is the place of a thing that never moves (the small phone over the dock). The floats of the top row start at
 * its right (`homesBeside`) and the others at home keep clear of it. The tools do not: the CSS sizes the thing to fit
 * over the dock, so it is never the dock that gives way. A float dropped on it stays there; see `isCovered`.
 *
 * `line` is the home of the floating line with the text under the mark. It moves aside for the status chip
 * (`placeLine`); only where that would leave too little of it does the chip keep clear of the line instead.
 */
export function resolveFloats(input: { card: Rect; margin: number; floats: readonly FloatInput[]; kept?: Rect; line?: Rect }): Map<FloatId, { dx: number; dy: number }> {
  const stage = toPkg(grow(input.card, -input.margin));
  const homes = input.kept ? homesBeside(input.floats, input.kept, input.margin) : new Map<FloatId, Rect>();
  const wall = input.kept ? [toPkg(grow(input.kept, input.margin))] : [];
  const order = input.floats.map((f, i) => ({ f, i })).sort((a, b) => b.f.priority - a.f.priority || a.i - b.i);
  const placed: PkgRect[] = [];
  const out = new Map<FloatId, { dx: number; dy: number }>();
  for (const { f } of order) {
    let fit: PkgRect;
    if (f.anchor) {
      const want = fromAnchor(f.anchor, { w: f.home.w, h: f.home.h }, input.card);
      fit = fitFloat(toPkg(want), stage, [], { stay: true }).rect;
    } else {
      const taken = placed.map((r) => toPkg(grow(fromPkg(r), input.margin)));
      const walls = f.id === "tools" ? taken : [...wall, ...taken];
      const home = toPkg(homes.get(f.id) ?? f.home);
      fit = fitFloat(home, stage, walls).rect;
      if (f.id === "status" && input.line && !lineBeside(input.line, fromPkg(fit), input.card, input.margin)) {
        fit = fitFloat(home, stage, [...walls, toPkg(grow(input.line, input.margin))]).rect;
      }
    }
    placed.push(fit);
    out.set(f.id, { dx: num(fit.x - f.home.x), dy: num(fit.y - f.home.y) });
  }
  return out;
}

/** The floats whose homes are the row (or two) at the top of the card. */
const TOP_ROW: readonly FloatId[] = ["addr", "actions", "pdfbar", "find"];

/** Do two rects share a pixel, or come closer than `gap`? */
const near = (a: Rect, b: Rect, gap = 0): boolean => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * New homes for the floats of the top row that would lie on `kept`: at its right, `margin` away, each at its own height.
 * A float this pushes into its neighbour pushes that one on by as much as it takes. The rest keep their homes and are
 * not in the answer; neither are the floats the user placed.
 */
export function homesBeside(floats: readonly FloatInput[], kept: Rect, margin: number): Map<FloatId, Rect> {
  const row = floats.filter((f) => !f.anchor && TOP_ROW.includes(f.id)).sort((a, b) => a.home.x - b.home.x);
  const homes = new Map<FloatId, Rect>();
  const walls: Rect[] = [kept];
  for (const { id, home } of row) {
    const at = { ...home };
    // only things on its left can be in the way, so each wall is passed once, from left to right
    for (const wall of [...walls].sort((a, b) => a.x - b.x)) if (near(at, wall, margin)) at.x = Math.max(at.x, wall.x + wall.w + margin);
    if (at.x === home.x) continue;
    homes.set(id, at);
    walls.push(at);
  }
  return homes;
}

/** The narrowest floating line: its two buttons and a few words. */
const LINE_MIN = 180;
/** The line moves in steps this wide, so a chip that gets a few px wider (another tool's name) does not move its buttons. */
const LINE_STEP = 40;

/**
 * The line beside a chip that stands in its row at its left: moved to the right in whole steps, and shorter only where
 * the card ends. Clear of the chip, it is the line itself; null when there is no such place for it.
 */
function lineBeside(line: Rect, chip: Rect, card: Rect, margin: number): Rect | null {
  if (!near(line, chip, margin - 0.5)) return line;
  if (chip.x + chip.w / 2 >= line.x + line.w / 2) return null;
  const x = line.x + Math.ceil((chip.x + chip.w + margin - line.x) / LINE_STEP) * LINE_STEP;
  const w = Math.min(line.w, card.x + card.w - margin - x);
  return w < LINE_MIN ? null : { ...line, x, w };
}

/**
 * Where the floating line goes, given the floats where `resolveFloats` put them: beside the status chip if that stands in
 * its row (a low window, where the flat dock pushes the chip up), else at home. A chip the visitor placed lies over it.
 */
export function placeLine(input: {
  line: Rect;
  card: Rect;
  margin: number;
  floats: readonly FloatInput[];
  offsets: ReadonlyMap<FloatId, { dx: number; dy: number }>;
}): Rect {
  const chip = input.floats.find((f) => f.id === "status" && !f.anchor);
  const o = chip && input.offsets.get("status");
  if (!chip || !o) return input.line;
  return lineBeside(input.line, { ...chip.home, x: chip.home.x + o.dx, y: chip.home.y + o.dy }, input.card, input.margin) ?? input.line;
}

/** Does one of the floats, where `resolveFloats` put them, lie on `kept`? Touching edges do not count. */
export function isCovered(kept: Rect, floats: readonly FloatInput[], offsets: ReadonlyMap<FloatId, { dx: number; dy: number }>): boolean {
  return floats.some(({ id, home }) => {
    const o = offsets.get(id);
    return !!o && near({ ...home, x: home.x + o.dx, y: home.y + o.dy }, kept, -0.5);
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Store

export type Store = { v: 1; anchors: Partial<Record<FloatId, Anchor>> };

const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * Reads the stored layout (the parsed JSON of `doodl-studio-layout`). Anything that does not fit is dropped, so that
 * float falls back to home: unknown ids, bad shapes, non-finite numbers, other versions, and the old
 * `{ addr: [dx, dy], ... }` shape.
 */
export function parseStore(raw: unknown): Store {
  const anchors: Store["anchors"] = {};
  if (typeof raw !== "object" || raw === null || (raw as { v?: unknown }).v !== 1) return { v: 1, anchors };
  const a = (raw as { anchors?: unknown }).anchors;
  if (typeof a !== "object" || a === null || Array.isArray(a)) return { v: 1, anchors };
  for (const id of FLOAT_IDS) {
    if (!Object.prototype.hasOwnProperty.call(a, id)) continue;
    const v = (a as Record<string, unknown>)[id] as { corner?: unknown; x?: unknown; y?: unknown } | null;
    if (typeof v !== "object" || v === null) continue;
    if (!CORNERS.includes(v.corner as Corner) || !isNum(v.x) || !isNum(v.y)) continue;
    anchors[id] = { corner: v.corner as Corner, x: v.x, y: v.y };
  }
  return { v: 1, anchors };
}

/** The value to write to `doodl-studio-layout` (as JSON). Only known ids and well-formed anchors are kept. */
export function serializeStore(anchors: Partial<Record<FloatId, Anchor>>): Store {
  return parseStore({ v: 1, anchors });
}

// ---------------------------------------------------------------------------------------------------------------------
// Popup

/**
 * The palette popover's rule: centred above its anchor (the swatch), 6 px apart. It flips below when there is no room
 * above, slides to stay inside the viewport at the sides, and is cut to the viewport if bigger.
 */
export const ABOVE_CENTRE: PositionerRule = {
  anchor: { x: 0, y: -1 },
  gravity: { x: 0, y: -1 },
  offset: { x: 0, y: -6 },
  flip: true,
  slide: true,
  resize: true,
};

/**
 * The popover of a vertical dock: centred beside its anchor, 10 px apart, on the left (the dock stands near the right
 * edge more often than not); it flips to the right when there is no room on the left, slides inside, and is cut to
 * the viewport if bigger.
 */
export const LEFT_CENTRE: PositionerRule = {
  anchor: { x: -1, y: 0 },
  gravity: { x: -1, y: 0 },
  offset: { x: -10, y: 0 },
  flip: true,
  slide: true,
  resize: true,
};

/** The same above a horizontal bar's style chip (10 px apart). */
export const ABOVE_CHIP: PositionerRule = { ...ABOVE_CENTRE, offset: { x: 0, y: -10 } };

/** Where a popup of `size` goes for `anchor` (the swatch's rect), kept inside `viewport`. Same coordinate space. */
export function popupRect(anchor: Rect, size: Size, viewport: Rect, rule: PositionerRule = ABOVE_CENTRE): Rect {
  return fromPkg(positionPopup(toPkg(anchor), { width: size.w, height: size.h }, toPkg(viewport), rule).rect);
}
