/** `@n-uf/doodl/effects` on the real document: animations with a start time, that a view joins where they are. */
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EffectAnimation, EffectFrame, EffectsOptions } from "../contracts";
import { effectsPlugin, halo, locateFlash, ping, pulse } from "../entries/effects";
import type { RepaintSource } from "../kernel/view-signal";
import { box, createBoxes } from "../kernel/__tests__/harness";

/** A canvas context that notes what is painted: strokes and fills with their style, and every number given. */
function createContext() {
  const marks: { readonly kind: string; readonly style: string; readonly lineWidth: number }[] = [];
  const numbers: number[] = [];
  let depth = 0;
  const note = (...values: number[]): void => void numbers.push(...values);
  const state = { strokeStyle: "", fillStyle: "", lineWidth: 1, shadowBlur: 0, shadowColor: "" };
  const mark = (kind: "stroke" | "fill"): void => {
    marks.push({ kind, style: kind === "fill" ? state.fillStyle : state.strokeStyle, lineWidth: state.lineWidth });
    note(state.lineWidth, state.shadowBlur);
  };
  const ctx = Object.assign(state, {
    save: () => void depth++,
    restore: () => void depth--,
    beginPath: () => undefined,
    lineTo: note,
    arc: note,
    strokeRect: (...values: number[]) => {
      note(...values);
      mark("stroke");
    },
    fillRect: (...values: number[]) => {
      note(...values);
      mark("fill");
    },
    stroke: () => mark("stroke"),
    fill: () => mark("fill"),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, marks, numbers, depth: () => depth };
}

const probe = (duration = 1000): EffectAnimation & { readonly frames: EffectFrame[] } => {
  const frames: EffectFrame[] = [];
  return { duration, color: [1, 2, 3], frames, render: (_, frame) => void frames.push(frame) };
};

const pages = [{ id: "p1", shapes: [box("a", { x: 20, y: 30 }), box("b")] }, { id: "p2", shapes: [box("c")] }];
function setup(options?: EffectsOptions) {
  const doc = createBoxes({ pages, plugins: [effectsPlugin(options)] });
  return { doc, effects: doc.effects!, ctx: createContext().ctx };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "Date"] });
  vi.advanceTimersByTime(5000);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("effectsPlugin", () => {
  it("a view that comes later joins at the place the animation is at, and all views end together", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 5000 }), fc.array(fc.double({ min: 0, max: 1.5, noNaN: true }), { minLength: 1, maxLength: 20 }), (duration, moments) => {
        const own = probe();
        const { doc, effects, ctx } = setup({ animations: { own } });
        const start = performance.now();
        doc.locate("a", { ping: { type: "own", duration } });
        for (const moment of moments.sort((a, b) => a - b)) {
          const now = start + moment * duration;
          own.frames.length = 0;
          const isRunning = now < start + duration;
          // two views of the page, at two scales
          expect([effects.paint(ctx, "p1", now, 1), effects.paint(ctx, "p1", now, 2)]).toEqual([isRunning, isRunning]);
          expect(own.frames.map(({ scale }) => scale)).toEqual(isRunning ? [1, 2] : []);
          for (const { t, bounds } of own.frames) {
            expect(t).toBe((now - start) / duration);
            expect(bounds).toEqual({ x: 20, y: 30, width: 10, height: 10 });
          }
        }
      })
    );
  });

  it("gives its animations while they run", () => {
    const { effects } = setup();
    effects.ping("a", "p1");
    vi.advanceTimersByTime(400);
    effects.ping("b", "p1", { type: "pulse", duration: 1000, color: [9, 9, 9] });
    effects.ping("c", "p2");
    expect(effects.getActive("p1")).toEqual([
      { kind: "shape", shapeId: "a", pageId: "p1", type: "ping", startTime: 5000, duration: 1200, color: [59, 130, 246] },
      { kind: "shape", shapeId: "b",pageId: "p1", type: "pulse", startTime: 5400, duration: 1000, color: [9, 9, 9] },
    ]);
    vi.advanceTimersByTime(800);
    expect(effects.getActive("p1").map(({ shapeId }) => shapeId)).toEqual(["b"]);
    vi.advanceTimersByTime(400);
    expect([effects.getActive("p1"), effects.getActive("p2")]).toEqual([[], []]);
  });

  it("begins anew on a shape that is pinged again", () => {
    const { effects } = setup();
    effects.ping("a", "p1");
    vi.advanceTimersByTime(600);
    effects.ping("a", "p1", { type: "locateFlash" });
    expect(effects.getActive("p1")).toMatchObject([{ type: "locateFlash", startTime: 5600 }]);
  });

  it("paints the shape where it is now, and not one that is gone or on another page", () => {
    const own = probe();
    const { doc, effects, ctx } = setup({ defaultType: "own", animations: { own } });
    effects.ping("a", "p1");
    expect(effects.paint(ctx, "p2", 5000, 1)).toBe(false);
    doc.transact("Move", (tx) => tx.update("a", { x: 100 }));
    expect(effects.paint(ctx, "p1", 5000, 1)).toBe(true);
    expect(own.frames.map(({ bounds }) => bounds.x)).toEqual([100]);
    const shape = doc.getShape("a")!;
    doc.transact("Remove", (tx) => tx.remove("a"));
    expect(effects.paint(ctx, "p1", 5100, 1)).toBe(false);
    doc.transact("Again", (tx) => tx.add("p1", shape));
    expect(effects.paint(ctx, "p1", 5500, 1)).toBe(true);
    expect(own.frames.at(-1)!.t).toBe(0.5);
    doc.transact("Move over", (tx) => {
      tx.remove("a");
      tx.add("p2", shape);
    });
    expect([effects.paint(ctx, "p1", 5500, 1), effects.paint(ctx, "p2", 5500, 1)]).toEqual([false, false]);
  });

  it("begins at 0 where a frame's time is before the call", () => {
    const own = probe();
    const { effects, ctx } = setup({ animations: { own } });
    effects.ping("a", "p1", { type: "own" });
    expect(effects.paint(ctx, "p1", 4990, 1)).toBe(true);
    expect(own.frames[0]!.t).toBe(0);
  });

  it("plays the default for a type nobody knows, and a host's animation in the place of a built-in one", () => {
    const own = probe(70);
    const { effects } = setup({ defaultType: "pulse", animations: { ping: own } });
    effects.ping("a", "p1", { type: "constructor" });
    effects.ping("b", "p1", { type: "ping" });
    expect(effects.getActive("p1")).toMatchObject([{ type: "pulse", duration: pulse.duration }, { type: "ping", duration: 70, color: [1, 2, 3] }]);
    const wrong = setup({ defaultType: "none" }).effects;
    wrong.ping("a", "p1");
    expect(wrong.getActive("p1")[0]!.type).toBe("ping");
  });

  it("keeps animations and what runs to each plugin and document", () => {
    const plugin = effectsPlugin({ animations: { own: probe() } });
    const [one, two] = [createBoxes({ pages, plugins: [plugin] }), createBoxes({ pages, plugins: [plugin] })];
    one.effects!.ping("a", "p1", { type: "own" });
    expect([one.effects!.getActive("p1").length, two.effects!.getActive("p1").length]).toEqual([1, 0]);
    const { effects } = setup();
    effects.ping("a", "p1", { type: "own" });
    expect(effects.getActive("p1")[0]!.type).toBe("ping");
  });

  it("wakes the views, once for each page, and tells nobody else: no change, no entry", () => {
    const { doc, effects } = setup();
    const onEphemeral = vi.fn();
    const onSnapshot = vi.fn();
    const onRepaint = vi.fn();
    const off = (effects as typeof effects & RepaintSource).onRepaint(onRepaint);
    doc.subscribeEphemeral(onEphemeral);
    doc.subscribe(onSnapshot);
    const before = doc.getSnapshot();
    effects.ping("a", "p1");
    effects.ping("c", "p2");
    effects.clear("nobody");
    expect(onRepaint.mock.calls).toEqual([["p1"], ["p2"]]);
    effects.clear("a");
    expect(onRepaint.mock.calls).toEqual([["p1"], ["p2"], ["p1"]]);
    expect([effects.getActive("p1").length, effects.getActive("p2").length]).toEqual([0, 1]);
    off();
    effects.clear();
    expect(onRepaint).toHaveBeenCalledTimes(3);
    expect(effects.getActive("p2")).toEqual([]);
    expect(onEphemeral).not.toHaveBeenCalled();
    expect(doc.getEphemeralSnapshot()).toEqual([]);
    expect(doc.getSnapshot()).toBe(before);
    expect(onSnapshot).not.toHaveBeenCalled();
  });

  it("ends with its document", () => {
    const { doc, effects } = setup();
    effects.ping("a", "p1");
    doc.destroy();
    expect(effects.getActive("p1")).toEqual([]);
  });
});

