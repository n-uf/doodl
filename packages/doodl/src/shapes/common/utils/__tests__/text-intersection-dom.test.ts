// @vitest-environment jsdom
//
// extractTextFromBounds on a fake text layer: jsdom has no layout, so every
// character box comes from a real PDF.js capture (see
// scripts/capture-text-fixtures.mjs) through a stubbed Range.getBoundingClientRect.

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { Bounds } from "../../../../types/geometry";
import { DEFAULT_SHAPE_STYLE } from "../../../../types/style";
import { registerBuiltinShapes } from "../../../register-builtins";
import { extractShapeText } from "../../dispatch";
import type { DrawShape } from "../../registry";
import { extractTextFromBounds } from "../text-intersection";
import registeredAddress from "./fixtures/registered-address.json";
import softwareDevelopment from "./fixtures/software-development.json";

interface Fixture {
  chars: { c: string; r: number[]; n: number }[];
}

/** Layer origin on the "screen", and the canvas scale used by the tests. */
const LAYER = { left: 100, top: 50 };
const SCALE = 2;

type Box = { left: number; top: number; right: number; bottom: number };
const boxes = new WeakMap<Text, Box[]>();

const rangeProto = Range.prototype as { getBoundingClientRect?: unknown };
let savedGetBoundingClientRect: unknown;

afterAll(() => {
  rangeProto.getBoundingClientRect = savedGetBoundingClientRect;
});

