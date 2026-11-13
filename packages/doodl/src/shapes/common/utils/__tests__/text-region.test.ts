import { describe, expect, it } from "vitest";

import type { Bounds, Point } from "../../../../types/geometry";
import { __testOnly } from "../text-intersection";
import {
  createTextRegion,
  distanceSegmentToBox,
  distanceToPolyline,
  getTextAreaBounds,
  pointInEllipse,
  pointInPolygon,
  pointInRotatedRect,
  polygonsIntersect,
  rotatePoint,
  scaleTextAreaGeometry,
  type TextAreaGeometry,
} from "../text-region";

const { snapToWords } = __testOnly;

const near = (a: number, b: number, digits = 6): void =>
  expect(a).toBeCloseTo(b, digits);

// -----------------------------------------------------------------------------
// Pure geometry
// -----------------------------------------------------------------------------

describe("rotatePoint", () => {
  it("rotates clockwise on screen (y down) around the centre", () => {
    const p = rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 90);
    near(p.x, 0);
    near(p.y, 10);
    const q = rotatePoint({ x: 5, y: 5 }, { x: 5, y: 5 }, 37);
    near(q.x, 5);
    near(q.y, 5);
  });

  it("zero degrees is the identity and does not mutate the input", () => {
    const input = { x: 3, y: 4 };
    const out = rotatePoint(input, { x: 0, y: 0 }, 0);
    expect(out).toEqual({ x: 3, y: 4 });
    expect(out).not.toBe(input);
  });
});

describe("pointInRotatedRect", () => {
  const rect: Bounds = { x: 0, y: 0, width: 100, height: 20 }; // centre (50, 10)

  it("matches the plain rect at 0 degrees, edges included", () => {
    expect(pointInRotatedRect({ x: 0, y: 0 }, rect)).toBe(true);
    expect(pointInRotatedRect({ x: 100, y: 20 }, rect, 0)).toBe(true);
    expect(pointInRotatedRect({ x: 101, y: 10 }, rect, 0)).toBe(false);
  });

  it("at 90 degrees the long side stands up around the centre", () => {
    expect(pointInRotatedRect({ x: 50, y: 55 }, rect, 90)).toBe(true);
    expect(pointInRotatedRect({ x: 50, y: -35 }, rect, 90)).toBe(true);
    expect(pointInRotatedRect({ x: 90, y: 10 }, rect, 90)).toBe(false);
    expect(pointInRotatedRect({ x: 5, y: 10 }, rect, 90)).toBe(false);
  });

  it("at 45 degrees a corner of the bounds is outside", () => {
    expect(pointInRotatedRect({ x: 50, y: 10 }, rect, 45)).toBe(true);
    // top-left corner of the unrotated rect swings away from (0, 0)
    expect(pointInRotatedRect({ x: 0, y: 0 }, rect, 45)).toBe(false);
    // a point along the diagonal axis, 30 from the centre, is on the rotated long axis
    expect(pointInRotatedRect({ x: 50 + 30 * Math.SQRT1_2, y: 10 + 30 * Math.SQRT1_2 }, rect, 45)).toBe(true);
  });
});

describe("pointInEllipse", () => {
  const e = { cx: 100, cy: 50, rx: 80, ry: 20 };

  it("is inside at the centre and on the axes, outside the bounding box corner", () => {
    expect(pointInEllipse({ x: 100, y: 50 }, e)).toBe(true);
    expect(pointInEllipse({ x: 180, y: 50 }, e)).toBe(true);
    expect(pointInEllipse({ x: 100, y: 70 }, e)).toBe(true);
    expect(pointInEllipse({ x: 25, y: 33 }, e)).toBe(false);
    expect(pointInEllipse({ x: 20, y: 30 }, e)).toBe(false); // the corner of the bounds
  });

  it("follows the rotation", () => {
    const turned = { ...e, rotation: 90 };
    expect(pointInEllipse({ x: 100, y: 125 }, turned)).toBe(true); // on the long axis, now vertical
    expect(pointInEllipse({ x: 170, y: 50 }, turned)).toBe(false);
    expect(pointInEllipse({ x: 100, y: 125 }, e)).toBe(false);
  });

  it("a degenerate ellipse holds nothing", () => {
    expect(pointInEllipse({ x: 0, y: 0 }, { cx: 0, cy: 0, rx: 0, ry: 5 })).toBe(false);
  });
});

