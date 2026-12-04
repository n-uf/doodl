/**
 * Shape schema guard.
 *
 * A saved file stores shapes as the factories build them, so renaming a stored
 * field, or adding a required one, breaks every file written before. These
 * tests fail on such a change until SHAPE_VERSION is bumped and a migration is
 * written in `migrateShapes`:
 *
 * 1. the field names each shape factory produces match the lists below;
 * 2. the current-version fixture, one shape of each built-in type, still passes
 *    `validateShapes`;
 * 3. every registered shape type is covered by both;
 * 4. the version 1 value sets are pinned: the shape types, and every stored
 *    enum (path mode, font style, alignments, stroke alignment, line cap and
 *    join, outline style, blend mode, behavior presets and style modes).
 *
 * The rule: **a new built-in shape type or a new value of a stored enum bumps
 * SHAPE_VERSION**, exactly like a renamed field. An older release drops a shape
 * it does not know and says nothing; only the bumped `shapeVersion` makes it
 * refuse the file ("made by a newer doodl"). So adding a value fails (4) until
 * the bump and the pin change in the same commit.
 *
 * (4) catches an added value two ways: the enum pins are checked against the
 * TypeScript unions at compile time (`pnpm typecheck` fails on a new or removed
 * member), and the validators are probed at run time with every pinned value,
 * so a value taken away fails the tests too. The shape types and behavior
 * presets are checked against the registry and the preset table at run time.
 *
 * When one fails: if the change is only an added optional field, update the
 * list here (and the fixture). Otherwise bump SHAPE_VERSION (src/types/state.ts),
 * add the migration, keep a fixture of the old file under
 * `__fixtures__/formats/doodl.state/`, then update the lists.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateShapes } from "../../drivers/state-format";
import type {
  BlendMode,
  ShapeBehaviorPreset,
  ShapeOutlineStyle,
  ShapeStyleMode,
  StrokeAlign,
} from "../../types";
import { SHAPE_BEHAVIORS } from "../../types/behavior";
import { SHAPE_VERSION } from "../../types/state";
import { isValidStyle } from "../common/utils/validation";
import type { FreehandPathMode } from "../freehand/types";
import type { TextAlign, TextBaseline, TextShape } from "../text/types";
import type { DrawShape } from "../common/registry";
import { getShapeTypes } from "../common/registry";
import { createEllipseShape } from "../ellipse/types";
import { createFreehandShape, createPolylineShape } from "../freehand/types";
import { createPolygonShape } from "../polygon/types";
import { registerBuiltinShapes } from "../register-builtins";
import { createRectShape } from "../rect/types";
import { createRegionShape } from "../region/types";
import { createTextShape } from "../text/types";
import { createTextHighlightShape } from "../text-highlight/factory";

registerBuiltinShapes();

const STYLE = { stroke: "#000", strokeWidth: 1 };
const POINTS = [
  { x: 0, y: 0 },
  { x: 10, y: 10 },
];
const RECTS = [{ x: 0, y: 0, width: 10, height: 10 }];

/**
 * Every factory called with every optional argument it takes, and the stored
 * field names its shape must have. Two entries for `freehand`: the smooth and
 * the linear form.
 */