describe("pingBounds", () => {
  const HIT = { x: 5, y: 6, width: 70, height: 8 };

  it("plays on a place that is no shape, for a view that comes later too, and is over in time", () => {
    const own = probe(1000);
    const { effects, ctx } = setup({ animations: { own } });
    effects.pingBounds(HIT, "p1", { type: "own" });
    expect(effects.getActive("p1")).toEqual([{ kind: "bounds", bounds: HIT, pageId: "p1", type: "own", startTime: 5000, duration: 1000, color: [1, 2, 3] }]);
    expect(effects.paint(ctx, "p2", 5000, 1)).toBe(false);
    expect(effects.paint(ctx, "p1", 5250, 2)).toBe(true);
    expect(own.frames).toEqual([{ t: 0.25, bounds: HIT, color: [1, 2, 3], scale: 2 }]);
    expect(effects.paint(ctx, "p1", 6000, 1)).toBe(false);
    expect(own.frames).toHaveLength(1);
    expect(effects.getActive("p1")).toEqual([]);
  });

  it("takes the options of ping, and begins anew on the same place", () => {
    const { effects } = setup();
    effects.pingBounds(HIT, "p1");
    vi.advanceTimersByTime(100);
    effects.pingBounds({ ...HIT }, "p1", { type: "pulse", duration: 50, color: [9, 9, 9] });
    effects.pingBounds({ ...HIT, x: 6 }, "p1");
    effects.pingBounds(HIT, "p2");
    expect(effects.getActive("p1")).toMatchObject([{ type: "pulse", startTime: 5100, duration: 50, color: [9, 9, 9] }, { type: "ping", bounds: { x: 6 } }]);
    expect(effects.getActive("p2")).toHaveLength(1);
  });

  it("is beside the pings of shapes, whatever their ids are, and goes with clear()", () => {
    const { doc, effects } = setup();
    const id = JSON.stringify(["p1", 5, 6, 70, 8]);
    doc.transact("Add", (tx) => tx.add("p1", box(id)));
    effects.ping(id, "p1");
    effects.pingBounds(HIT, "p1");
    expect(effects.getActive("p1").map(({ kind }) => kind)).toEqual(["shape", "bounds"]);
    effects.clear(id);
    expect(effects.getActive("p1").map(({ kind }) => kind)).toEqual(["bounds"]);
    effects.clear();
    expect(effects.getActive("p1")).toEqual([]);
  });

  it("wakes the page's views, and tells nobody else: no change, no entry", () => {
    const { doc, effects } = setup();
    const onEphemeral = vi.fn();
    const onSnapshot = vi.fn();
    const onRepaint = vi.fn();
    (effects as typeof effects & RepaintSource).onRepaint(onRepaint);
    doc.subscribeEphemeral(onEphemeral);
    doc.subscribe(onSnapshot);
    effects.pingBounds(HIT, "p2");
    effects.clear();
    expect(onRepaint.mock.calls).toEqual([["p2"], ["p2"]]);
    expect(onEphemeral).toHaveBeenCalledTimes(0);
    expect(doc.getEphemeralSnapshot()).toEqual([]);
    expect(onSnapshot).not.toHaveBeenCalled();
  });
});