beforeAll(() => {
  savedGetBoundingClientRect = rangeProto.getBoundingClientRect;
  // Union of the stubbed boxes of the characters the range covers.
  (Range.prototype as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect =
    function (this: Range): DOMRect {
      const node = this.startContainer as Text;
      const list = boxes.get(node) ?? [];
      const slice = list.slice(this.startOffset, this.endOffset);
      if (slice.length === 0) return new DOMRect(0, 0, 0, 0);
      const left = Math.min(...slice.map((b) => b.left));
      const top = Math.min(...slice.map((b) => b.top));
      const right = Math.max(...slice.map((b) => b.right));
      const bottom = Math.max(...slice.map((b) => b.bottom));
      return new DOMRect(left, top, right - left, bottom - top);
    };
});

afterEach(() => {
  document.body.innerHTML = "";
});

/** A text layer with one span per fixture text node, boxes placed at LAYER + box * 1 (layer pixels). */
function buildLayer(fixture: Fixture): HTMLElement {
  const layer = document.createElement("div");
  layer.getBoundingClientRect = () =>
    new DOMRect(LAYER.left, LAYER.top, 800, 1000);
  document.body.appendChild(layer);

  const byNode = new Map<number, { c: string; r: number[] }[]>();
  for (const ch of fixture.chars) {
    const list = byNode.get(ch.n) ?? [];
    list.push(ch);
    byNode.set(ch.n, list);
  }
  for (const [, list] of [...byNode.entries()].sort((a, b) => a[0] - b[0])) {
    const span = document.createElement("span");
    const text = document.createTextNode(list.map((ch) => ch.c).join(""));
    span.appendChild(text);
    layer.appendChild(span);
    boxes.set(
      text,
      list.map(({ r }) => {
        const [l = 0, t = 0, rt = 0, b = 0] = r;
        return {
          left: LAYER.left + l,
          top: LAYER.top + t,
          right: LAYER.left + rt,
          bottom: LAYER.top + b,
        };
      })
    );
  }
  return layer;
}

/** Canvas-space bounds (what a shape stores) for a mark between two layer-pixel x values on the line. */
function canvasBounds(
  fixture: Fixture,
  fromText: string,
  toText: string,
  offset: { x: number; y: number } = { x: 0, y: 0 }
): Bounds {
  const full = fixture.chars.map((c) => c.c).join("");
  const start = full.indexOf(fromText);
  const end = full.indexOf(toText, start) + toText.length - 1;
  const a = fixture.chars[start]!.r;
  const b = fixture.chars[end]!.r;
  const left = (a[0]! + a[2]!) / 2;
  const right = (b[0]! + b[2]!) / 2;
  const top = a[1]!;
  const bottom = a[3]!;
  // The shape lives in canvas space: screen = canvas * SCALE + layer origin - offset.
  return {
    x: (left + offset.x) / SCALE,
    y: (top + offset.y) / SCALE,
    width: (right - left) / SCALE,
    height: (bottom - top) / SCALE,
  };
}

describe("extractTextFromBounds", () => {
  it("default is character-precise: a mark starting mid-word cuts the word", () => {
    const layer = buildLayer(registeredAddress);
    const bounds = canvasBounds(registeredAddress, "ered Address: 575 Lex", "ered Address: 575 Lex");

    expect(extractTextFromBounds(layer, bounds, SCALE)).toBe("ered Address: 575 Lex");
    expect(extractTextFromBounds(layer, bounds, SCALE, { x: 0, y: 0 })).toBe("ered Address: 575 Lex");
    expect(extractTextFromBounds(layer, bounds, SCALE, { x: 0, y: 0 }, {})).toBe(
      "ered Address: 575 Lex"
    );
    expect(extractTextFromBounds(layer, bounds, SCALE, { x: 0, y: 0 }, { snap: "char" })).toBe(
      "ered Address: 575 Lex"
    );
  });

  it('snap "word" keeps whole words only: the "ered" tail of "Registered" and the "Lex" head of "Lexington" are under half', () => {
    const layer = buildLayer(registeredAddress);
    const bounds = canvasBounds(registeredAddress, "ered Address: 575 Lex", "ered Address: 575 Lex");
    expect(
      extractTextFromBounds(layer, bounds, SCALE, { x: 0, y: 0 }, { snap: "word" })
    ).toBe("Address: 575");

    const wider = canvasBounds(registeredAddress, "ered Address: 575 Lexing", "ered Address: 575 Lexing");
    expect(
      extractTextFromBounds(layer, wider, SCALE, { x: 0, y: 0 }, { snap: "word" })
    ).toBe("Address: 575 Lexington");
  });

  it('snap "word" takes "SOFTWARE" whole from a mark starting at "FTWARE"', () => {
    const layer = buildLayer(softwareDevelopment);
    const bounds = canvasBounds(softwareDevelopment, "FTWARE DEVELOPMENT", "FTWARE DEVELOPMENT");

    expect(extractTextFromBounds(layer, bounds, SCALE)).toBe("FTWARE DEVELOPMENT");
    expect(extractTextFromBounds(layer, bounds, SCALE, { x: 0, y: 0 }, { snap: "word" })).toBe(
      "SOFTWARE DEVELOPMENT"
    );
  });

  it("honours a non-zero offset in both modes", () => {
    const offset = { x: 30, y: 12 };
    const layer = buildLayer(registeredAddress);
    const bounds = canvasBounds(
      registeredAddress,
      "ered Address: 575 Lexing",
      "ered Address: 575 Lexing",
      offset
    );

    expect(extractTextFromBounds(layer, bounds, SCALE, offset)).toBe("ered Address: 575 Lexing");
    expect(extractTextFromBounds(layer, bounds, SCALE, offset, { snap: "word" })).toBe(
      "Address: 575 Lexington"
    );
    // The same shape read without the offset lands somewhere else: nothing or other text.
    expect(extractTextFromBounds(layer, bounds, SCALE, { x: 0, y: 0 }, { snap: "word" })).not.toBe(
      "Address: 575 Lexington"
    );
  });

  it('snap "word" returns "" over empty space, like the default', () => {
    const layer = buildLayer(softwareDevelopment);
    const away: Bounds = { x: 600, y: 600, width: 20, height: 20 };

    expect(extractTextFromBounds(layer, away, SCALE)).toBe("");
    expect(extractTextFromBounds(layer, away, SCALE, { x: 0, y: 0 }, { snap: "word" })).toBe("");
  });

  it('snap "word" uses the whitespace-only span between two spans that overlap', () => {
    // The sample PDF in a browser: the bold "Client:" span is wider than its box and runs
    // 8px under the " " and "Atlas" spans after it (character boxes 10 wide, 20 tall).
    const chars = (text: string, n: number, left: number): Fixture["chars"] =>
      [...text].map((c, i) => ({ c, r: [left + i * 10, 0, left + i * 10 + 10, 20], n }));
    const synthetic: Fixture = {
      chars: [
        ...chars("Client:", 0, 0), // 0..70
        ...chars(" ", 1, 62), // 62..72
        ...chars("Atlas Corp", 2, 62), // 62..162
      ],
    };
    const layer = buildLayer(synthetic);
    // The mark starts in the middle of "A" (x 67) and runs to the end.
    const bounds: Bounds = { x: 67 / SCALE, y: 0, width: 100 / SCALE, height: 20 / SCALE };

    expect(
      extractTextFromBounds(layer, bounds, SCALE, { x: 0, y: 0 }, { snap: "word" })
    ).toBe("Atlas Corp");
  });
});

describe("extractShapeText: area shapes snap to whole words", () => {
  // A mark from the middle of "SOFTWARE" ("FTWARE") to the end of "DEVELOPMENT".
  const offset = { x: 0, y: 0 };
  const b = canvasBounds(softwareDevelopment, "FTWARE DEVELOPMENT", "FTWARE DEVELOPMENT");
  const corners = [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height },
  ];
  const base = { id: "s", style: { ...DEFAULT_SHAPE_STYLE } };
  const shapes: Record<string, DrawShape> = {
    rect: { ...base, type: "rect", x: b.x, y: b.y, width: b.width, height: b.height } as DrawShape,
    ellipse: {
      ...base,
      type: "ellipse",
      cx: b.x + b.width / 2,
      cy: b.y + b.height / 2,
      rx: b.width / 2,
      ry: b.height / 2,
    } as DrawShape,
    polygon: { ...base, type: "polygon", points: corners } as DrawShape,
    freehand: { ...base, type: "freehand", points: corners, closed: false } as DrawShape,
  };

  beforeAll(() => {
    registerBuiltinShapes();
  });

  for (const [type, shape] of Object.entries(shapes)) {
    it(`${type} extracts "SOFTWARE DEVELOPMENT", not "FTWARE DEVELOPMENT"`, () => {
      const layer = buildLayer(softwareDevelopment);
      const result = extractShapeText(shape, { textLayer: layer, scale: SCALE, offset });
      expect(result.content).toBe("SOFTWARE DEVELOPMENT");
    });
  }
});