describe("pointInPolygon", () => {
  const triangle: Point[] = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 0, y: 100 },
  ];
  const concave: Point[] = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 50, y: 40 }, // the notch
    { x: 0, y: 100 },
  ];

  it("splits a triangle along its hypotenuse", () => {
    expect(pointInPolygon({ x: 20, y: 20 }, triangle)).toBe(true);
    expect(pointInPolygon({ x: 80, y: 80 }, triangle)).toBe(false);
  });

  it("handles a concave notch", () => {
    expect(pointInPolygon({ x: 50, y: 20 }, concave)).toBe(true);
    expect(pointInPolygon({ x: 50, y: 80 }, concave)).toBe(false); // inside the notch
    expect(pointInPolygon({ x: 3, y: 90 }, concave)).toBe(true);
  });

  it("fewer than three vertices enclose nothing", () => {
    expect(pointInPolygon({ x: 0, y: 0 }, [{ x: 0, y: 0 }, { x: 10, y: 10 }])).toBe(false);
  });
});

describe("distanceToPolyline", () => {
  const path: Point[] = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];

  it("measures to the nearest segment, clamped at the ends", () => {
    near(distanceToPolyline({ x: 50, y: 7 }, path), 7);
    near(distanceToPolyline({ x: 107, y: 50 }, path), 7);
    near(distanceToPolyline({ x: -3, y: -4 }, path), 5);
  });

  it("closes the path only when asked", () => {
    near(distanceToPolyline({ x: 40, y: 40 }, path, false), 40);
    near(distanceToPolyline({ x: 40, y: 40 }, path, true), 0); // on the closing diagonal
  });

  it("one point is a point, no points are infinitely far", () => {
    near(distanceToPolyline({ x: 3, y: 4 }, [{ x: 0, y: 0 }]), 5);
    expect(distanceToPolyline({ x: 0, y: 0 }, [])).toBe(Infinity);
  });
});

describe("box intersection helpers", () => {
  it("polygonsIntersect: overlap, containment either way, and disjoint", () => {
    const square = (x: number, y: number, s: number): Point[] => [
      { x, y },
      { x: x + s, y },
      { x: x + s, y: y + s },
      { x, y: y + s },
    ];
    expect(polygonsIntersect(square(0, 0, 10), square(5, 5, 10))).toBe(true);
    expect(polygonsIntersect(square(0, 0, 100), square(40, 40, 5))).toBe(true);
    expect(polygonsIntersect(square(40, 40, 5), square(0, 0, 100))).toBe(true);
    expect(polygonsIntersect(square(0, 0, 10), square(20, 0, 10))).toBe(false);
    // a cross of two thin rectangles: no vertex of either is inside the other
    const bar: Point[] = [{ x: 0, y: 45 }, { x: 100, y: 45 }, { x: 100, y: 55 }, { x: 0, y: 55 }];
    const post: Point[] = [{ x: 45, y: 0 }, { x: 55, y: 0 }, { x: 55, y: 100 }, { x: 45, y: 100 }];
    expect(polygonsIntersect(bar, post)).toBe(true);
  });

  it("distanceSegmentToBox is 0 on a crossing and the gap otherwise", () => {
    const box: Bounds = { x: 10, y: 10, width: 10, height: 10 };
    expect(distanceSegmentToBox({ x: 0, y: 15 }, { x: 30, y: 15 }, box)).toBe(0);
    expect(distanceSegmentToBox({ x: 12, y: 12 }, { x: 14, y: 14 }, box)).toBe(0);
    near(distanceSegmentToBox({ x: 0, y: 5 }, { x: 30, y: 5 }, box), 5);
    near(distanceSegmentToBox({ x: 25, y: 0 }, { x: 25, y: 30 }, box), 5);
    // diagonal segment passing the corner (20, 10)
    near(distanceSegmentToBox({ x: 20, y: 0 }, { x: 40, y: 20 }, box), 10 / Math.SQRT2);
  });
});