describe("the built-in animations", () => {
  const all = { ping, locateFlash, pulse, halo };
  const paint = (animation: EffectAnimation, t: number, scale = 1) => {
    const { ctx, marks, numbers } = createContext();
    animation.render!(ctx, { t, bounds: { x: 10, y: 20, width: 30, height: 40 }, color: [10, 20, 30], scale });
    return { marks, numbers };
  };
  const alphaOf = (style: string): number => Number(/^rgba\(\d+,\d+,\d+,([\d.e-]+)\)$/.exec(style)![1]);

  it.each(Object.entries(all))("%s paints with finite numbers all the way, and is gone at its end", async (_, animation) => {
    await fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0.1, max: 8, noNaN: true }), (t, scale) => {
        const { marks, numbers } = paint(animation, t, scale);
        expect(numbers.every(Number.isFinite)).toBe(true);
        for (const { style } of marks) {
          expect(alphaOf(style)).toBeGreaterThanOrEqual(0);
          expect(alphaOf(style)).toBeLessThanOrEqual(1);
        }
      })
    );
    const strongest = (t: number): number => Math.max(...paint(animation, t).marks.map(({ style }) => alphaOf(style)));
    expect(strongest(0.3)).toBeGreaterThan(0.1);
    expect(strongest(1)).toBeLessThan(0.01);
  });

  it("ping's light goes once and a half around the shape", () => {
    /** The place of the light: the dot at its head. */
    const headAt = (t: number): readonly number[] => {
      const { ctx } = createContext();
      const arc = vi.spyOn(ctx, "arc");
      ping.render(ctx, { t, bounds: { x: 3, y: 3, width: 94, height: 94 }, color: ping.color, scale: 1 });
      const [x, y] = arc.mock.calls[0]!;
      return [Math.round(x), Math.round(y)];
    };
    // (the box is 100 by 100 with its gap; t is eased, so a third of the way is at 0.408)
    expect([0, Math.sqrt(1 / 6), 0.5, 1].map(headAt)).toEqual([[0, 0], [100, 100], [0, 100], [100, 100]]);
  });

  it("stand still and only fade where less motion is asked for", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
    for (const animation of Object.values(all)) {
      const [early, late] = [paint(animation, 0.1), paint(animation, 0.6)];
      // (the halo has its tint and its ring)
      expect(early.marks).toHaveLength(animation === halo ? 2 : 1);
      expect(early.numbers).toEqual(late.numbers);
      expect(alphaOf(early.marks[0]!.style)).toBeGreaterThan(alphaOf(late.marks[0]!.style));
    }
  });

  it("go by what the caller of ping says of motion before they ask the system", () => {
    const numbersOf = (reducedMotion: boolean | undefined, t: number): readonly number[] => {
      const { effects } = setup();
      const { ctx, numbers } = createContext();
      effects.ping("a", "p1", { type: "pulse", duration: 1000, reducedMotion });
      effects.paint(ctx, "p1", 5000 + t * 1000, 1);
      return numbers;
    };
    expect(numbersOf(undefined, 0.1)).not.toEqual(numbersOf(undefined, 0.6));
    expect(numbersOf(true, 0.1)).toEqual(numbersOf(true, 0.6));
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(numbersOf(undefined, 0.1)).toEqual(numbersOf(undefined, 0.6));
    expect(numbersOf(false, 0.1)).not.toEqual(numbersOf(false, 0.6));
  });

  it("halo lays a tint under its ring: the caller's `fill`, or a lighter tint of the colour", () => {
    const stylesOf = (fill?: readonly [number, number, number]): string[] => {
      const { effects } = setup();
      const { ctx, marks } = createContext();
      effects.ping("a", "p1", { type: "halo", color: [10, 20, 31], fill });
      effects.paint(ctx, "p1", 5000, 1);
      return marks.map(({ kind, style }) => `${kind} ${style}`);
    };
    expect(stylesOf()).toEqual(["fill rgba(132,137,143,0.4)", "stroke rgba(10,20,31,0.9)"]);
    expect(stylesOf([1, 2, 3])).toEqual(["fill rgba(1,2,3,0.4)", "stroke rgba(10,20,31,0.9)"]);
  });

  it("leave the canvas's state as it was", () => {
    const { doc, effects } = setup();
    const { ctx, depth } = createContext();
    for (const type of Object.keys(all)) {
      doc.locate("a", { ping: { type } });
      effects.paint(ctx, "p1", 5200, 1);
    }
    expect(depth()).toBe(0);
  });
});
