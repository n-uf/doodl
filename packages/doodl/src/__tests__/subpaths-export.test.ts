/** `@n-uf/doodl/export`: the SVG text in plain Node, and the picture on a canvas that notes what is done to it. */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseShape, ShapeRenderContext, TextMeasurer } from "../contracts";
import { toCanvasBlob, toSVG } from "../entries/export";
import { createDocument, createSchema, defineShape, extendBehavior } from "../entries/index";
import { createRect, rectShape } from "../entries/shapes";
import { SVG_PAINT } from "../shapes/common/built-in";

interface TileShape extends BaseShape<"tile"> {
  readonly x: number;
  readonly y: number;
}
const seen: ShapeRenderContext[] = [];
/** 10 by 10, or as wide as its text. */
const tileShape = defineShape<"tile", TileShape>({
  type: "tile",
  getOBB: ({ x, y }) => ({ cx: x + 5, cy: y + 5, width: 10, height: 10, rotation: 0 }),
  getAABB: ({ x, y, text }, measure) => ({ x, y, width: text ? (measure?.measureWidth(text, "10px serif") ?? 99) : 10, height: 10 }),
  hitTest: () => ({ hit: false }),
  applyTransform: (shape) => shape,
  render: (ctx, { id }, renderCtx) => {
    seen.push(renderCtx);
    ctx.fillText(id, 0, 0);
  },
  toSVG: ({ id, x, y, text }, { uniqueId, measure }) =>
    `<g id="${uniqueId("clip")}" data-id="${id}"${text ? ` data-width="${measure?.measureWidth(text, "") ?? "?"}"` : ""}><rect x="${x}" y="${y}"/></g>`,
  validate: (raw): raw is TileShape => typeof (raw as TileShape).x === "number",
});
/** Has no `toSVG`. */
const ghostShape = defineShape<"ghost", BaseShape<"ghost">>({
  ...(tileShape as object),
  type: "ghost",
  getAABB: () => ({ x: -500, y: -500, width: 1, height: 1 }),
  toSVG: undefined,
} as never);
const schema = createSchema([tileShape, ghostShape]);

const tile = (id: string, x: number, y: number, fields: Partial<TileShape> = {}): TileShape => ({ id, type: "tile", style: {}, x, y, ...fields });
const ghost: BaseShape<"ghost"> = { id: "ghost", type: "ghost", style: {} };
const idsIn = (svg: string): string[] => [...svg.matchAll(/data-id="(\w+)"/g)].map(([, id]) => id!);
const measure: TextMeasurer = { measureWidth: (text) => text.length * 7 };

afterEach(() => {
  vi.unstubAllGlobals();
  seen.length = 0;
});