describe("getTextAreaBounds and scaleTextAreaGeometry", () => {
  it("encloses a rotated rect and a rotated ellipse", () => {
    const rect: TextAreaGeometry = { kind: "rect", x: 0, y: 0, width: 100, height: 20, rotation: 90 };
    const rb = getTextAreaBounds(rect);
    near(rb.x, 40);
    near(rb.y, -40);
    near(rb.width, 20);
    near(rb.height, 100);

    const ellipse: TextAreaGeometry = { kind: "ellipse", cx: 50, cy: 50, rx: 40, ry: 10, rotation: 90 };
    const eb = getTextAreaBounds(ellipse);
    near(eb.x, 40);
    near(eb.y, 10);
    near(eb.width, 20);
    near(eb.height, 80);
  });

  it("inflates a freehand path by half its ink, a hairline at least", () => {
    const stroke: TextAreaGeometry = {
      kind: "freehand",
      points: [{ x: 0, y: 10 }, { x: 100, y: 10 }],
      closed: false,
      strokeWidth: 8,
    };
    expect(getTextAreaBounds(stroke)).toEqual({ x: -4, y: 6, width: 108, height: 8 });
    const hairline = { ...stroke, strokeWidth: 0 } as TextAreaGeometry;
    expect(getTextAreaBounds(hairline)).toEqual({ x: -1, y: 9, width: 102, height: 2 });
  });

  it("maps canvas to another space with a uniform scale and an origin", () => {
    const scaled = scaleTextAreaGeometry(
      { kind: "ellipse", cx: 10, cy: 20, rx: 5, ry: 3, rotation: 30 },
      2,
      100,
      50
    );
    expect(scaled).toEqual({ kind: "ellipse", cx: 120, cy: 90, rx: 10, ry: 6, rotation: 30 });
    const freehand = scaleTextAreaGeometry(
      { kind: "freehand", points: [{ x: 1, y: 2 }], closed: true, strokeWidth: 3 },
      2,
      10,
      10
    );
    expect(freehand).toEqual({ kind: "freehand", points: [{ x: 12, y: 14 }], closed: true, strokeWidth: 6 });
  });
});


// -----------------------------------------------------------------------------
// Words under a shape
// -----------------------------------------------------------------------------

interface Char {
  char: string;
  rect: Bounds;
  node: unknown;
}

const CHAR_W = 10;
const LINE_H = 20;
const PITCH = 30; // line spacing

/**
 * A paragraph of text lines laid out left to right, one text node per line:
 * characters CHAR_W wide and LINE_H tall, line i at y = i * PITCH.
 */
function paragraph(lines: string[], x = 0, y = 0): Char[] {
  const out: Char[] = [];
  lines.forEach((row, line) => {
    [...row].forEach((ch, col) => {
      out.push({
        char: ch,
        rect: { x: x + col * CHAR_W, y: y + line * PITCH, width: CHAR_W, height: LINE_H },
        node: `line-${line}`,
      });
    });
  });
  return out;
}

/**
 * Seven lines of eight 5-letter words (word k of a line spans x 60k..60k+50),
 * 470 wide; line i spans y 30i..30i+20, so the paragraph is y 0..200.
 */
const PARA = [
  "aaaaa bbbbb ccccc ddddd eeeee fffff ggggg hhhhh",
  "iiiii jjjjj kkkkk lllll mmmmm nnnnn ooooo ppppp",
  "qqqqq rrrrr sssss ttttt uuuuu vvvvv wwwww xxxxx",
  "yyyyy zzzzz 11111 22222 33333 44444 55555 66666",
  "77777 88888 99999 AAAAA BBBBB CCCCC DDDDD EEEEE",
  "FFFFF GGGGG HHHHH IIIII JJJJJ KKKKK LLLLL MMMMM",
  "NNNNN OOOOO PPPPP QQQQQ RRRRR SSSSS TTTTT UUUUU",
];
const PARA_WORDS = PARA.map((row) => row.split(" "));

