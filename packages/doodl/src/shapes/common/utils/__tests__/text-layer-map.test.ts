// @vitest-environment jsdom
//
// The shared text map: extraction under a mark and the finder read a text layer
// through one map, so the text a mark captures is found again by a search for it.
// jsdom has no layout: every character box is stubbed (Range.getBoundingClientRect
// for a character, Element.getBoundingClientRect for a span); the real fixtures
// carry boxes captured from PDF.js (see scripts/capture-text-fixtures.mjs).

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { Bounds } from "../../../../types/geometry";
import { findTextInTextLayer } from "../text-bounds-finder";
import { extractTextFromBounds } from "../text-intersection";
import type { TextAreaGeometry } from "../text-region";
import {
  buildCharTextMap,
  buildTextMap,
  mapTextLayer,
  type MapRun,
} from "../text-layer-map";
import jonathanWhitman from "./fixtures/jonathan-whitman.json";
import registeredAddress from "./fixtures/registered-address.json";
import softwareDevelopment from "./fixtures/software-development.json";

// =============================================================================
// A fake text layer with stubbed boxes
// =============================================================================

type Box = { left: number; top: number; right: number; bottom: number };

/** One span: its text and a box per character, in layer pixels. */
interface SpanSpec {
  text: string;
  boxes: Box[];
}

const LAYER = { left: 100, top: 50 };
const SCALE = 2;

const boxes = new WeakMap<Text, Box[]>();

const rangeProto = Range.prototype as { getBoundingClientRect?: unknown };
let savedRangeRect: unknown;

beforeAll(() => {
  savedRangeRect = rangeProto.getBoundingClientRect;
  (Range.prototype as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect =
    function (this: Range): DOMRect {
      const list = boxes.get(this.startContainer as Text) ?? [];
      const slice = list.slice(this.startOffset, this.endOffset);
      if (slice.length === 0) return new DOMRect(0, 0, 0, 0);
      const left = Math.min(...slice.map((b) => b.left));
      const top = Math.min(...slice.map((b) => b.top));
      const right = Math.max(...slice.map((b) => b.right));
      const bottom = Math.max(...slice.map((b) => b.bottom));
      return new DOMRect(left, top, right - left, bottom - top);
    };
});

afterAll(() => {
  rangeProto.getBoundingClientRect = savedRangeRect;
});

afterEach(() => {
  document.body.innerHTML = "";
});

/** A text layer of one span per spec (boxes are layer pixels, placed at the layer origin). */
function buildLayer(specs: SpanSpec[]): HTMLElement {
  const layer = document.createElement("div");
  layer.getBoundingClientRect = () => new DOMRect(LAYER.left, LAYER.top, 800, 1000);
  document.body.appendChild(layer);

  for (const spec of specs) {
    const span = document.createElement("span");
    const text = document.createTextNode(spec.text);
    span.appendChild(text);
    layer.appendChild(span);
    const placed = spec.boxes.map((b) => ({
      left: LAYER.left + b.left,
      top: LAYER.top + b.top,
      right: LAYER.left + b.right,
      bottom: LAYER.top + b.bottom,
    }));
    boxes.set(text, placed);
    const left = Math.min(...placed.map((b) => b.left));
    const top = Math.min(...placed.map((b) => b.top));
    const right = Math.max(...placed.map((b) => b.right));
    const bottom = Math.max(...placed.map((b) => b.bottom));
    span.getBoundingClientRect = () => new DOMRect(left, top, right - left, bottom - top);
  }
  return layer;
}

/** Spans of 10 x 20 characters on one line, `gap` px between spans. */
function lineOf(
  parts: string[],
  { gap = 0, top = 0, left = 0 }: { gap?: number; top?: number; left?: number } = {}
): SpanSpec[] {
  let x = left;
  return parts.map((text) => {
    const span: SpanSpec = {
      text,
      boxes: [...text].map((_, i) => ({
        left: x + i * 10,
        top,
        right: x + i * 10 + 10,
        bottom: top + 20,
      })),
    };
    x += text.length * 10 + gap;
    return span;
  });
}

/** The spans of a captured fixture (one span per text node). */
function fixtureSpans(fixture: {
  chars: { c: string; r: number[]; n: number }[];
}): SpanSpec[] {
  const byNode = new Map<number, { c: string; r: number[] }[]>();
  for (const ch of fixture.chars) {
    const list = byNode.get(ch.n) ?? [];
    list.push(ch);
    byNode.set(ch.n, list);
  }
  return [...byNode.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, list]) => ({
      text: list.map((ch) => ch.c).join(""),
      boxes: list.map(({ r }) => ({
        left: r[0] ?? 0,
        top: r[1] ?? 0,
        right: r[2] ?? 0,
        bottom: r[3] ?? 0,
      })),
    }));
}

