// Match geometry of findTextInTextLayer: rects come from measured glyph boxes.
//
// Node environment, no layout engine: the per-character boxes are real
// PDF.js text-layer captures (pdfjs-dist 5.7.284, see
// scripts/capture-text-fixtures.mjs), fed through a stubbed
// Range.getBoundingClientRect. The rotated and wrapped cases are those same
// real boxes rotated or moved, which is what a browser reports for a rotated
// span (the axis-aligned box of each rotated glyph).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { __testOnly, findTextInTextLayer } from "../text-bounds-finder";
import jonathanWhitman from "./fixtures/jonathan-whitman.json";
import registeredAddress from "./fixtures/registered-address.json";
import softwareDevelopment from "./fixtures/software-development.json";

const { boundsOfGlyphs, splitIntoRows, mergeAdjacentBounds } = __testOnly;

interface Fixture {
  scale: number;
  chars: { c: string; r: number[]; n: number }[];
}

type Box = { left: number; top: number; right: number; bottom: number };
type Glyph = Box & { char: string; node: number };

/** Layer origin on the "screen" and the page scale used by the tests. */
const LAYER = { left: 100, top: 50 };
const SCALE = 1.5;

const rectOf = ({ left, top, right, bottom }: Box) => ({
  left,
  top,
  right,
  bottom,
  width: right - left,
  height: bottom - top,
  x: left,
  y: top,
});

const hull = (boxes: Box[]): Box => ({
  left: Math.min(...boxes.map((b) => b.left)),
  top: Math.min(...boxes.map((b) => b.top)),
  right: Math.max(...boxes.map((b) => b.right)),
  bottom: Math.max(...boxes.map((b) => b.bottom)),
});

/** Fixture characters as screen glyphs: box at LAYER + box. */
function glyphsOf(fixture: Fixture): Glyph[] {
  return fixture.chars.map(({ c, r, n }) => ({
    char: c,
    node: n,
    left: LAYER.left + r[0]!,
    top: LAYER.top + r[1]!,
    right: LAYER.left + r[2]!,
    bottom: LAYER.top + r[3]!,
  }));
}

/** Expected page-space rect of a hull of screen boxes. */
function page(box: Box) {
  return {
    x: (box.left - LAYER.left) / SCALE,
    y: (box.top - LAYER.top) / SCALE,
    width: (box.right - box.left) / SCALE,
    height: (box.bottom - box.top) / SCALE,
  };
}

/** Axis-aligned box of a glyph box rotated by `deg` around (cx, cy). */
function rotateGlyph(g: Glyph, deg: number, cx: number, cy: number): Glyph {
  const a = (deg * Math.PI) / 180;
  const corners = [
    [g.left, g.top],
    [g.right, g.top],
    [g.right, g.bottom],
    [g.left, g.bottom],
  ].map(([x, y]) => [
    cx + (x! - cx) * Math.cos(a) - (y! - cy) * Math.sin(a),
    cy + (x! - cx) * Math.sin(a) + (y! - cy) * Math.cos(a),
  ]);
  const xs = corners.map((p) => p[0]!);
  const ys = corners.map((p) => p[1]!);
  return {
    ...g,
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

function expectBoundsClose(
  actual: { x: number; y: number; width: number; height: number },
  expected: { x: number; y: number; width: number; height: number },
) {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
  expect(actual.width).toBeCloseTo(expected.width, 6);
  expect(actual.height).toBeCloseTo(expected.height, 6);
}

// =============================================================================
// Fake text layer: one span per text node, glyph boxes behind a stubbed Range
// =============================================================================

let rangeMeasurements = 0;

/** Text layer whose text nodes carry the given glyphs (grouped by `node`). */
function buildLayer(glyphs: Glyph[]): HTMLElement {
  const byNode = new Map<number, Glyph[]>();
  for (const g of glyphs) {
    const list = byNode.get(g.node) ?? [];
    list.push(g);
    byNode.set(g.node, list);
  }
  const boxes = new WeakMap<object, Glyph[]>();
  const nodes = [...byNode.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, list]) => {
      const span = {
        nodeType: 1,
        getBoundingClientRect: () => rectOf(hull(list)),
      };
      const textNode = {
        textContent: list.map((g) => g.char).join(""),
        parentNode: span,
      };
      boxes.set(textNode, list);
      return textNode;
    });

  let i = 0;
  const layer = {
    getBoundingClientRect: () =>
      rectOf({ left: LAYER.left, top: LAYER.top, right: 1100, bottom: 1050 }),
    __reset: () => {
      i = 0;
    },
    __next: () => nodes[i++] ?? null,
  };

  vi.stubGlobal("Node", { ELEMENT_NODE: 1 });
  vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
  vi.stubGlobal("document", {
    createTreeWalker: (root: typeof layer) => {
      root.__reset();
      return { nextNode: () => root.__next() };
    },
    createRange: () => {
      let node: object | null = null;
      let start = 0;
      let end = 0;
      return {
        setStart: (n: object, o: number) => {
          node = n;
          start = o;
        },
        setEnd: (_n: object, o: number) => {
          end = o;
        },
        getBoundingClientRect: () => {
          rangeMeasurements++;
          const list = (node && boxes.get(node)) ?? [];
          const slice = list.slice(start, end);
          if (slice.length === 0) return rectOf({ left: 0, top: 0, right: 0, bottom: 0 });
          return rectOf(hull(slice));
        },
      };
    },
  });
  return layer as unknown as HTMLElement;
}

