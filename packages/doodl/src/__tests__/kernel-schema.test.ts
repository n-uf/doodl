import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnyShapeDef, ShapeBehaviorPreset, ShapeRenderContext } from "../contracts";
import { BEHAVIORS, extendBehavior, resolveBehavior } from "../kernel/behavior";
import { defineShape, defineTool } from "../kernel/define";
import { generateShapeId } from "../kernel/ids";
import { createSchema } from "../kernel/schema";
import { box, boxShape, type BoxShape, schema } from "../kernel/__tests__/harness";

describe("behaviors", () => {
  it("are six, as v1 had them", () => {
    const flags = (name: ShapeBehaviorPreset): string => {
      const { persisted, selectable, editable, tracked, deletable, zOrder, styleMode } = BEHAVIORS[name];
      return `${[persisted, selectable, editable, tracked, deletable].map(Number).join("")} ${zOrder} ${styleMode}`;
    };
    expect(Object.fromEntries((Object.keys(BEHAVIORS) as ShapeBehaviorPreset[]).map((name) => [name, flags(name)]))).toEqual({
      interactive: "11111 100 normal",
      backdrop: "00000 10 glass",
      staged: "01001 50 ghost",
      anchored: "11001 80 muted",
      pinned: "11000 90 muted",
      transient: "01101 200 normal",
    });
  });

  it("resolve from a name, from an object, and to interactive", () => {
    const own = extendBehavior("pinned", { zOrder: 7 });
    expect(own).toEqual({ ...BEHAVIORS.pinned, zOrder: 7 });
    expect(BEHAVIORS.pinned.zOrder).toBe(90);
    expect(resolveBehavior(own)).toBe(own);
    expect(resolveBehavior("staged")).toBe(BEHAVIORS.staged);
    for (const none of [undefined, "nonsense", "constructor"]) expect(resolveBehavior(none as undefined)).toBe(BEHAVIORS.interactive);
  });
});

describe("defineShape and defineTool", () => {
  it("give back what they are given", () => {
    const tool = { id: "stamp", label: "Stamp" };
    expect(defineTool(tool)).toBe(tool);
    expect(defineShape(boxShape)).toBe(boxShape);
  });
});

describe("generateShapeId", () => {
  afterEach(() => void vi.useRealTimers());

  it("gives ids that compare in the order they were made, within one millisecond too", () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const ids = Array.from({ length: 3000 }, generateShapeId);
    vi.advanceTimersByTime(1);
    ids.push(generateShapeId());
    vi.setSystemTime(1_700_000_000_000); // the clock is set back
    ids.push(generateShapeId(), generateShapeId());
    vi.setSystemTime(1_900_000_000_000);
    ids.push(generateShapeId());
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 1; i < ids.length; i++) expect(ids[i - 1]! < ids[i]!).toBe(true);
    expect(new Set(ids.map((id) => id.length))).toEqual(new Set([21]));
    expect(ids.every((id) => /^[0-9a-z]+$/.test(id))).toBe(true);
  });

  it("goes on when one millisecond has no more ids", () => {
    vi.useFakeTimers({ now: 2_000_000_000_000 });
    let last = generateShapeId();
    for (let i = 0; i < 36 ** 4 + 5; i++) {
      const next = generateShapeId();
      if (next <= last) throw new Error(`${next} after ${last}`);
      last = next;
    }
  });
});