/** Canvas bounds (what a shape stores) of a layer-pixel rectangle. */
function canvas(left: number, top: number, right: number, bottom: number): Bounds {
  return {
    x: left / SCALE,
    y: top / SCALE,
    width: (right - left) / SCALE,
    height: (bottom - top) / SCALE,
  };
}

const NO_OFFSET = { x: 0, y: 0 };

function extract(layer: HTMLElement, bounds: Bounds, snap: "char" | "word"): string {
  return extractTextFromBounds(layer, bounds, SCALE, NO_OFFSET, { snap });
}

function find(text: string, layer: HTMLElement, ignoreCase = true) {
  return findTextInTextLayer(text, layer, { scale: SCALE, ignoreCase });
}

// =============================================================================
// One separator rule on both paths
// =============================================================================

describe("adjacent spans read the same on both paths", () => {
  it('"John" + "Smith" with a visible gap is "John Smith" for extraction and for search', () => {
    // 8px between the spans: 0.4 of the 20px line, above the 0.15 threshold.
    const layer = buildLayer(lineOf(["John", "Smith"], { gap: 8 }));
    const whole = canvas(-5, -5, 200, 25);

    expect(extract(layer, whole, "word")).toBe("John Smith");
    expect(extract(layer, whole, "char")).toBe("John Smith");
    expect(mapTextLayer(layer).text).toBe("John Smith");
    expect(find("John Smith", layer)).toHaveLength(1);
    expect(find("JohnSmith", layer)).toHaveLength(0);
  });

  it('"Smi" + "th" touching is "Smith" for extraction and for search', () => {
    const layer = buildLayer(lineOf(["Smi", "th"]));
    const whole = canvas(-5, -5, 200, 25);

    expect(extract(layer, whole, "word")).toBe("Smith");
    // Used to be "Smi th": the character path joined every span with a space.
    expect(extract(layer, whole, "char")).toBe("Smith");
    expect(mapTextLayer(layer).text).toBe("Smith");
    expect(find("Smith", layer)).toHaveLength(1);
    expect(find("Smi th", layer)).toHaveLength(0);
  });

  it("a gap just above and just below the threshold decides alike on both paths", () => {
    // threshold = 0.15 * 20px = 3px
    const apart = buildLayer(lineOf(["ab", "cd"], { gap: 3.5 }));
    const touching = buildLayer(lineOf(["ab", "cd"], { gap: 2.5 }));
    const whole = canvas(-5, -5, 200, 25);

    expect(extract(apart, whole, "word")).toBe("ab cd");
    expect(extract(apart, whole, "char")).toBe("ab cd");
    expect(find("ab cd", apart)).toHaveLength(1);

    expect(extract(touching, whole, "word")).toBe("abcd");
    expect(extract(touching, whole, "char")).toBe("abcd");
    expect(find("abcd", touching)).toHaveLength(1);
  });

  it("the threshold is relative to the font height: the same layout at 3x zoom reads alike", () => {
    const specs = (zoom: number): SpanSpec[] => {
      const h = 20 * zoom;
      const w = 10 * zoom;
      return [
        {
          text: "ab",
          boxes: [0, 1].map((i) => ({ left: i * w, top: 0, right: i * w + w, bottom: h })),
        },
        {
          text: "cd",
          boxes: [0, 1].map((i) => ({
            left: 2 * w + 4 * zoom + i * w,
            top: 0,
            right: 2 * w + 4 * zoom + i * w + w,
            bottom: h,
          })),
        },
      ];
    };
    for (const zoom of [1, 3]) {
      const layer = buildLayer(specs(zoom));
      const whole = canvas(-5, -5, 300 * zoom, 25 * zoom);
      expect(extract(layer, whole, "word")).toBe("ab cd");
      expect(extract(layer, whole, "char")).toBe("ab cd");
      expect(find("ab cd", layer)).toHaveLength(1);
    }
  });

  it("spans that run over each other are two words on both paths", () => {
    // "Registered" 0..100, "Address" starts 40px inside it
    const layer = buildLayer([
      ...lineOf(["Registered"]),
      ...lineOf(["Address"], { left: 60 }),
    ]);
    const whole = canvas(-5, -5, 300, 25);

    expect(extract(layer, whole, "word")).toBe("Registered Address");
    expect(extract(layer, whole, "char")).toBe("Registered Address");
    expect(find("Registered Address", layer)).toHaveLength(1);
  });

  it("a soft hyphen at the end of a span keeps the word whole for the finder", () => {
    const layer = buildLayer(lineOf(["confi­", "dential"], { gap: 8 }));
    expect(find("confidential", layer)).toHaveLength(1);
  });

  it("a space span between two runs is the only separator", () => {
    const layer = buildLayer(lineOf(["Jonathan", " ", "Whitman"], { gap: 0 }));
    const whole = canvas(-5, -5, 300, 25);

    expect(extract(layer, whole, "word")).toBe("Jonathan Whitman");
    expect(extract(layer, whole, "char")).toBe("Jonathan Whitman");
    expect(mapTextLayer(layer).text).toBe("Jonathan Whitman");
  });

  it("two lines read with one space, whatever the order of the spans in the DOM", () => {
    const layer = buildLayer([
      ...lineOf(["second line"], { top: 20 }),
      ...lineOf(["first line"], { top: 0 }),
    ]);
    const whole = canvas(-5, -5, 300, 45);

    // Extraction reads in reading order (line by line) ...
    expect(extract(layer, whole, "word")).toBe("first line second line");
    expect(extract(layer, whole, "char")).toBe("first line second line");
    // ... the finder reads the layer in document order, separated by the same rule.
    expect(mapTextLayer(layer).text).toBe("second line first line");
  });
});

