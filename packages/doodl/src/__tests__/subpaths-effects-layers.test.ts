/** `@n-uf/doodl/effects`: several targets at once, animations that paint a page as a whole, and `spotlight`, which is one. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EffectFrame, EffectLayerFrame, EffectsOptions } from "../contracts";
import { effectsPlugin } from "../entries/effects";
import { box, createBoxes } from "../kernel/__tests__/harness";

const DIM = 0.45;

const pages = [
  { id: "p1", size: { width: 600, height: 800 }, shapes: [box("low", { x: 5, y: 90 }), box("right", { x: 80, y: 10 }), box("left", { x: 20, y: 10 })] },
  { id: "p2", shapes: [box("other")] },
];
function setup(options?: EffectsOptions) {
  const doc = createBoxes({ pages, plugins: [effectsPlugin(options)] });
  return { doc, effects: doc.effects! };
}

/** A canvas context that writes down its calls, with the fill and the stroke they were made in. */
function createContext(width = 300, height = 150) {
  const calls: { readonly name: string; readonly args: readonly unknown[]; readonly fill: string; readonly stroke: string }[] = [];
  const fields: Record<string, unknown> = { canvas: { width, height }, fillStyle: "", strokeStyle: "" };
  const ctx = new Proxy(fields, {
    get: (target, name: string) =>
      name in target ? target[name] : (...args: unknown[]) => void calls.push({ name, args, fill: String(target.fillStyle), stroke: String(target.strokeStyle) }),
    set: (target, name: string, value) => ((target[name] = value), true),
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, take: () => calls.splice(0) };
}
type Calls = ReturnType<ReturnType<typeof createContext>["take"]>;
const alphaOf = (style: string): number => Number(/,([\d.e-]+)\)$/.exec(style)![1]);
/** The veil: the one box as large as the page. */
const veilOf = (calls: Calls) => calls.filter(({ name }) => name === "fillRect").map(({ args, fill }) => ({ args, alpha: alphaOf(fill) }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "Date"] });
  vi.advanceTimersByTime(5000);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("several targets", () => {
  it("play together, each once, and none for an empty list", () => {
    const { effects } = setup();
    const onRepaint = vi.fn();
    (effects as typeof effects & { onRepaint(listener: (pageId: string) => void): void }).onRepaint(onRepaint);
    effects.ping([], "p1");
    effects.pingBounds([], "p1");
    expect(onRepaint).not.toHaveBeenCalled();
    effects.ping(["low", "left", "low"], "p1");
    expect(onRepaint).toHaveBeenCalledTimes(1);
    expect(effects.getActive("p1").map(({ shapeId, startTime }) => [shapeId, startTime])).toEqual([["low", 5000], ["left", 5000]]);
    const place = { x: 1, y: 2, width: 3, height: 4 };
    effects.pingBounds([place, { ...place }, { ...place, x: 9 }], "p2");
    expect(effects.getActive("p2").map(({ bounds }) => bounds!.x)).toEqual([1, 9]);
  });

  it("begin one after the other with `stagger`, as they are given or as they are read", () => {
    const startsOf = (order?: "given" | "reading"): unknown => {
      const { effects } = setup();
      // (a shape that is not there is the last to be read)
      effects.ping(["nowhere", "low", "right", "left"], "p1", { stagger: 100, order });
      return effects.getActive("p1").map(({ shapeId, startTime }) => [shapeId, startTime]);
    };
    const given = [["nowhere", 5000], ["low", 5100], ["right", 5200], ["left", 5300]];
    expect(startsOf()).toEqual(given);
    expect(startsOf("given")).toEqual(given);
    expect(startsOf("reading")).toEqual([["left", 5000], ["right", 5100], ["low", 5200], ["nowhere", 5300]]);
    const { effects } = setup();
    effects.pingBounds([{ x: 5, y: 50, width: 1, height: 1 }, { x: 9, y: 5, width: 1, height: 1 }], "p1", { stagger: 10, order: "reading" });
    expect(effects.getActive("p1").map(({ bounds, startTime }) => [bounds!.y, startTime])).toEqual([[5, 5000], [50, 5010]]);
  });

  it("wait for their turn: nothing is painted, and the view goes on asking", () => {
    const painted: string[] = [];
    const { effects } = setup({ animations: { own: (_, { bounds, t }) => void painted.push(`${bounds.y} ${t}`) } });
    const { ctx } = createContext();
    effects.ping("low", "p1", { type: "own", duration: 100 });
    effects.ping(["right", "low"], "p1", { type: "own", duration: 100, stagger: 500 });
    expect(effects.paint(ctx, "p1", 5050, 1)).toBe(true);
    expect(painted.splice(0)).toEqual(["10 0.5"]);
    // the first is over, and the second has not begun
    for (const now of [5300, 5499]) expect(effects.paint(ctx, "p1", now, 1)).toBe(true);
    expect(painted.splice(0)).toEqual([]);
    expect(effects.paint(ctx, "p1", 5500, 1)).toBe(true);
    expect(painted).toEqual(["90 0"]);
    expect(effects.paint(ctx, "p1", 5600, 1)).toBe(false);
  });
});