/** The old rule: the words half inside a bounding box. */
const byBounds = (area: Bounds): string => snapToWords(paragraph(PARA), area);

/** The new rule: the words half inside the shape's own outline. */
const byShape = (geometry: TextAreaGeometry): string => {
  const region = createTextRegion(geometry);
  return snapToWords(paragraph(PARA), region.bounds, region);
};

const words = (s: string): string[] => (s === "" ? [] : s.split(" "));
const midY = (line: number): number => line * PITCH + LINE_H / 2;
const freehand = (
  points: Point[],
  strokeWidth = 2,
  closed = false
): TextAreaGeometry => ({ kind: "freehand", points, closed, strokeWidth });

describe("an ellipse over a paragraph", () => {
  // Bounds x 0..470, y 0..200: the whole paragraph.
  const ellipse: TextAreaGeometry = { kind: "ellipse", cx: 235, cy: 100, rx: 235, ry: 100 };

  it("takes the words under the ellipse and leaves the corner words out", () => {
    // The old rule, by bounding box, takes every word of the paragraph.
    expect(words(byBounds(getTextAreaBounds(ellipse)))).toHaveLength(56);

    const taken = words(byShape(ellipse));
    expect(taken.length).toBeLessThan(56);
    for (const corner of ["aaaaa", "hhhhh", "NNNNN", "UUUUU"]) {
      expect(taken).not.toContain(corner);
    }
    for (const middle of ["ddddd", "eeeee", "uuuuu", "33333", "44444", "AAAAA", "BBBBB"]) {
      expect(taken).toContain(middle);
    }
  });

  it("a word is taken exactly when at least half of its characters' centres are inside", () => {
    const region = createTextRegion(ellipse);
    const chars = paragraph(PARA);
    const taken = new Set(words(snapToWords(chars, region.bounds, region)));
    PARA_WORDS.forEach((row, line) => {
      row.forEach((word, k) => {
        const wordChars = chars.filter(
          (c) => c.node === `line-${line}` && c.rect.x >= k * 60 && c.rect.x < k * 60 + 50
        );
        const inside = wordChars.filter((c) => region.containsChar(c.rect)).length;
        expect(taken.has(word)).toBe(inside * 2 >= wordChars.length);
      });
    });
  });

  it("follows the rotation: turned 90 degrees it covers a column, not a row", () => {
    // A thin ellipse 200 long: upright it lies along the middle lines, turned it stands.
    const upright: TextAreaGeometry = { kind: "ellipse", cx: 235, cy: 100, rx: 100, ry: 41 };
    const turned: TextAreaGeometry = { ...upright, kind: "ellipse", rx: 100, ry: 41, rotation: 90 };

    const row = words(byShape(upright));
    const column = words(byShape(turned));
    // Upright: line 3 across, the words around x 135..335.
    expect(row).toEqual(expect.arrayContaining(["11111", "22222", "33333", "44444"]));
    expect(row).not.toContain("lllll");
    // Turned: the words around x 235 on the lines it reaches, not line 3's far words.
    expect(column).toEqual(
      expect.arrayContaining(["lllll", "mmmmm", "ttttt", "uuuuu", "22222", "33333", "AAAAA", "BBBBB", "IIIII", "JJJJJ"])
    );
    expect(column).not.toContain("11111");
    expect(column).not.toContain("ddddd"); // the tip of the ellipse is too narrow for line 0
  });
});