// =============================================================================
// Round trip on the real PDF.js fixtures
// =============================================================================

/**
 * A page of three real lines: the SOFTWARE DEVELOPMENT heading, and the
 * "Registered Address" and "Authorized Executive" lines under each other.
 */
function page(): HTMLElement {
  return buildLayer([
    ...fixtureSpans(softwareDevelopment),
    ...fixtureSpans(registeredAddress),
    ...fixtureSpans(jonathanWhitman),
  ]);
}

function lineBox(fixture: { chars: { r: number[] }[] }): Box {
  return {
    left: Math.min(...fixture.chars.map((c) => c.r[0] ?? 0)),
    top: Math.min(...fixture.chars.map((c) => c.r[1] ?? 0)),
    right: Math.max(...fixture.chars.map((c) => c.r[2] ?? 0)),
    bottom: Math.max(...fixture.chars.map((c) => c.r[3] ?? 0)),
  };
}

/** x of the centre of the nth character of the fixture line that starts with `needle`'s first occurrence. */
function charCentre(
  fixture: { chars: { c: string; r: number[] }[] },
  needle: string,
  offset = 0
): number {
  const text = fixture.chars.map((c) => c.c).join("");
  const at = text.indexOf(needle) + offset;
  const r = fixture.chars[at]?.r ?? [0, 0, 0, 0];
  return ((r[0] ?? 0) + (r[2] ?? 0)) / 2;
}