describe("an animation that is a function", () => {
  it("is its `render`, with a length and a colour by default", () => {
    const frames: EffectFrame[] = [];
    const { effects } = setup({ animations: { plain: (_, frame) => void frames.push(frame) } });
    effects.ping("left", "p1", { type: "plain", fill: [7, 8, 9] });
    expect(effects.getActive("p1")).toMatchObject([{ type: "plain", duration: 1200, color: [59, 130, 246], fill: [7, 8, 9] }]);
    effects.paint(createContext().ctx, "p1", 5600, 3);
    expect(frames).toEqual([{ t: 0.5, bounds: { x: 20, y: 10, width: 10, height: 10 }, color: [59, 130, 246], fill: [7, 8, 9], scale: 3, reducedMotion: undefined }]);
  });
});

describe("renderLayer", () => {
  /** A layer that stays for `rest` frames after its last target. */
  const layered = (rest = 0) => {
    const frames: EffectLayerFrame[] = [];
    const order: string[] = [];
    let left = rest;
    const options: EffectsOptions = {
      animations: {
        layer: {
          duration: 1000,
          color: [1, 2, 3],
          renderLayer(_, frame) {
            frames.push(frame);
            order.push("layer");
            frame.state.count = Number(frame.state.count ?? 0) + 1;
            return frame.items.length > 0 || left-- > 0;
          },
        },
        dot: () => void order.push("dot"),
      },
    };
    return { frames, order, options };
  };

  it("is called once for all its targets, before what is painted target by target", () => {
    const { frames, order, options } = layered();
    const { effects } = setup(options);
    const { ctx } = createContext();
    effects.ping("low", "p1", { type: "dot" });
    effects.ping(["right", "left"], "p1", { type: "layer", fill: [4, 5, 6] });
    effects.paint(ctx, "p1", 5250, 2);
    expect(order).toEqual(["layer", "dot"]);
    expect(frames).toHaveLength(1);
    const [{ items, ...frame }] = frames as [EffectLayerFrame];
    expect(frame).toEqual({ pageId: "p1", pageSize: { width: 600, height: 800 }, scale: 2, now: 5250, dt: 0, reducedMotion: false, state: { count: 1 } });
    expect(items).toMatchObject([
      { targetKey: '"right"', t: 0.25, startTime: 5000, duration: 1000, color: [1, 2, 3], fill: [4, 5, 6], bounds: { x: 80, y: 10 } },
      { targetKey: '"left"', bounds: { x: 20, y: 10 } },
    ]);
    expect(new Set(items.map(({ id }) => id)).size).toBe(2);
    effects.paint(ctx, "p2", 5250, 2);
    expect(frames).toHaveLength(1);
  });

  it("gets the page's size from the view, else from the document, else from the canvas", () => {
    const { frames, options } = layered();
    const { effects } = setup(options);
    const { ctx } = createContext(300, 150);
    effects.ping("left", "p1", { type: "layer" });
    effects.ping("other", "p2", { type: "layer" });
    effects.paint(ctx, "p1", 5000, 2, { width: 1, height: 2 });
    effects.paint(ctx, "p1", 5000, 2);
    effects.paint(ctx, "p2", 5000, 2);
    expect(frames.map(({ pageSize }) => [pageSize.width, pageSize.height])).toEqual([[1, 2], [600, 800], [150, 75]]);
  });

  it("gets the time since its last frame, and keeps its state until it says that it is over", () => {
    const { frames, options } = layered(2);
    const { effects } = setup(options);
    const { ctx } = createContext();
    effects.ping("left", "p1", { type: "layer" });
    const running = [5000, 5016, 5500, 5490, 6000, 6016, 6032].map((now) => effects.paint(ctx, "p1", now, 1));
    // two frames more than its target has, and the one that says so
    expect(running).toEqual([true, true, true, true, true, true, false]);
    expect(frames.map(({ dt }) => dt)).toEqual([0, 16, 100, 0, 100, 16, 16]);
    expect(frames.map(({ items }) => items.length)).toEqual([1, 1, 1, 1, 0, 0, 0]);
    expect(new Set(frames.map(({ state }) => state)).size).toBe(1);
    expect(effects.paint(ctx, "p1", 6048, 1)).toBe(false);
    expect(frames).toHaveLength(7);
    vi.advanceTimersByTime(1100);
    effects.ping("left", "p1", { type: "layer" });
    effects.paint(ctx, "p1", 6100, 1);
    expect(frames.at(-1)).toMatchObject({ dt: 0, state: { count: 1 } });
  });

  it("has a state for each document and page, and none after clear()", () => {
    const { frames, options } = layered();
    const plugin = effectsPlugin(options);
    const [one, two] = [createBoxes({ pages, plugins: [plugin] }).effects!, createBoxes({ pages, plugins: [plugin] }).effects!];
    const { ctx } = createContext();
    for (const effects of [one, two]) {
      effects.ping("left", "p1", { type: "layer" });
      effects.ping("other", "p2", { type: "layer" });
      for (const pageId of ["p1", "p2"]) effects.paint(ctx, pageId, 5000, 1);
    }
    expect(new Set(frames.map(({ state }) => state)).size).toBe(4);
    expect(frames.map(({ state }) => state.count)).toEqual([1, 1, 1, 1]);
    one.clear();
    one.ping("left", "p1", { type: "layer" });
    for (const effects of [one, two]) effects.paint(ctx, "p1", 5010, 1);
    expect(frames.slice(-2).map(({ state }) => state.count)).toEqual([1, 2]);
  });

  it("shows no rest of it in a view that comes back much later", () => {
    const { frames, options } = layered(100);
    const { effects } = setup(options);
    const { ctx } = createContext();
    effects.ping("left", "p1", { type: "layer" });
    effects.paint(ctx, "p1", 5000, 1);
    expect(effects.paint(ctx, "p1", 60_000, 1)).toBe(false);
    expect(frames).toHaveLength(1);
  });

  it("keeps nothing of a layer that nobody painted for long, also when there is nothing to paint", () => {
    const { frames, options } = layered(100);
    const { effects } = setup(options);
    const { ctx } = createContext();
    effects.ping("left", "p1", { type: "layer" });
    effects.paint(ctx, "p1", 5000, 1);
    // no target is left, and the state goes with it
    effects.paint(ctx, "p1", 60_000, 1);
    // (a time that would be soon enough for the state of before)
    effects.ping("left", "p1", { type: "layer" });
    effects.paint(ctx, "p1", 5500, 1);
    expect(frames).toHaveLength(2);
    expect(frames[1]).toMatchObject({ dt: 0, state: { count: 1 } });
    expect(frames[1]!.state).not.toBe(frames[0]!.state);
  });

  it.each([true, false])("goes on as its last target was asked to, after it: reducedMotion %s", (reducedMotion) => {
    vi.stubGlobal("matchMedia", () => ({ matches: !reducedMotion }));
    const { frames, options } = layered(3);
    const { effects } = setup(options);
    const { ctx } = createContext();
    effects.ping("left", "p1", { type: "layer", reducedMotion });
    for (const now of [5000, 5500, 6000, 6016, 6032]) effects.paint(ctx, "p1", now, 1);
    expect(frames.map(({ items }) => items.length)).toEqual([1, 1, 0, 0, 0]);
    expect(frames.map((frame) => frame.reducedMotion)).toEqual(Array(5).fill(reducedMotion));
    // the next one does not say, and the system is asked again, to the end
    vi.advanceTimersByTime(1040);
    effects.ping("left", "p1", { type: "layer" });
    for (const now of [6040, 6540, 7050]) effects.paint(ctx, "p1", now, 1);
    expect(frames.slice(5).map((frame) => [frame.items.length, frame.reducedMotion])).toEqual([1, 1, 0].map((count) => [count, !reducedMotion]));
  });

  it("knows whether less motion is asked for, by the caller or by the system", () => {
    const { frames, options } = layered();
    const { effects } = setup(options);
    const { ctx } = createContext();
    const ask = (reducedMotion?: boolean): boolean => {
      effects.ping("left", "p1", { type: "layer", reducedMotion });
      effects.paint(ctx, "p1", 5000, 1);
      return frames.at(-1)!.reducedMotion;
    };
    expect([ask(), ask(true)]).toEqual([false, true]);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect([ask(), ask(false)]).toEqual([true, false]);
  });
});

