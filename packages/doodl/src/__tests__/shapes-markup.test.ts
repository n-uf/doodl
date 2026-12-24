import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bounds, TextMarkupKind, TextMarkupShape } from "../contracts";
import { HIGHLIGHT_STYLE } from "../kernel/styles";
import { organicMarker, type OrganicMarkerSettings } from "../shapes/organic-marker";
import { createTextMarkup, textMarkupShape } from "../shapes/text-markup";
import { FakePath, type Painted, paintedBy, turnsAround } from "../shapes/__tests__/harness";

const RECTS: readonly Bounds[] = [{ x: 10, y: 10, width: 120, height: 12 }, { x: 10, y: 26, width: 60, height: 12 }];
const markup = (kind: TextMarkupKind, more: Partial<TextMarkupShape> = {}): TextMarkupShape => createTextMarkup({ kind, text: "marked", rects: RECTS, ...more });

describe("a text markup", () => {
  it("is a crisp highlight with round corners, in one fill", () => {
    const painted = paintedBy(markup("highlight"));
    expect(painted).toHaveLength(1);
    expect(painted[0]).toMatchObject({ op: "fill", state: { fillStyle: HIGHLIGHT_STYLE.fill, globalAlpha: 0.3, globalCompositeOperation: "multiply" } });
    expect(painted[0]!.parts).toHaveLength(2);
    expect(turnsAround(painted[0]!.parts, { x: 70, y: 16 })).not.toBe(0);
    expect(turnsAround(painted[0]!.parts, { x: 10.1, y: 10.1 })).toBe(0);
    // a stroke that came with the style is not the highlight's
    expect(paintedBy(markup("highlight", { style: { ...HIGHLIGHT_STYLE, stroke: "#000", strokeWidth: 2 } }))).toHaveLength(1);
  });

  it.each([
    ["underline", 21],
    ["strikeout", 16.6],
  ] as const)("is a line: %s", (kind, y) => {
    const painted = paintedBy(markup(kind, { style: { fill: "none", stroke: "#e00", strokeWidth: 2 } }));
    expect(painted).toHaveLength(1);
    expect(painted[0]).toMatchObject({ op: "stroke", state: { strokeStyle: "#e00", lineWidth: 2 } });
    expect(painted[0]!.parts).toEqual([[{ x: 10, y }, { x: 130, y }], [{ x: 10, y: y + 16 }, { x: 70, y: y + 16 }]]);
  });

  it("is a wave inside of its box: squiggly", () => {
    const [painted] = paintedBy(markup("squiggly", { style: { fill: "none", stroke: "#e00", strokeWidth: 1 } }));
    const [first] = painted!.parts;
    const ys = first!.map(({ y }) => y);
    expect(first!.at(0)!.x).toBe(10);
    expect(first!.at(-1)!.x).toBeCloseTo(130);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.9);
    expect(Math.max(...ys) + 0.5).toBeLessThanOrEqual(22);
    expect(Math.min(...ys)).toBeGreaterThan(18);
  });

  it("starts with a style that shows, by its kind", () => {
    expect(markup("highlight").style).toBe(HIGHLIGHT_STYLE);
    for (const kind of ["underline", "strikeout", "squiggly"] as const) expect(paintedBy(markup(kind))).toHaveLength(1);
  });

  it("is hit on its text, whatever is painted there", () => {
    for (const kind of ["highlight", "underline", "strikeout", "squiggly"] as const) {
      const shape = markup(kind);
      expect(textMarkupShape.hitTest(shape, { x: 100, y: 11 }, 0).hit).toBe(true);
      expect(textMarkupShape.hitTest(shape, { x: 100, y: 30 }, 0).hit).toBe(false);
      expect(textMarkupShape.hitTest(shape, { x: 73, y: 30 }, 3).hit).toBe(true);
    }
  });

  it("keeps where its text is when the page under it is scaled", () => {
    const anchor = { startOffset: 3, endOffset: 9 };
    const scaled = textMarkupShape.applyTransform(markup("underline", { anchor }), { kind: "scale", origin: { x: 0, y: 0 }, sx: 2, sy: 2 });
    expect(scaled).toMatchObject({ anchor, rects: [{ x: 20, y: 20, width: 240, height: 24 }, { x: 20, y: 52, width: 120, height: 24 }] });
  });

  it("gives a highlight, and only that, to the renderer that is set", () => {
    const markupRenderer = vi.fn();
    const shape = markup("highlight");
    expect(paintedBy(shape, { markupRenderer, styleMode: "muted", scale: 3 })).toEqual([]);
    expect(markupRenderer).toHaveBeenCalledWith(expect.anything(), shape, expect.objectContaining({ scale: 3, styleMode: "muted" }));
    expect(paintedBy(markup("underline"), { markupRenderer })).toHaveLength(1);
    expect(markupRenderer).toHaveBeenCalledTimes(1);
  });
});