/** Do two canvas rectangles share area? */
function overlaps(a: Bounds, b: Bounds): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

describe("round trip: what a mark captures, a search finds at the mark's place", () => {
  const marks: {
    name: string;
    bounds: Bounds;
    geometry?: TextAreaGeometry;
    snaps?: ("word" | "char")[];
  }[] = (() => {
    const heading = lineBox(softwareDevelopment);
    const address = lineBox(registeredAddress);
    const executive = lineBox(jonathanWhitman);
    return [
      {
        name: "words inside one span",
        bounds: canvas(
          charCentre(jonathanWhitman, "Jonathan R. Whitman") - 2,
          executive.top,
          charCentre(jonathanWhitman, "Jonathan R. Whitman", 18) + 2,
          executive.bottom
        ),
      },
      {
        name: "across three spans of a line (the space span between them included)",
        bounds: canvas(
          executive.left - 4,
          executive.top,
          charCentre(jonathanWhitman, "Jonathan R. Whitman", 18) + 2,
          executive.bottom
        ),
      },
      {
        name: "starting mid-word, so the snap decides",
        bounds: canvas(
          charCentre(softwareDevelopment, "FTWARE"),
          heading.top,
          charCentre(softwareDevelopment, "DEVELOPMENT", 10),
          heading.bottom
        ),
      },
      {
        name: "two whole lines",
        bounds: canvas(
          address.left - 4,
          address.top,
          Math.max(address.right, executive.right) + 4,
          executive.bottom
        ),
      },
      {
        // the tail of the first line and the head of the second: a staircase outline
        name: "the tail of one line and the head of the next (polygon)",
        snaps: ["word"],
        ...(() => {
          const xs = charCentre(registeredAddress, "575") - 2;
          const xe = charCentre(jonathanWhitman, "Jonathan R. Whitman", 10) + 2;
          const mid = (address.bottom + executive.top) / 2;
          const left = address.left - 4;
          const right = Math.max(address.right, executive.right) + 4;
          const pts = [
            [xs, address.top],
            [right, address.top],
            [right, mid],
            [xe, mid],
            [xe, executive.bottom],
            [left, executive.bottom],
            [left, mid],
            [xs, mid],
          ] as const;
          return {
            bounds: canvas(left, address.top, right, executive.bottom),
            geometry: {
              kind: "polygon" as const,
              points: pts.map(([x, y]) => ({ x: x / SCALE, y: y / SCALE })),
            },
          };
        })(),
      },
    ];
  })();

  for (const snap of ["word", "char"] as const) {
    for (const { name, bounds, geometry, snaps } of marks) {
      if (snaps && !snaps.includes(snap)) continue;
      it(`${snap} snap, ${name}`, () => {
        const layer = page();
        const text = extractTextFromBounds(layer, bounds, SCALE, NO_OFFSET, {
          snap,
          geometry,
        });
        expect(text).not.toBe("");

        const matches = find(text, layer, false);
        expect(matches.length).toBeGreaterThanOrEqual(1);
        const first = matches[0];
        // The search lands at the mark's place, not on a repeat elsewhere.
        expect(first?.bounds.some((b) => overlaps(b, bounds))).toBe(true);
        // And it is the same text.
        expect(first?.text.replace(/\s+/g, " ")).toBe(text);
      });
    }
  }

  it("the multi-line mark really spans two lines and several spans", () => {
    const layer = page();
    const text = extract(layer, marks[3]!.bounds, "word");
    expect(text).toMatch(/^Registered Address: 575 Lexington .*USA Authorized Executive: Jonathan/);

    const staircase = marks[4]!;
    expect(
      extractTextFromBounds(layer, staircase.bounds, SCALE, NO_OFFSET, {
        snap: "word",
        geometry: staircase.geometry,
      })
    ).toMatch(/^575 Lexington .*USA Authorized Executive: Jonathan R/);
  });
});