describe("toSVG", () => {
  it("is a file of the shapes, as tight as they are, where there is no page", () => {
    expect(typeof document).toBe("undefined");
    expect(toSVG([tile("a", 5, 6), tile("b", 25, 8)], schema)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="12" viewBox="5 6 30 12">` +
        `<g id="clip-1" data-id="a"><rect x="5" y="6"/></g><g id="clip-2" data-id="b"><rect x="25" y="8"/></g></svg>`
    );
  });

  it("is the same text each time", () => {
    const shapes = [tile("a", 0, 0), tile("b", 1, 1)];
    expect(toSVG(shapes, schema)).toBe(toSVG(shapes, schema));
  });

  it("has a padding and a background, which cannot break out of its attribute", () => {
    expect(toSVG([tile("a", 5, 6)], schema, { padding: 2, backgroundColor: `"/><script>&'` })).toContain(
      `width="14" height="14" viewBox="3 4 14 14"><rect x="3" y="4" width="14" height="14" fill="&quot;/&gt;&lt;script&gt;&amp;&#39;"/><g`
    );
  });

  it("goes by paint tier, and leaves out what is hidden, unknown or has no SVG, from the bounds too", () => {
    const shapes = [
      tile("top", 0, 0, { behavior: "transient" }),
      tile("one", 10, 0),
      tile("away", 900, 900, { hidden: true }),
      tile("low", 20, 0, { behavior: extendBehavior("interactive", { zOrder: 1 }) }),
      ghost,
      { ...tile("alien", 800, 800), type: "alien" as "tile" },
      tile("two", 30, 0),
    ];
    const svg = toSVG(shapes, schema);
    expect(idsIn(svg)).toEqual(["low", "one", "two", "top"]);
    expect(svg).toContain(`viewBox="0 0 40 10"`);
  });

  it("writes a built-in shape by what it paints, and a copy of one as the copy says", () => {
    const rect = createRect({ x: 0, y: 0, width: 10, height: 10, style: { fill: "#f00", stroke: "none" } });
    const own = { ...rectShape, type: "own" as const };
    const defs = [rectShape, own, { ...own, type: "silent" as const, toSVG: undefined }, { ...own, type: "loud" as const, toSVG: () => "<b/>" }];
    const written = (type: string): string => toSVG([{ ...rect, type }] as never, createSchema(defs as never)).replace(/^<svg[^>]*>|<\/svg>$/g, "");
    expect(written("rect")).toBe(`<path fill="#f00" fill-opacity="1" d="M0 0L10 0L10 10L0 10Z"/>`);
    expect([written("own"), written("silent"), written("loud")]).toEqual([written("rect"), "", "<b/>"]);
  });

  it("gives a renderer a canvas whose `restore` puts the font, the alignment and the baseline back", () => {
    const read = ({ font, textAlign, textBaseline }: CanvasRenderingContext2D): string[] => [font, textAlign, textBaseline];
    const states: string[][] = [];
    const render = (ctx: CanvasRenderingContext2D): void => {
      states.push(read(ctx));
      ctx.save();
      Object.assign(ctx, { font: "normal bold 20px serif", textAlign: "left", textBaseline: "middle" });
      ctx.save();
      Object.assign(ctx, { font: "italic normal 8px Arial", textAlign: "right", textBaseline: "top" });
      ctx.restore();
      states.push(read(ctx));
      ctx.fillText("a", 1, 2);
      ctx.restore();
      states.push(read(ctx));
    };
    const letters = { ...rectShape, type: "letters" as const, [SVG_PAINT]: render };
    const shape = { ...createRect({ x: 0, y: 0, width: 10, height: 10 }), type: "letters" };
    const svg = toSVG([shape] as never, createSchema([letters] as never));
    // (what a canvas has before anybody sets it)
    const initial = ["10px sans-serif", "start", "alphabetic"];
    expect(states).toEqual([initial, ["normal bold 20px serif", "left", "middle"], initial]);
    expect(svg).toContain(`font-family="serif" font-size="20" font-weight="bold" font-style="normal" text-anchor="start"`);
  });

  it("measures text with what it is given", () => {
    const svg = toSVG([tile("a", 0, 0, { text: "four" })], schema, { measure });
    expect(svg).toContain(`data-width="28"`);
    expect(svg).toContain(`viewBox="0 0 28 10"`);
  });

  it("shows a page of a document: its whole size, the active one if none is named", () => {
    const doc = createDocument({
      schema,
      pages: [
        { id: "p1", size: { width: 200, height: 100 }, shapes: [tile("a", 5, 5)] },
        { id: "p2", shapes: [tile("b", 50, 50)] },
        { id: "p3" },
      ],
    });
    expect(toSVG({ doc }, schema)).toContain(`viewBox="0 0 200 100"><g id="clip-1" data-id="a">`);
    expect(toSVG({ doc }, schema, { bounds: { x: 1, y: 2, width: 3, height: 4 }, padding: 1 })).toContain(`viewBox="0 1 5 6"`);
    expect(toSVG({ doc, pageId: "p2" }, schema)).toContain(`viewBox="50 50 10 10"`);
    expect(toSVG({ doc, pageId: "p3" }, schema)).toBe(`<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" viewBox="0 0 0 0"></svg>`);
    doc.setActivePage("p2");
    expect(idsIn(toSVG({ doc }, schema))).toEqual(["b"]);
  });
});

/** A canvas whose context notes its calls; `getContext` can refuse. */
function createCanvasClass(kind: "offscreen" | "page", { hasContext = true, blob = true } = {}) {
  const create = () => {
    const calls: unknown[][] = [];
    const note =
      (name: string) =>
      (...args: unknown[]): void =>
        void calls.push([name, ...args]);
    const ctx = {
      font: "10px sans-serif",
      fillStyle: "#000",
      save: () => undefined,
      restore: () => undefined,
      fillText: note("fillText"),
      setTransform: note("setTransform"),
      fillRect: (...args: unknown[]) => calls.push(["fillRect", ctx.fillStyle, ...args]),
      measureText: (text: string) => ({ width: text.length * parseInt(ctx.font, 10) }),
    };
    const canvas = { width: 300, height: 150, calls, ctx, encoded: [] as unknown[], getContext: () => (hasContext ? ctx : null) };
    const encode = (type: string, quality?: number): Blob => {
      canvas.encoded = [type, quality];
      return new Blob([kind], { type });
    };
    return Object.assign(
      canvas,
      kind === "offscreen"
        ? { convertToBlob: ({ type, quality }: { type: string; quality?: number }) => Promise.resolve(encode(type, quality)) }
        : { toBlob: (done: (result: Blob | null) => void, type: string, quality?: number) => done(blob ? encode(type, quality) : null) }
    );
  };
  const made: ReturnType<typeof create>[] = [];
  // (`new` gives the object that its function returns)
  const Canvas = function () {
    const canvas = create();
    made.push(canvas);
    return canvas;
  } as unknown as new () => object;
  return { Canvas, made };
}