describe("organicMarker", () => {
  let made = 0;
  beforeEach(() => {
    made = 0;
    vi.stubGlobal("Path2D", class extends FakePath {
      constructor() {
        super();
        made++;
      }
    });
  });
  afterEach(() => void vi.unstubAllGlobals());
  const paintWith = (settings?: OrganicMarkerSettings, shape = markup("highlight")): readonly Painted[] => paintedBy(shape, { markupRenderer: organicMarker(settings) });

  it("paints a soft edge, the stroke and its middle, in the shape's colour", () => {
    const painted = paintWith();
    expect(painted.map(({ op }) => op)).toEqual(["fill", "fill", "fill"]);
    expect(painted.map(({ state }) => Number((state.globalAlpha as number).toFixed(3)))).toEqual([0.09, 0.24, 0.15]);
    expect(new Set(painted.map(({ state }) => state.fillStyle))).toEqual(new Set([HIGHLIGHT_STYLE.fill]));
    for (const { parts } of painted) {
      expect(parts).toHaveLength(2);
      expect(turnsAround(parts, { x: 70, y: 16 })).not.toBe(0);
    }
  });

  it("is uneven, and the same each time", () => {
    const tops = paintWith()[1]!.parts[0]!.slice(1, 8).map(({ y }) => y);
    expect(new Set(tops).size).toBe(7);
    expect(paintWith()).toEqual(paintWith());
  });

  it("keeps its paths with the boxes, apart for each marker", () => {
    const markupRenderer = organicMarker();
    const shape = markup("highlight");
    paintedBy(shape, { markupRenderer });
    expect(made).toBe(3);
    paintedBy(shape, { markupRenderer });
    paintedBy({ ...shape, style: { fill: "#0f0" } }, { markupRenderer });
    expect(made).toBe(3);
    paintedBy({ ...shape, rects: [...RECTS] }, { markupRenderer });
    expect(made).toBe(6);
    const other = paintedBy(shape, { markupRenderer: organicMarker({ waveAmplitude: 0, endTaper: 0 }) });
    expect(made).toBe(9);
    expect(new Set(other[1]!.parts[0]!.slice(0, 9).map(({ y }) => y))).toEqual(new Set([10]));
  });

  it("takes settings, and a number of segments it can draw", () => {
    const segments = (edgeSegments: number | undefined): number => paintWith({ edgeSegments, waveAmplitude: undefined })[1]!.parts[0]!.length;
    expect(segments(undefined)).toBe(segments(8));
    expect(segments(0)).toBe(segments(2));
    expect(segments(500)).toBe(segments(20));
  });

  it("goes by the mode, and paints no colour that is none", () => {
    const muted = paintedBy(markup("highlight"), { markupRenderer: organicMarker(), styleMode: "muted" });
    expect(muted[1]!.state.globalAlpha).toBeCloseTo(0.12);
    expect(paintWith({}, markup("highlight", { style: { fill: "none" } }))).toEqual([]);
    expect(paintWith({}, markup("highlight", { rects: [] }))).toHaveLength(3);
  });

  it("is one layer of glass, as light as a crisp one's, with its outline", () => {
    const glass = { markupRenderer: organicMarker(), styleMode: "glass" } as const;
    const [crisp] = paintedBy(markup("highlight"), { styleMode: "glass" });
    const painted = paintedBy(markup("highlight"), glass);
    expect(painted).toHaveLength(1);
    expect(painted[0]!.state).toMatchObject({ fillStyle: crisp!.state.fillStyle, globalAlpha: 1, globalCompositeOperation: "multiply" });
    expect(painted[0]!.parts).toEqual(paintWith()[1]!.parts);
    expect(paintedBy(markup("highlight", { style: { ...HIGHLIGHT_STYLE, outline: { stroke: "#00f" } } }), glass).map(({ op }) => op)).toEqual(["fill", "stroke"]);
  });

  it("paints the same where there is no `Path2D`", () => {
    const shape = markup("highlight", { style: { ...HIGHLIGHT_STYLE, outline: { stroke: "#00f" } } });
    const painted = paintWith({}, shape);
    vi.stubGlobal("Path2D", undefined);
    expect(paintWith({}, shape)).toEqual(painted);
  });

  it("paints an outline once, on top", () => {
    const outlined = paintWith({}, markup("highlight", { style: { ...HIGHLIGHT_STYLE, outline: { stroke: "#00f" } } }));
    expect(outlined.map(({ op }) => op)).toEqual(["fill", "fill", "fill", "stroke"]);
  });
});