describe("a diagonal polygon over a paragraph", () => {
  // The lower-left half: (0,0) -> (470,200) -> (0,200).
  const lower: TextAreaGeometry = {
    kind: "polygon",
    points: [
      { x: 0, y: 0 },
      { x: 470, y: 200 },
      { x: 0, y: 200 },
    ],
  };
  const upper: TextAreaGeometry = {
    kind: "polygon",
    points: [
      { x: 0, y: 0 },
      { x: 470, y: 0 },
      { x: 470, y: 200 },
    ],
  };

  it("takes the words under the triangle, not everything in its bounding box", () => {
    expect(words(byBounds(getTextAreaBounds(lower)))).toHaveLength(56);

    const taken = words(byShape(lower));
    expect(taken).toContain("NNNNN"); // bottom-left corner
    expect(taken).toContain("77777");
    expect(taken).toContain("iiiii");
    expect(taken).toContain("TTTTT"); // bottom row, up to the hypotenuse's end
    expect(taken).not.toContain("hhhhh"); // top-right corner
    expect(taken).not.toContain("ppppp");
    expect(taken).not.toContain("xxxxx");
    expect(taken).not.toContain("bbbbb"); // line 0, past the diagonal after x 23
  });

  it("reads top to bottom, left to right", () => {
    const taken = byShape(lower);
    expect(taken.indexOf("iiiii")).toBeGreaterThanOrEqual(0);
    expect(taken.indexOf("iiiii")).toBeLessThan(taken.indexOf("77777"));
    expect(taken.indexOf("77777")).toBeLessThan(taken.indexOf("NNNNN"));
  });

  it("the other triangle takes the top-right words", () => {
    const taken = words(byShape(upper));
    expect(taken).toContain("hhhhh");
    expect(taken).toContain("ggggg");
    expect(taken).not.toContain("NNNNN");
    expect(taken).not.toContain("qqqqq");
  });

  it("the two triangles together cover each word at most once and split the paragraph", () => {
    const a = words(byShape(lower));
    const b = words(byShape(upper));
    expect(a.filter((w) => b.includes(w))).toEqual([]);
    expect(a.length + b.length).toBeGreaterThan(40);
  });
});

