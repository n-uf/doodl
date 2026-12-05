/**
 * The public drawing controllers keep their `onMove(point, modifiers)`
 * signature: a caller passes the modifiers and a subclass overrides it with
 * both parameters. These are checked by `pnpm typecheck` (a narrowed
 * signature fails it: TS2554 for the call, TS2416 for the override) and run
 * here.
 */

import { describe, expect, test } from "vitest";
import {
  DEFAULT_SHAPE_STYLE,
  createFreehandController,
  createPolygonController,
  FreehandController,
  PolygonController,
  type ControllerAction,
  type ControllerContext,
  type DrawModifiers,
  type DrawShape,
  type Point,
} from "../../index";

const modifiers: DrawModifiers = { shift: true, ctrl: false, alt: false };
const context = {} as ControllerContext<DrawShape>;

class FreehandWithModifiers extends FreehandController {
  seen: DrawModifiers[] = [];
  override onMove(point: Point, mods: DrawModifiers): ControllerAction<DrawShape> {
    this.seen.push(mods);
    return super.onMove(point, mods);
  }
}

class PolygonWithModifiers extends PolygonController {
  seen: DrawModifiers[] = [];
  override onMove(point: Point, mods: DrawModifiers): ControllerAction<DrawShape> {
    this.seen.push(mods);
    return super.onMove(point, mods);
  }
}

describe("onMove takes the modifiers", () => {
  test("freehand: a call with modifiers, and a subclass override with two parameters", () => {
    const plain = createFreehandController();
    plain.onStart({ x: 0, y: 0 }, DEFAULT_SHAPE_STYLE, modifiers, context);
    expect(plain.onMove({ x: 10, y: 10 }, modifiers).preview).toBeDefined();

    const sub = new FreehandWithModifiers();
    sub.onStart({ x: 0, y: 0 }, DEFAULT_SHAPE_STYLE, modifiers, context);
    sub.onMove({ x: 10, y: 10 }, modifiers);
    expect(sub.seen).toEqual([modifiers]);
  });

  test("polygon: a call with modifiers, and a subclass override with two parameters", () => {
    const plain = createPolygonController();
    plain.onStart({ x: 0, y: 0 }, DEFAULT_SHAPE_STYLE, modifiers, context);
    expect(plain.onMove({ x: 10, y: 10 }, modifiers).preview).toBeDefined();

    const sub = new PolygonWithModifiers();
    sub.onStart({ x: 0, y: 0 }, DEFAULT_SHAPE_STYLE, modifiers, context);
    sub.onMove({ x: 10, y: 10 }, modifiers);
    expect(sub.seen).toEqual([modifiers]);
  });
});