// =============================================================================
// The map itself
// =============================================================================

describe("buildTextMap", () => {
  const runOf = (text: string, left: number, extra: Partial<MapRun> = {}): MapRun => ({
    key: text,
    text,
    box: () => ({ left, top: 0, right: left + text.length * 10, bottom: 20 }),
    ...extra,
  });

  it("maps every unit back to its run and character, separators to -1", () => {
    const map = buildTextMap([runOf("ab", 0), runOf("cd", 30)]);
    expect(map.text).toBe("ab cd");
    expect(map.runOf).toEqual([0, 0, -1, 1, 1]);
    expect(map.charOf).toEqual([0, 1, -1, 0, 1]);
  });

  it("reads each run's box at most once", () => {
    let reads = 0;
    const counted = (text: string, left: number): MapRun => ({
      key: text,
      text,
      box: () => {
        reads++;
        return { left, top: 0, right: left + 10, bottom: 20 };
      },
    });
    buildTextMap(Array.from({ length: 1000 }, (_, i) => counted("x", i * 10)));
    expect(reads).toBeLessThanOrEqual(1000);
  });

  it("is linear: a page of 20000 spans builds in well under a second", () => {
    const runs = Array.from({ length: 20000 }, (_, i) =>
      runOf("ab", (i % 40) * 30, { line: Math.floor(i / 40) })
    );
    const started = Date.now();
    const map = buildTextMap(runs);
    expect(map.text.length).toBeGreaterThan(40000);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("never separates two runs of one group", () => {
    const group = {};
    const map = buildTextMap([
      runOf("ab", 0, { group }),
      runOf("cd", 500, { group }),
    ]);
    expect(map.text).toBe("abcd");
  });

  it("separates a rotated run from its neighbours", () => {
    const map = buildTextMap([runOf("ab", 0), runOf("cd", 20, { rotated: true })]);
    expect(map.text).toBe("ab cd");
  });

  it("adds nothing next to existing whitespace", () => {
    expect(buildTextMap([runOf("ab ", 0), runOf("cd", 50)]).text).toBe("ab cd");
    expect(buildTextMap([runOf("ab", 0), runOf(" cd", 50)]).text).toBe("ab cd");
  });

  it("skips empty runs", () => {
    expect(buildTextMap([runOf("ab", 0), runOf("", 20), runOf("cd", 20)]).text).toBe("abcd");
  });
});

describe("buildCharTextMap", () => {
  const charsOf = (text: string, x: number, y: number, node: unknown) =>
    [...text].map((char, i) => ({
      char,
      rect: { x: x + i * 10, y, width: 10, height: 20 },
      node,
    }));

  it("reads lines top to bottom and spans left to right, whatever the order given", () => {
    const { map } = buildCharTextMap([
      ...charsOf("three", 0, 40, "c"),
      ...charsOf("two", 50, 20, "b2"),
      ...charsOf("one", 0, 20, "b1"),
      ...charsOf("zero", 0, 0, "a"),
    ]);
    expect(map.text).toBe("zero one two three");
  });

  it("gives touching spans of one line no separator and a gap one", () => {
    const touching = buildCharTextMap([
      ...charsOf("Smi", 0, 0, "a"),
      ...charsOf("th", 30, 0, "b"),
    ]);
    expect(touching.map.text).toBe("Smith");

    const apart = buildCharTextMap([
      ...charsOf("John", 0, 0, "a"),
      ...charsOf("Smith", 48, 0, "b"),
    ]);
    expect(apart.map.text).toBe("John Smith");
  });

  it("aligns units with the map text", () => {
    const { map, units } = buildCharTextMap([
      ...charsOf("ab", 0, 0, "a"),
      ...charsOf("cd", 40, 0, "b"),
    ]);
    expect(units.map((u) => u?.char ?? " ").join("")).toBe(map.text);
  });
});
