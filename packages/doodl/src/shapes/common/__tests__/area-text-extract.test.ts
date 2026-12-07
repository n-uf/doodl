// @vitest-environment jsdom
// One rule for the text under area marks (rect, ellipse, polygon, freehand):
// a layer with text, a blank zone, no layer. Dispatch picks each type's module;
// the layer read is stubbed, so the tests show what each module does with its result.

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Bounds } from "../../../types/geometry";
import { createEllipseShape } from "../../ellipse/types";
import { createFreehandShape } from "../../freehand/types";
import { createPolygonShape } from "../../polygon/types";
import { createRectShape } from "../../rect/types";
import { registerBuiltinShapes } from "../../register-builtins";
import { extractShapeText } from "../dispatch";
import type { DrawShape } from "../registry";
import { extractTextFromBounds } from "../utils/text-intersection";

vi.mock("../utils/text-intersection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/text-intersection")>()),
  extractTextFromBounds: vi.fn(),
}));

const read = vi.mocked(extractTextFromBounds);

registerBuiltinShapes();

const layer = document.createElement("div");

/** Each type with the bounding box its module should read. */
const CASES: { name: string; make: () => DrawShape; bounds: Bounds }[] = [
  {
    name: "rect",
    make: () => createRectShape(10, 20, 100, 40),
    bounds: { x: 10, y: 20, width: 100, height: 40 },
  },
  {
    name: "ellipse",
    make: () => createEllipseShape(60, 40, 50, 20),
    bounds: { x: 10, y: 20, width: 100, height: 40 },
  },
  {
    name: "polygon",
    make: () =>
      createPolygonShape([
        { x: 10, y: 20 },
        { x: 110, y: 20 },
        { x: 60, y: 60 },
      ]),
    bounds: { x: 10, y: 20, width: 100, height: 40 },
  },
  {
    name: "freehand",
    make: () =>
      createFreehandShape([
        { x: 10, y: 20 },
        { x: 110, y: 40 },
        { x: 60, y: 60 },
      ]),
    bounds: { x: 10, y: 20, width: 100, height: 40 },
  },
];

beforeEach(() => {
  read.mockReset();
});

describe.each(CASES)("area text: $name", ({ make, bounds }) => {
  it("a layer with text: the words under the mark, read by word from its bounds", () => {
    read.mockReturnValue("Registered Address");
    const out = extractShapeText(make(), { textLayer: layer, scale: 2 });

    expect(out).toEqual({
      content: "Registered Address",
      source: "dom-intersection",
      partial: true,
    });
    expect(read).toHaveBeenCalledWith(layer, bounds, 2, undefined, { snap: "word" });
  });

  it("a blank zone: an empty dom-intersection, so the stored text is replaced", () => {
    read.mockReturnValue("");
    const out = extractShapeText({ ...make(), text: "stale words" }, { textLayer: layer, scale: 1 });

    expect(out).toEqual({ content: "", source: "dom-intersection", partial: true });
  });

  it("no layer: the stored text is the fallback", () => {
    const out = extractShapeText({ ...make(), text: "kept words" }, { textLayer: null, scale: 1 });

    expect(out).toEqual({ content: "kept words", source: "shape-property" });
    expect(read).not.toHaveBeenCalled();
  });

  it("no layer and no stored text: none", () => {
    expect(extractShapeText(make(), { textLayer: null, scale: 1 })).toEqual({
      content: "",
      source: "none",
    });
    expect(read).not.toHaveBeenCalled();
  });
});

describe("area text: a mark with no area covers no words", () => {
  it.each([
    ["polygon with no points", createPolygonShape([])],
    ["freehand with no points", createFreehandShape([])],
    [
      "freehand on a horizontal line",
      createFreehandShape([
        { x: 0, y: 10 },
        { x: 50, y: 10 },
      ]),
    ],
  ])("%s: an empty dom-intersection, the layer is not read", (_name, shape) => {
    expect(extractShapeText(shape, { textLayer: layer, scale: 1 })).toEqual({
      content: "",
      source: "dom-intersection",
      partial: true,
    });
    expect(read).not.toHaveBeenCalled();
  });
});