const FACTORIES: Array<{
  name: string;
  type: string;
  make: () => DrawShape;
  fields: string[];
}> = [
  {
    name: "createRectShape",
    type: "rect",
    make: () => createRectShape(1, 2, 3, 4, STYLE),
    fields: ["height", "id", "style", "type", "width", "x", "y"],
  },
  {
    name: "createEllipseShape",
    type: "ellipse",
    make: () => createEllipseShape(1, 2, 3, 4, STYLE),
    fields: ["cx", "cy", "id", "rx", "ry", "style", "type"],
  },
  {
    name: "createPolygonShape",
    type: "polygon",
    make: () => createPolygonShape(POINTS, STYLE),
    fields: ["id", "points", "style", "type"],
  },
  {
    name: "createFreehandShape",
    type: "freehand",
    make: () => createFreehandShape(POINTS, false, STYLE),
    fields: ["closed", "id", "points", "style", "type"],
  },
  {
    name: "createPolylineShape",
    type: "freehand",
    make: () => createPolylineShape(POINTS, STYLE),
    fields: ["closed", "id", "pathMode", "points", "style", "type"],
  },
  {
    name: "createTextShape",
    type: "text",
    make: () =>
      createTextShape("hi", 1, 2, {
        fontSize: 12,
        fontFamily: "serif",
        fontWeight: "bold",
        fontStyle: "italic",
        textAlign: "center",
        textBaseline: "middle",
        maxWidth: 100,
        style: STYLE,
      }),
    fields: [
      "fontFamily",
      "fontSize",
      "fontStyle",
      "fontWeight",
      "id",
      "maxWidth",
      "style",
      "text",
      "textAlign",
      "textBaseline",
      "type",
      "x",
      "y",
    ],
  },
  {
    name: "createTextHighlightShape",
    type: "text-highlight",
    make: () =>
      createTextHighlightShape(RECTS, "hi", STYLE, {
        containerId: "c",
        startOffset: 0,
        endOffset: 2,
      }),
    fields: ["anchor", "id", "rects", "style", "text", "type"],
  },
  {
    name: "createRegionShape",
    type: "region",
    make: () => createRegionShape(RECTS, { kind: "email" }),
    fields: ["id", "metadata", "rects", "style", "type"],
  },
];

function fixtureShapes(): unknown[] {
  const url = new URL(
    "../../../__fixtures__/formats/doodl.state/v1.json",
    import.meta.url
  );
  return (JSON.parse(readFileSync(url, "utf8")) as { shapes: unknown[] })
    .shapes;
}

describe("shape schema guard", () => {
  it("is written for the current SHAPE_VERSION", () => {
    // Bumping SHAPE_VERSION means a migration exists: add a fixture of the old
    // file, then update this number.
    expect(SHAPE_VERSION).toBe(1);
  });

  for (const factory of FACTORIES) {
    it(`${factory.name} stores the listed fields`, () => {
      expect(Object.keys(factory.make()).sort()).toEqual(factory.fields);
    });

    it(`${factory.name} builds a shape validateShapes accepts`, () => {
      const result = validateShapes([factory.make()]);
      expect(result.dropped).toBe(0);
    });
  }

  it("the current-version fixture holds one of each built-in type and all of it validates", () => {
    const shapes = fixtureShapes();
    const types = new Set(shapes.map((s) => (s as DrawShape).type));
    expect([...types].sort()).toEqual([...getShapeTypes()].sort());
    expect(validateShapes(shapes)).toEqual({ shapes, dropped: 0 });
  });

  it("the factories cover every registered shape type", () => {
    const covered = new Set(FACTORIES.map((f) => f.type));
    expect([...covered].sort()).toEqual([...getShapeTypes()].sort());
  });
});

// =============================================================================
// Version 1 value sets
// =============================================================================

/**
 * The members of a union, as a list. `Record<U, true>` makes the compiler fail
 * the moment `U` gains a member this pin lacks, or loses one it still names.
 */
function pin<U extends string>(members: Record<U, true>): U[] {
  return (Object.keys(members) as U[]).sort();
}

/** The shape types of version 1. A new built-in type bumps SHAPE_VERSION. */
const V1_SHAPE_TYPES = [
  "ellipse",
  "freehand",
  "polygon",
  "rect",
  "region",
  "text",
  "text-highlight",
];