describe("spotlight", () => {
  /** Paints a frame every 16 ms from `from` to `to`, and gives the alpha of the veil in each. */
  const run = (effects: ReturnType<typeof setup>["effects"], from: number, to: number): { readonly alphas: number[]; readonly last: Calls; readonly isRunning: boolean } => {
    const { ctx, take } = createContext();
    const alphas: number[] = [];
    let last: Calls = [];
    let isRunning = false;
    for (let now = from; now <= to; now += 16) {
      isRunning = effects.paint(ctx, "p1", now, 2);
      last = take();
      alphas.push(...veilOf(last).map(({ alpha }) => alpha));
    }
    return { alphas, last, isRunning };
  };
  const holesOf = (calls: Calls): unknown[] => calls.filter(({ name }) => name === "roundRect").map(({ args }) => args.slice(0, 2));

  it("lays one veil over the whole page, with a hole for each target", () => {
    const { effects } = setup();
    effects.ping(["low", "right", "left"], "p1", { type: "spotlight", color: [9, 8, 7] });
    const { last } = run(effects, 5000, 5400);
    expect(veilOf(last)).toEqual([{ args: [0, 0, 600, 800], alpha: DIM }]);
    // 4 CSS pixels outside of the shape, at a scale of 2
    expect(holesOf(last).sort()).toEqual([[18, 8], [3, 88], [78, 8]]);
    // each is cut out of the page by itself, so two that overlap are open where they do
    expect(last.filter(({ name }) => name === "clip").map(({ args }) => args)).toEqual([["evenodd"], ["evenodd"], ["evenodd"]]);
    expect(last.filter(({ name }) => name === "rect").map(({ args }) => args)).toEqual(Array(3).fill([0, 0, 600, 800]));
    const [first] = last.filter(({ name }) => name === "clip" || name === "fillRect");
    expect(first!.name).toBe("clip");
    // no hole is darkened, and each has a border in its colour
    expect(last.filter(({ name }) => name === "fill").map(({ fill }) => alphaOf(fill))).toEqual([0, 0, 0]);
    expect(last.filter(({ name }) => name === "stroke").map(({ stroke }) => stroke)).toEqual(Array(3).fill("rgba(9,8,7,1)"));
  });

  it("gets dark slowly, never twice, and stays so for one that comes while it is", () => {
    const { effects } = setup();
    effects.ping("left", "p1", { type: "spotlight", duration: 600 });
    const { alphas } = run(effects, 5000, 5400);
    expect(alphas[0]).toBe(0);
    for (const [i, alpha] of alphas.slice(1).entries()) {
      expect(alpha).toBeGreaterThanOrEqual(alphas[i]!);
      expect(alpha - alphas[i]!).toBeLessThan(0.04);
      expect(alpha).toBeLessThanOrEqual(DIM);
    }
    expect(alphas.at(-1)).toBe(DIM);
    vi.advanceTimersByTime(400);
    effects.ping("low", "p1", { type: "spotlight", duration: 600 });
    // over the end of the first one
    const both = run(effects, 5416, 5990);
    expect(new Set(both.alphas)).toEqual(new Set([DIM]));
    expect(holesOf(both.last)).toEqual([[3, 88]]);
  });

  it("opens a hole slowly in a page that is dark, and closes one slowly while others are there", () => {
    const { effects } = setup();
    effects.ping("left", "p1", { type: "spotlight", duration: 600 });
    run(effects, 5000, 5400);
    vi.advanceTimersByTime(400);
    effects.ping("low", "p1", { type: "spotlight", duration: 2000 });
    const shadeOf = (x: number, { last }: { readonly last: Calls }): number | undefined => {
      const at = last.findIndex(({ name, args }) => name === "roundRect" && args[0] === x);
      return at < 0 ? undefined : alphaOf(last.slice(at).find(({ name }) => name === "fill")!.fill);
    };
    const opening = [run(effects, 5410, 5410), run(effects, 5500, 5500), run(effects, 5590, 5590)];
    const [a, b, c] = opening.map((frame) => shadeOf(3, frame)!) as [number, number, number];
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
    expect(opening.map((frame) => shadeOf(18, frame))).toEqual([0, 0, 0]);
    // the first target is over at 5600
    const closing = [run(effects, 5640, 5640), run(effects, 5700, 5700)].map((frame) => shadeOf(18, frame)!) as [number, number];
    expect(closing[0]).toBeGreaterThan(0);
    expect(closing[1]).toBeGreaterThan(closing[0]);
    expect(shadeOf(18, run(effects, 5716, 6000))).toBeUndefined();
  });

  it("gets light again slowly after its last target, which is seen until then, and ends", () => {
    const { effects } = setup();
    effects.ping("left", "p1", { type: "spotlight", duration: 600 });
    run(effects, 5000, 5599);
    expect(effects.getActive("p1")).toHaveLength(1);
    vi.advanceTimersByTime(600);
    expect(effects.getActive("p1")).toHaveLength(0);
    const tail = run(effects, 5608, 5700);
    expect(tail.isRunning).toBe(true);
    expect(holesOf(tail.last)).toEqual([[18, 8]]);
    expect(tail.last.filter(({ name }) => name === "fill").map(({ fill }) => alphaOf(fill))).toEqual([0]);
    const { alphas, isRunning, last } = run(effects, 5716, 6000);
    expect(alphas).toEqual([...alphas].sort((a, b) => b - a));
    expect(alphas[0]).toBeGreaterThan(0.1);
    expect(alphas.at(-1)).toBe(0);
    expect(isRunning).toBe(false);
    expect(last).toEqual([]);
  });

  it("goes with the shape: one that is removed leaves no hole for ever", () => {
    const { doc, effects } = setup();
    effects.ping("left", "p1", { type: "spotlight", duration: 10_000 });
    run(effects, 5000, 5400);
    doc.transact("Remove", (tx) => tx.remove("left"));
    expect(run(effects, 5416, 5800).isRunning).toBe(false);
  });
});