describe("toCanvasBlob", () => {
  it("paints the shapes at a scale, on a canvas as large as they are", async () => {
    const { Canvas, made } = createCanvasClass("offscreen");
    vi.stubGlobal("OffscreenCanvas", Canvas);
    const markupRenderer = vi.fn();
    const blob = await toCanvasBlob([tile("a", 5, 6), tile("b", 25, 8), tile("c", 0, 0, { hidden: true })], schema, { scale: 1.1, padding: 1, markupRenderer });
    expect([await blob.text(), blob.type]).toEqual(["offscreen", "image/png"]);
    // 32 by 14 page units: 35.2 by 15.4
    expect(made).toMatchObject([{ width: 36, height: 16, encoded: ["image/png", undefined] }]);
    expect(made[0]!.calls).toEqual([["setTransform", 1.1, 0, 0, 1.1, -4 * 1.1, -5 * 1.1], ["fillText", "a", 0, 0], ["fillText", "b", 0, 0]]);
    expect(seen).toMatchObject([{ scale: 1.1, markupRenderer }, { scale: 1.1 }]);
  });

  it("makes no pixel of what is only rounding, and at least one", async () => {
    const { Canvas, made } = createCanvasClass("offscreen");
    vi.stubGlobal("OffscreenCanvas", Canvas);
    expect(110 * 1.1).toBeGreaterThan(121);
    await toCanvasBlob([], schema, { scale: 1.1, bounds: { x: 0, y: 0, width: 110, height: 0 } });
    expect(made[0]).toMatchObject({ width: 121, height: 1 });
  });

  it("measures text on the canvas it paints on, and leaves the font as it was", async () => {
    const { Canvas, made } = createCanvasClass("offscreen");
    vi.stubGlobal("OffscreenCanvas", Canvas);
    await toCanvasBlob([tile("a", 0, 0, { text: "four" })], schema);
    expect(made[0]).toMatchObject({ width: 40, ctx: { font: "10px sans-serif" } });
    expect(seen[0]!.measure!.measureWidth("four", "20px serif")).toBe(80);
    await toCanvasBlob([tile("a", 0, 0, { text: "four" })], schema, { measure });
    expect(made[1]!.width).toBe(28);
    expect(seen[1]!.measure).toBe(measure);
  });

  it("writes the type and quality that is asked for, a JPEG on white", async () => {
    const { Canvas, made } = createCanvasClass("offscreen");
    vi.stubGlobal("OffscreenCanvas", Canvas);
    const shapes = [tile("a", 0, 0)];
    await toCanvasBlob(shapes, schema, { type: "image/webp", quality: 0.8 });
    await toCanvasBlob(shapes, schema, { type: "image/jpeg", quality: 0.5 });
    await toCanvasBlob(shapes, schema, { type: "image/jpeg", backgroundColor: "red" });
    expect(made.map(({ encoded }) => encoded)).toEqual([["image/webp", 0.8], ["image/jpeg", 0.5], ["image/jpeg", undefined]]);
    expect(made.map(({ calls }) => calls[0])).toEqual([["setTransform", 1, 0, 0, 1, -0, -0], ["fillRect", "#fff", 0, 0, 10, 10], ["fillRect", "red", 0, 0, 10, 10]]);
  });

  it("takes the page's canvas where there is no other one, or that one has no 2D", async () => {
    const page = createCanvasClass("page");
    vi.stubGlobal("document", { createElement: (tag: string) => tag === "canvas" && new page.Canvas() });
    expect(await (await toCanvasBlob([tile("a", 0, 0)], schema, { quality: 1 })).text()).toBe("page");
    expect(page.made[0]).toMatchObject({ width: 10, height: 10, encoded: ["image/png", 1] });
    vi.stubGlobal("OffscreenCanvas", createCanvasClass("offscreen", { hasContext: false }).Canvas);
    expect(await (await toCanvasBlob([tile("a", 0, 0)], schema)).text()).toBe("page");
  });

  it("rejects, and never throws, where there is no canvas or no picture", async () => {
    await expect(toCanvasBlob([tile("a", 0, 0)], schema)).rejects.toThrow(/needs a canvas/);
    vi.stubGlobal("document", { createElement: () => new (createCanvasClass("page", { blob: false }).Canvas)() });
    await expect(toCanvasBlob([tile("a", 0, 0)], schema)).rejects.toThrow(/too large/);
  });
});