describe("a freehand stroke across a line", () => {
  it("a thin stroke along the middle of a line takes that line's words and no other", () => {
    const stroke = freehand([{ x: 5, y: midY(2) }, { x: 465, y: midY(2) }]);
    // A perfectly horizontal stroke has bounds of zero height; its ink gives it some.
    expect(getTextAreaBounds(stroke).height).toBe(2);
    expect(byShape(stroke)).toBe(PARA[2]);
  });

  it("takes the words it crosses; a word with under half of its characters on the ink is left out", () => {
    // "qqqqq" is x 0..50, "rrrrr" 60..110, "sssss" 120..170, "ttttt" 180..230.
    // From x 25 the ink touches 3 of the 5 characters of "qqqqq"; it ends in the gap at 175.
    expect(byShape(freehand([{ x: 25, y: midY(2) }, { x: 175, y: midY(2) }]))).toBe(
      "qqqqq rrrrr sssss"
    );
    // From x 33 (the ink is 1 either side) it touches 2 of 5.
    expect(byShape(freehand([{ x: 33, y: midY(2) }, { x: 175, y: midY(2) }]))).toBe(
      "rrrrr sssss"
    );
  });

  it("a stroke that wobbles within the line still takes the line", () => {
    const wave: Point[] = [];
    for (let x = 5; x <= 465; x += 10) {
      wave.push({ x, y: midY(4) + (x % 20 === 5 ? 3 : -3) });
    }
    expect(byShape(freehand(wave))).toBe(PARA[4]);
  });

  it("a highlighter-wide stroke over the lower part of a line takes it; a thin underline does not", () => {
    // 12 wide at y 74: ink 68..80 on a line at 60..80.
    expect(
      byShape(freehand([{ x: 0, y: 2 * PITCH + 14 }, { x: 470, y: 2 * PITCH + 14 }], 12))
    ).toBe(PARA[2]);

    // A hairline 1px under the glyph boxes is not on the characters and only a graze.
    const underline = freehand([
      { x: 0, y: 2 * PITCH + LINE_H + 1 },
      { x: 470, y: 2 * PITCH + LINE_H + 1 },
    ]);
    expect(byShape(underline)).toBe("");
  });

  it("a stroke in the gap between two lines takes neither", () => {
    expect(
      byShape(freehand([{ x: 0, y: 2 * PITCH + LINE_H + 5 }, { x: 470, y: 2 * PITCH + LINE_H + 5 }]))
    ).toBe("");
  });

  it("a vertical stroke across many lines takes one word of one line, never a neighbouring line's", () => {
    // x 25 crosses the third character of every line's first word: under half each.
    const taken = words(byShape(freehand([{ x: 25, y: 0 }, { x: 25, y: 200 }])));
    expect(taken).toEqual(["yyyyy"]); // the line the stroke's middle is on
  });

  it("a stroke that doubles back over two lines takes both lines", () => {
    const stroke = freehand([
      { x: 0, y: midY(0) },
      { x: 470, y: midY(0) },
      { x: 470, y: midY(1) },
      { x: 0, y: midY(1) },
    ]);
    expect(words(byShape(stroke))).toEqual([...PARA_WORDS[0]!, ...PARA_WORDS[1]!]);
  });

  it("a closed highlighter sliver (out along the line and back) takes the line", () => {
    const y = midY(3);
    const sliver = freehand(
      [
        { x: 5, y: y - 1 },
        { x: 235, y },
        { x: 465, y: y + 1 },
        { x: 235, y: y + 1 },
      ],
      2,
      true
    );
    expect(byShape(sliver)).toBe(PARA[3]);
  });

  it("a stroke with a screen-sized scale: the geometry scales with the page", () => {
    const stroke = freehand([{ x: 5, y: midY(2) }, { x: 465, y: midY(2) }]);
    const scaled = createTextRegion(scaleTextAreaGeometry(stroke, 2, 100, 50));
    const chars = paragraph(PARA).map((c) => ({
      ...c,
      rect: { x: c.rect.x * 2 + 100, y: c.rect.y * 2 + 50, width: c.rect.width * 2, height: c.rect.height * 2 },
    }));
    expect(snapToWords(chars, scaled.bounds, scaled)).toBe(PARA[2]);
  });
});

describe("a closed freehand lasso", () => {
  /** A rounded box drawn as a loop. */
  const loop = (left: number, top: number, right: number, bottom: number): Point[] => [
    { x: left + 6, y: top },
    { x: right - 6, y: top },
    { x: right, y: top + 6 },
    { x: right, y: bottom - 6 },
    { x: right - 6, y: bottom },
    { x: left + 6, y: bottom },
    { x: left, y: bottom - 6 },
    { x: left, y: top + 6 },
  ];

  it("takes the words it encloses", () => {
    // Line 0: "ddddd" 180..230, "eeeee" 240..290. Line 1: "lllll" 180..230, "mmmmm" 240..290.
    expect(byShape(freehand(loop(170, -4, 300, 54), 2, true))).toBe("ddddd eeeee lllll mmmmm");
  });

  it("leaves out the line below it and the words beside it", () => {
    expect(words(byShape(freehand(loop(170, -4, 300, 24), 2, true)))).toEqual(["ddddd", "eeeee"]);
  });

  it("a word the loop cuts is taken at half or more inside, left out under half", () => {
    // "eeeee" is x 240..290: centres 245..285. Right edge at 280: 4 of 5; at 258: 2 of 5.
    expect(byShape(freehand(loop(170, -4, 280, 24), 2, true))).toBe("ddddd eeeee");
    expect(byShape(freehand(loop(170, -4, 258, 24), 2, true))).toBe("ddddd");
  });

  it("the same loop left open is only ink: the words inside it are not taken", () => {
    const taken = words(byShape(freehand(loop(170, -4, 300, 54), 2, false)));
    expect(taken).not.toContain("ddddd");
    expect(taken).not.toContain("lllll");
    // What it does touch (the ink at the loop's sides) comes from one line.
    const lines = PARA_WORDS.filter((row) => taken.some((w) => row.includes(w)));
    expect(lines).toHaveLength(taken.length === 0 ? 0 : 1);
  });
});