describe("extractShapeText: area shapes use their own outline", () => {
  // "Registered Address: 575 Lexington Avenue, 4th Floor, New York, NY 10022, USA":
  // layer px x 117..726 on one line, y 312.69..332.69 (middle 322.69); canvas = layer / SCALE.
  const base = { id: "s", style: { ...DEFAULT_SHAPE_STYLE } };
  const midY = 322.69 / SCALE;
  const text = registeredAddress.chars.map((c) => c.c).join("");
  const spanOf = (word: string): [number, number] => {
    const i = text.indexOf(word);
    return [registeredAddress.chars[i]!.r[0]!, registeredAddress.chars[i + word.length - 1]!.r[2]!];
  };

  beforeAll(() => {
    registerBuiltinShapes();
  });

  it("an ellipse takes the words under it, not those in its bounding box's corners", () => {
    const offset = { x: 30, y: 12 };
    const layer = buildLayer(registeredAddress);
    // Centred over the line's middle, the line sits in the ellipse's bottom tip: the box
    // (the whole line, 117..726) holds every word, the ellipse only those around the centre.
    const cx = (117 + 726) / 2 / SCALE;
    const ellipseX = cx + offset.x / SCALE;
    const ellipseY = midY - 25 + offset.y / SCALE;
    const ellipse = {
      ...base,
      type: "ellipse",
      cx: ellipseX,
      cy: ellipseY,
      rx: (726 - 117) / 2 / SCALE,
      ry: 27,
    } as DrawShape;
    const box = {
      ...base,
      type: "rect",
      x: ellipseX - (726 - 117) / 2 / SCALE,
      y: ellipseY - 27,
      width: (726 - 117) / SCALE,
      height: 54,
    } as unknown as DrawShape;

    const inBox = extractShapeText(box, { textLayer: layer, scale: SCALE, offset }).content;
    const inEllipse = extractShapeText(ellipse, { textLayer: layer, scale: SCALE, offset }).content;
    expect(inBox).toBe("Registered Address: 575 Lexington Avenue, 4th Floor, New York, NY 10022, USA");
    expect(inEllipse).toContain("Lexington");
    expect(inEllipse).not.toContain("Registered");
    expect(inEllipse).not.toContain("USA");
  });

  it("a perfectly horizontal freehand stroke takes the words it crosses", () => {
    const layer = buildLayer(registeredAddress);
    const [from] = spanOf("Address:");
    const [, to] = spanOf("575");
    const stroke = {
      ...base,
      type: "freehand",
      closed: false,
      points: [
        { x: from / SCALE, y: midY },
        { x: to / SCALE, y: midY },
      ],
    } as DrawShape;

    expect(
      extractShapeText(stroke, { textLayer: layer, scale: SCALE, offset: { x: 0, y: 0 } }).content
    ).toBe("Address: 575");
  });

  it("a rect with a rotation reads its own outline: turned 90 degrees it is a column", () => {
    const layer = buildLayer(registeredAddress);
    const [from, to] = spanOf("Lexington");
    const centerX = (from + to) / 2 / SCALE;
    const rect = (rotation?: number): DrawShape =>
      ({
        ...base,
        type: "rect",
        x: centerX - 50,
        y: midY - 5,
        width: 100,
        height: 10,
        ...(rotation === undefined ? {} : { rotation }),
      }) as unknown as DrawShape;
    const context = { textLayer: layer, scale: SCALE, offset: { x: 0, y: 0 } };

    // Upright: 100 canvas px wide, so it takes the words across "575 Lexington ...".
    expect(extractShapeText(rect(), context).content).toContain("575");
    expect(extractShapeText(rect(0), context).content).toContain("575");
    // Turned: a 10 px column through the middle of "Lexington", which it takes whole.
    expect(extractShapeText(rect(90), context).content).toBe("Lexington");
  });
});