describe("a schema", () => {
  const noteShape: AnyShapeDef = { ...boxShape, type: "note" };
  /** A canvas that writes down which shape was painted, and how. */
  const paint = (shapes: readonly BoxShape[], options?: Parameters<typeof schema.render>[2]) => {
    const painted: [string, ShapeRenderContext][] = [];
    let depth = 0;
    const spying = createSchema([{ ...boxShape, render: (_ctx, shape, context) => void painted.push([`${shape.id}@${depth}`, context]) }]);
    const ctx = { save: () => depth++, restore: () => depth-- } as unknown as CanvasRenderingContext2D;
    spying.render(ctx, shapes, options);
    expect(depth).toBe(0);
    return painted;
  };

  it("belongs to whoever made it", () => {
    const other = createSchema([noteShape]);
    expect(other.getDef("note")).toBe(noteShape);
    expect(other.getDef("box")).toBeUndefined();
    expect(schema.getDef("note")).toBeUndefined();
    expect(() => createSchema([boxShape, boxShape])).toThrow('"box"');
  });

  it("paints by tier and then by place, leaves out what is hidden, and keeps the canvas as it was", () => {
    const shapes = [
      box("top", { behavior: "transient" }),
      box("a"),
      box("hidden", { hidden: true }),
      box("back", { behavior: "backdrop" }),
      box("dragged"),
      box("b"),
      { ...box("unknown"), type: "other" as "box" },
    ];
    const order = [...shapes];
    expect(paint(shapes, { hidesIds: new Set(["dragged"]) }).map(([id]) => id)).toEqual(["back@1", "a@1", "b@1", "top@1"]);
    expect(shapes).toEqual(order);
  });

  it("tells a shape how to paint: the scale, the config and its behavior's style mode", () => {
    const markupRenderer = (): void => {};
    const shapes = [box("s", { behavior: "staged" }), box("a")];
    expect(paint(shapes, { markupRenderer, scale: 2, dpr: 3, hidesIds: new Set() }).map(([, context]) => context)).toEqual([
      { markupRenderer, scale: 2, dpr: 3, styleMode: "ghost" },
      { markupRenderer, scale: 2, dpr: 3, styleMode: "normal" },
    ]);
    expect(paint(shapes, { styleMode: "muted" }).map(([, context]) => context)).toEqual([{ scale: 1, styleMode: "muted" }, { scale: 1, styleMode: "muted" }]);
  });

  it("measures and moves a shape", () => {
    expect(schema.bounds(box("a", { x: 3 }))).toEqual({ x: 3, y: 0, width: 10, height: 10 });
    expect(schema.combinedBounds([])).toBeNull();
    expect(schema.combinedBounds([box("a"), box("b", { x: 30, y: -5 })])).toEqual({ x: 0, y: -5, width: 40, height: 15 });
    expect(schema.transform(box("a"), { kind: "translate", dx: 1, dy: 2 })).toEqual(box("a", { x: 1, y: 2 }));
    const stranger = { ...box("a"), type: "other" as "box" };
    expect(() => schema.bounds(stranger)).toThrow('"other"');
    expect(() => schema.transform(stranger, { kind: "translate", dx: 1, dy: 2 })).toThrow('"other"');
  });

  it("finds the topmost shape that can be picked", () => {
    const at = { x: 5, y: 5 };
    const shapes = [box("staged", { behavior: "staged" }), box("low"), box("high"), box("back", { behavior: "backdrop" })];
    expect(schema.findTopmost(shapes, at)?.id).toBe("high");
    expect(schema.findTopmost([...shapes, box("hidden", { hidden: true })], at)?.id).toBe("high");
    expect(schema.findTopmost(shapes.slice(3), at)).toBeNull();
    expect(schema.findTopmost(shapes, at, { filter: (shape) => shape.id !== "high" })?.id).toBe("low");
    expect(schema.findTopmost(shapes, at, { filter: (shape) => shape.behavior === "backdrop" })?.id).toBe("back");
    expect(schema.findTopmost(shapes, { x: 12, y: 5 })).toBeNull();
    expect(schema.findTopmost(shapes, { x: 12, y: 5 }, { tolerance: 3 })?.id).toBe("high");
  });

  it("tests one shape, whatever its behavior, unless a filter says no", () => {
    const back = box("back", { behavior: "backdrop" });
    expect(schema.hitTest(back, { x: 5, y: 5 }).hit).toBe(true);
    expect(schema.hitTest(back, { x: 5, y: 5 }, { filter: () => false }).hit).toBe(false);
    expect(schema.hitTest({ ...back, type: "other" as "box" }, { x: 5, y: 5 }).hit).toBe(false);
  });

  it("knows a shape of its own", () => {
    expect(schema.validate(box("a"))).toBe(true);
    for (const bad of [null, undefined, 4, "a", {}, { ...box("a"), id: "" }, { ...box("a"), id: 4 }, { ...box("a"), style: null }, { ...box("a"), type: "other" }, { ...box("a"), x: "0" }]) {
      expect(schema.validate(bad)).toBe(false);
    }
  });
});