describe("a rotated rect", () => {
  it("takes the words under its own outline: turned 90 degrees a row becomes a column", () => {
    // 200 x 62 around (235, 100). Upright: x 135..335, y 69..131 (lines 2, 3, 4).
    const upright: TextAreaGeometry = { kind: "rect", x: 135, y: 69, width: 200, height: 62 };
    const turned: TextAreaGeometry = { ...upright, kind: "rect", rotation: 90 };

    // Turned: x 204..266, y 0..200 (every line): the words around x 235.
    expect(words(byShape(upright))).toEqual([
      ...PARA_WORDS[2]!.slice(2, 6),
      ...PARA_WORDS[3]!.slice(2, 6),
      ...PARA_WORDS[4]!.slice(2, 6),
    ]);
    expect(words(byShape(turned))).toEqual(PARA_WORDS.flatMap((row) => row.slice(3, 5)));
  });

  it("at 45 degrees it leaves the corners of its bounding box out", () => {
    // A square 100 x 100 around (235, 100), turned 45 degrees: a diamond with radius 70.7.
    const diamond: TextAreaGeometry = { kind: "rect", x: 185, y: 50, width: 100, height: 100, rotation: 45 };
    const bounds = getTextAreaBounds(diamond);
    near(bounds.width, 141.42, 1);

    const byBox = words(byBounds(bounds));
    const taken = words(byShape(diamond));
    expect(taken.length).toBeGreaterThan(0);
    expect(taken.length).toBeLessThan(byBox.length);
    expect(taken).toContain("33333"); // the centre
    expect(taken).not.toContain("ccccc"); // far from the centre in x
  });

  it("an unrotated geometry behaves like the bounds rule on a whole-line box", () => {
    const geometry: TextAreaGeometry = { kind: "rect", x: 0, y: 60, width: 470, height: 20 };
    expect(byShape(geometry)).toBe(PARA[2]);
    expect(byBounds({ x: 0, y: 60, width: 470, height: 20 })).toBe(PARA[2]);
  });
});

describe("rule 3 with a shape: the words it touches", () => {
  it("a small polygon inside one word takes that word", () => {
    // Inside "mmmmm" (line 1, x 240..290, y 30..50): a 6px triangle.
    const tiny: TextAreaGeometry = {
      kind: "polygon",
      points: [
        { x: 258, y: 38 },
        { x: 264, y: 38 },
        { x: 261, y: 44 },
      ],
    };
    expect(byShape(tiny)).toBe("mmmmm");
  });

  it("a polygon that wraps a word without touching it takes nothing, though its bounding box covers the word", () => {
    // An arch over "mmmmm" (line 1, x 240..290, y 30..50): its roof at y 22..28 and legs at
    // x 236..238 and 292..296 leave 2px of air on every side of the word's boxes.
    const arch: TextAreaGeometry = {
      kind: "polygon",
      points: [
        { x: 236, y: 22 },
        { x: 296, y: 22 },
        { x: 296, y: 58 },
        { x: 292, y: 58 },
        { x: 292, y: 28 },
        { x: 238, y: 28 },
        { x: 238, y: 58 },
        { x: 236, y: 58 },
      ],
    };
    expect(byBounds(getTextAreaBounds(arch))).toBe("mmmmm");
    expect(byShape(arch)).toBe("");
  });

  it("an ellipse that nicks a line with its rim is a graze, not a mark on the line", () => {
    // Centre in the gap below line 1 (y 50..60); its top reaches 2px into line 1's boxes.
    const nick: TextAreaGeometry = { kind: "ellipse", cx: 265, cy: 70, rx: 40, ry: 22 };
    // y range 48..92: line 1 is 30..50, so 2px of it; line 2 (60..80) is crossed through its middle.
    expect(words(byShape(nick))).toEqual(["uuuuu"]);
  });
});