beforeEach(() => {
  rangeMeasurements = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const find = (query: string, layer: HTMLElement, mergeRects = true) =>
  findTextInTextLayer(query, layer, { scale: SCALE, mergeRects });

// =============================================================================
// Proportional font: the rect follows the glyphs
// =============================================================================

describe("match geometry: proportional font line", () => {
  const glyphs = glyphsOf(softwareDevelopment);
  const text = softwareDevelopment.chars.map((c) => c.c).join("");

  it("a match mid-span covers exactly the matched glyph boxes", () => {
    const layer = buildLayer(glyphs);
    const [match] = find("DEVELOP", layer);
    const start = text.indexOf("DEVELOP");
    expect(match).toMatchObject({ startIndex: start, endIndex: start + 7 });
    expect(match!.bounds).toHaveLength(1);
    expectBoundsClose(match!.bounds[0]!, page(hull(glyphs.slice(start, start + 7))));
  });

  it("differs from the old character-count slice by whole glyphs", () => {
    const layer = buildLayer(glyphs);
    const [match] = find("TWARE", layer);
    const start = text.indexOf("TWARE");
    const end = start + "TWARE".length;
    // old rule: span box sliced by character fraction
    const span = hull(glyphs);
    const sliceRight =
      span.left + ((span.right - span.left) * end) / text.length;
    const oldRight = (sliceRight - LAYER.left) / SCALE;
    const b = match!.bounds[0]!;
    // the old right edge fell about 4.7 page units short of the E
    expect(Math.abs(b.x + b.width - oldRight)).toBeGreaterThan(4);
    // and the real rect ends at the right edge of the E
    expect(b.x + b.width).toBeCloseTo((glyphs[end - 1]!.right - LAYER.left) / SCALE, 6);
  });

  it("keeps the page-space y and height of the line", () => {
    const layer = buildLayer(glyphs);
    const [match] = find("SOFTWARE", layer);
    const line = hull(glyphs);
    expect(match!.bounds[0]!.y).toBeCloseTo((line.top - LAYER.top) / SCALE, 6);
    expect(match!.bounds[0]!.height).toBeCloseTo((line.bottom - line.top) / SCALE, 6);
  });

  it("a match crossing a space covers the gap between the words", () => {
    const layer = buildLayer(glyphs);
    const [match] = find("SOFTWARE DEVELOPMENT", layer);
    expect(match!.bounds).toHaveLength(1);
    expectBoundsClose(match!.bounds[0]!, page(hull(glyphs.slice(0, 20))));
  });

  it("measures only the matched glyphs", () => {
    const layer = buildLayer(glyphs);
    find("AGREEMENT", layer);
    expect(rangeMeasurements).toBe("AGREEMENT".length);
  });

  it("measures nothing for a layer without a match", () => {
    const layer = buildLayer(glyphs);
    expect(find("NOT HERE", layer)).toEqual([]);
    expect(rangeMeasurements).toBe(0);
  });
});

describe("match geometry: a match across spans", () => {
  const glyphs = glyphsOf(registeredAddress);
  const text = registeredAddress.chars.map((c) => c.c).join("");

  it("covers the glyphs of all spans in one rect", () => {
    const layer = buildLayer(glyphs);
    const [match] = find("Address: 575", layer);
    const start = text.indexOf("Address: 575");
    expect(match!.bounds).toHaveLength(1);
    expectBoundsClose(
      match!.bounds[0]!,
      page(hull(glyphs.slice(start, start + "Address: 575".length))),
    );
    // the three spans each hold part of it
    const nodes = new Set(
      glyphs.slice(start, start + "Address: 575".length).map((g) => g.node),
    );
    expect(nodes.size).toBe(3);
  });

  it("with mergeRects off gives one rect per span, each on its own glyphs", () => {
    const layer = buildLayer(glyphs);
    const [match] = find("Address: 575", layer, false);
    const start = text.indexOf("Address: 575");
    const matched = glyphs.slice(start, start + "Address: 575".length);
    const perNode = [0, 1, 2].map((n) => hull(matched.filter((g) => g.node === n)));
    expect(match!.bounds).toHaveLength(3);
    match!.bounds.forEach((b, i) => expectBoundsClose(b, page(perNode[i]!)));
  });

  it("a second line of the same layer keeps its own rows", () => {
    const layer = buildLayer(glyphsOf(jonathanWhitman));
    const [match] = find("Executive: Jonathan", layer);
    expect(match!.bounds).toHaveLength(1);
    expect(match!.text).toBe("Executive: Jonathan");
  });
});

// =============================================================================
// Rotated spans
// =============================================================================

describe("match geometry: rotated spans", () => {
  const base = glyphsOf(softwareDevelopment).slice(0, 20); // "SOFTWARE DEVELOPMENT"
  const pivot = { x: base[0]!.left, y: base[0]!.top };

  for (const deg of [90, 180, 270, 30, -15]) {
    it(`a ${deg} degree span gives one rect around the matched rotated glyphs`, () => {
      const rotated = base.map((g) => rotateGlyph(g, deg, pivot.x, pivot.y));
      const layer = buildLayer(rotated);
      const [match] = find("DEVELOP", layer);
      expect(match).toBeDefined();
      expect(match!.bounds).toHaveLength(1);
      const start = "SOFTWARE DEVELOPMENT".indexOf("DEVELOP");
      const matched = rotated.slice(start, start + 7);
      expectBoundsClose(match!.bounds[0]!, page(hull(matched)));
      // every matched glyph lies inside the rect, none outside the match
      const b = match!.bounds[0]!;
      for (const g of matched) {
        expect(g.left / SCALE).toBeGreaterThanOrEqual(
          b.x + LAYER.left / SCALE - 1e-6,
        );
        expect(g.right / SCALE).toBeLessThanOrEqual(
          b.x + b.width + LAYER.left / SCALE + 1e-6,
        );
      }
    });
  }

  it("a vertical span is not cut into one rect per glyph", () => {
    const rotated = base.map((g) => rotateGlyph(g, 90, pivot.x, pivot.y));
    expect(splitIntoRows(rotated)).toHaveLength(1);
  });
});

// =============================================================================
// A text node that wraps
// =============================================================================

describe("match geometry: a text node wrapped over two lines", () => {
  const first = glyphsOf(softwareDevelopment).slice(0, 8); // "SOFTWARE"
  const dx = first[0]!.left - (glyphsOf(softwareDevelopment)[9]!.left); // back to the left margin
  const second = glyphsOf(softwareDevelopment)
    .slice(9, 20) // "DEVELOPMENT"
    .map((g) => ({
      ...g,
      left: g.left + dx,
      right: g.right + dx,
      top: g.top + 40,
      bottom: g.bottom + 40,
    }));
  const wrapped = [...first, { ...glyphsOf(softwareDevelopment)[8]!, left: first[7]!.right, right: first[7]!.right + 6, top: first[0]!.top, bottom: first[0]!.bottom }, ...second];

  it("gives one rect per line, not one box over both", () => {
    const layer = buildLayer(wrapped.map((g) => ({ ...g, node: 0 })));
    const [match] = find("WARE DEVEL", layer);
    expect(match).toBeDefined();
    expect(match!.bounds).toHaveLength(2);
    const [top, bottom] = match!.bounds;
    expect(bottom!.y).toBeGreaterThan(top!.y + top!.height - 1e-6);
    // the first row ends at the E of SOFTWARE; the second starts at the left margin
    expect(top!.x + top!.width).toBeCloseTo(
      (first[7]!.right + 6 - LAYER.left) / SCALE,
      6,
    );
    expect(bottom!.x).toBeCloseTo((second[0]!.left - LAYER.left) / SCALE, 6);
  });

  it("splitIntoRows leaves a single line alone", () => {
    expect(splitIntoRows(first)).toHaveLength(1);
    expect(splitIntoRows([])).toEqual([]);
  });
});

// =============================================================================
// Pure geometry on measured boxes
// =============================================================================

describe("boundsOfGlyphs", () => {
  it("is the hull of the glyph boxes in page units", () => {
    const glyphs = glyphsOf(softwareDevelopment).slice(2, 6);
    const [b] = boundsOfGlyphs(glyphs, LAYER, SCALE);
    expectBoundsClose(b!, page(hull(glyphs)));
  });

  it("divides by the scale and subtracts the layer origin", () => {
    const g = { char: "x", left: 110, top: 60, right: 130, bottom: 90 };
    expect(boundsOfGlyphs([g], LAYER, 2)).toEqual([
      { x: 5, y: 5, width: 10, height: 15 },
    ]);
  });
});

describe("mergeAdjacentBounds: rows and hulls", () => {
  it("keeps the min top and max bottom of the merged rects", () => {
    const [merged] = mergeAdjacentBounds([
      { x: 10, y: 20, width: 30, height: 12 }, // 20..32
      { x: 40, y: 17, width: 20, height: 18 }, // 17..35
    ]);
    expect(merged).toEqual({ x: 10, y: 17, width: 50, height: 18 });
  });

  it("merges two glyph rows into two rects, in reading order", () => {
    const g = glyphsOf(softwareDevelopment);
    const rowA = [g.slice(0, 8), g.slice(8, 12)].map((s) => page(hull(s)));
    const down = (b: ReturnType<typeof page>) => ({ ...b, y: b.y + 40 });
    const rowB = [g.slice(12, 16), g.slice(16, 20)].map((s) => down(page(hull(s))));
    const merged = mergeAdjacentBounds([rowB[1]!, rowA[1]!, rowB[0]!, rowA[0]!]);
    expect(merged).toHaveLength(2);
    expect(merged[0]!.y).toBeLessThan(merged[1]!.y);
    expectBoundsClose(merged[0]!, page(hull(g.slice(0, 12))));
    expectBoundsClose(merged[1]!, down(page(hull(g.slice(12, 20)))));
  });

  it("the row tolerance follows the line height, not pixels", () => {
    // 8px apart in y is the same row for a 40px line, a different row for a 10px line
    const tall = mergeAdjacentBounds([
      { x: 0, y: 0, width: 50, height: 40 },
      { x: 50, y: 8, width: 50, height: 40 },
    ]);
    expect(tall).toHaveLength(1);
    const small = mergeAdjacentBounds([
      { x: 0, y: 0, width: 50, height: 10 },
      { x: 50, y: 8, width: 50, height: 10 },
    ]);
    expect(small).toHaveLength(2);
  });

  it("gives the same rows at 1x and 3x zoom", () => {
    const rects = [
      { x: 0, y: 0, width: 30, height: 12 },
      { x: 31, y: 2, width: 30, height: 12 },
      { x: 0, y: 16, width: 30, height: 12 },
      { x: 33, y: 16, width: 30, height: 12 }, // 3px gap: apart at any zoom
    ];
    const zoom = (k: number) =>
      rects.map((r) => ({ x: r.x * k, y: r.y * k, width: r.width * k, height: r.height * k }));
    const one = mergeAdjacentBounds(zoom(1));
    const three = mergeAdjacentBounds(zoom(3));
    expect(one).toHaveLength(3);
    expect(three).toHaveLength(one.length);
    three.forEach((b, i) =>
      expectBoundsClose(b, {
        x: one[i]!.x * 3,
        y: one[i]!.y * 3,
        width: one[i]!.width * 3,
        height: one[i]!.height * 3,
      }),
    );
  });

  it("returns a single rect or none unchanged", () => {
    expect(mergeAdjacentBounds([])).toEqual([]);
    const one = [{ x: 1, y: 2, width: 3, height: 4 }];
    expect(mergeAdjacentBounds(one)).toBe(one);
  });
});