const V1_PATH_MODES = pin<FreehandPathMode>({ smooth: true, linear: true });
const V1_FONT_STYLES = pin<NonNullable<TextShape["fontStyle"]>>({
  normal: true,
  italic: true,
});
const V1_FONT_WEIGHT_NAMES = pin<Extract<NonNullable<TextShape["fontWeight"]>, string>>({
  normal: true,
  bold: true,
});
const V1_TEXT_ALIGNS = pin<TextAlign>({ left: true, center: true, right: true });
const V1_TEXT_BASELINES = pin<TextBaseline>({ top: true, middle: true, bottom: true });
const V1_STROKE_ALIGNS = pin<StrokeAlign>({ center: true, outside: true, inside: true });
const V1_LINE_CAPS = pin<CanvasLineCap>({ butt: true, round: true, square: true });
const V1_LINE_JOINS = pin<CanvasLineJoin>({ round: true, bevel: true, miter: true });
const V1_OUTLINE_STYLES = pin<ShapeOutlineStyle>({ ring: true, "corner-bracket": true });
const V1_BLEND_MODES = pin<BlendMode>({
  normal: true,
  multiply: true,
  screen: true,
  overlay: true,
  darken: true,
  lighten: true,
});
const V1_BEHAVIOR_PRESETS = pin<ShapeBehaviorPreset>({
  interactive: true,
  backdrop: true,
  staged: true,
  anchored: true,
  pinned: true,
  transient: true,
});
const V1_STYLE_MODES = pin<ShapeStyleMode>({
  normal: true,
  muted: true,
  ghost: true,
  glass: true,
});

describe("version 1 value sets", () => {
  it("the registered shape types are the pinned ones", () => {
    expect([...getShapeTypes()].sort()).toEqual(V1_SHAPE_TYPES);
  });

  it("the behavior presets and style modes are the pinned ones", () => {
    expect(Object.keys(SHAPE_BEHAVIORS).sort()).toEqual(V1_BEHAVIOR_PRESETS);
    const modes = new Set(Object.values(SHAPE_BEHAVIORS).map((b) => b.styleMode));
    for (const mode of modes) expect(V1_STYLE_MODES).toContain(mode);
  });

  it("the blend modes are pinned (the validator takes any string, so only the type guards them)", () => {
    expect(V1_BLEND_MODES).toHaveLength(6);
  });

  describe("the style validator accepts every pinned value and rejects another", () => {
    const style = (extra: object) => isValidStyle({ stroke: "#000", ...extra });
    const cases: Array<[string, string[], (v: string) => object]> = [
      ["strokeAlign", V1_STROKE_ALIGNS, (v) => ({ strokeAlign: v })],
      ["strokeLineCap", V1_LINE_CAPS, (v) => ({ strokeLineCap: v })],
      ["strokeLineJoin", V1_LINE_JOINS, (v) => ({ strokeLineJoin: v })],
      ["outline.style", V1_OUTLINE_STYLES, (v) => ({ outline: { stroke: "#000", style: v } })],
    ];
    for (const [name, values, make] of cases) {
      it(name, () => {
        for (const value of values) expect(style(make(value))).toBe(true);
        expect(style(make("a-newer-value"))).toBe(false);
      });
    }
  });

  describe("the shape validators accept every pinned value and reject another", () => {
    const check = (make: (v: string) => DrawShape, values: string[]) => {
      for (const value of values) expect(validateShapes([make(value)]).dropped).toBe(0);
      expect(validateShapes([make("a-newer-value")]).dropped).toBe(1);
    };
    const freehand = (v: string) =>
      ({ ...createFreehandShape(POINTS, false, STYLE), pathMode: v }) as unknown as DrawShape;
    const text = (field: string) => (v: string) =>
      ({ ...createTextShape("hi", 1, 2, { style: STYLE }), [field]: v }) as unknown as DrawShape;

    it("pathMode", () => check(freehand, V1_PATH_MODES));
    it("fontStyle", () => check(text("fontStyle"), V1_FONT_STYLES));
    it("textAlign", () => check(text("textAlign"), V1_TEXT_ALIGNS));
    it("textBaseline", () => check(text("textBaseline"), V1_TEXT_BASELINES));
    it("fontWeight names (a number is also valid)", () => {
      for (const value of V1_FONT_WEIGHT_NAMES) {
        expect(
          validateShapes([{ ...createTextShape("hi", 1, 2, { style: STYLE }), fontWeight: value }]).dropped
        ).toBe(0);
      }
    });
  });
});
