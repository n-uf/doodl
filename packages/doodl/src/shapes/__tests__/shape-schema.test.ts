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
 * 3. every registered shape type is covered by both.
 *
 * When one fails: if the change is only an added optional field, update the
 * list here (and the fixture). Otherwise bump SHAPE_VERSION (src/types/state.ts),
 * add the migration, keep a fixture of the old file under
 * `__fixtures__/formats/doodl.state/`, then update the lists.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateShapes } from "../../drivers/state-format";
import { SHAPE_VERSION } from "../../types/state";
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
