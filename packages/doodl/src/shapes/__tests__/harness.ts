/** What the shapes' tests share: a canvas that writes down what is painted on it, one of each shape, and a tool's context. */
import * as fc from "fast-check";
import type {
  BaseShape,
  DrawModifiers,
  EllipseShape,
  EphemeralEntry,
  FreehandShape,
  LineShape,
  Point,
  PolygonShape,
  RectShape,
  ShapeId,
  ShapeStyle,
  TextMarkupShape,
  TextMeasurer,
  TextShape,
  ToolContext,
  ToolPointerEvent,
} from "../../contracts";
import { createDocument } from "../../kernel/document";
import { createSchema } from "../../kernel/schema";
import { createEllipse } from "../ellipse";
import { createFreehand } from "../freehand";
import { createLine } from "../line";
import { createPolygon } from "../polygon";
import { standardShapes } from "../presets/standard-shapes";
import { standardTools } from "../presets/standard-tools";
import { createRect } from "../rect";
import { createText } from "../text";
import { createTextMarkup } from "../text-markup";

export type StandardShape = RectShape | EllipseShape | LineShape | FreehandShape | PolygonShape | TextShape | TextMarkupShape;

export const NO_KEYS: DrawModifiers = { shift: false, ctrl: false, alt: false };

/** Every letter is half as wide as the font is high. */
export const halfWide: TextMeasurer = { measureWidth: (text, font) => [...text].length * Number(/([\d.]+)px/.exec(font)![1]) * 0.5 };

// =============================================================================
// CANVAS
// =============================================================================

/** One `fill`, `stroke`, `fillText` or `strokeText`, with what the canvas was set to. */
export interface Painted {
  readonly op: string;
  readonly text?: string;
  /** Where the letters are, or the outline's points: each part of it a list, curves in short pieces. Turned with the canvas. */
  readonly parts: readonly (readonly Point[])[];
  readonly state: Readonly<Record<string, unknown>> & { readonly dash: readonly number[] };
}

type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

const STEPS = 16;

/** The paths of `Path2D`, for a test that puts it on the page. */
export class FakePath {
  parts: Point[][] = [];
  add(x: number, y: number): void {
    this.parts.at(-1)?.push({ x, y });
  }
  moveTo(x: number, y: number): void {
    this.parts.push([{ x, y }]);
  }
  lineTo(x: number, y: number): void {
    this.add(x, y);
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    const from = this.parts.at(-1)!.at(-1)!;
    for (let i = 1; i <= STEPS; i++) {
      const t = i / STEPS;
      this.add((1 - t) ** 2 * from.x + 2 * t * (1 - t) * cx + t * t * x, (1 - t) ** 2 * from.y + 2 * t * (1 - t) * cy + t * t * y);
    }
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, _turn: number, start: number, end: number): void {
    for (let i = 0; i <= STEPS; i++) {
      const angle = start + ((end - start) * i) / STEPS;
      this.add(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
    }
  }
  closePath(): void {
    this.add(this.parts.at(-1)![0]!.x, this.parts.at(-1)![0]!.y);
  }
}

export function fakeCanvas(): { readonly ctx: CanvasRenderingContext2D; readonly painted: Painted[]; readonly depth: () => number } {
  const painted: Painted[] = [];
  const stack: { readonly state: Record<string, unknown>; readonly matrix: Matrix }[] = [];
  let state: Record<string, unknown> = { dash: [] };
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  let path = new FakePath();
  const place = ({ x, y }: Point): Point => ({ x: matrix[0] * x + matrix[2] * y + matrix[4], y: matrix[1] * x + matrix[3] * y + matrix[5] });
  const note = (op: string, parts: readonly (readonly Point[])[], text?: string): void =>
    void painted.push({ op, text, parts: parts.map((part) => part.map(place)), state: { ...state } as Painted["state"] });
  const methods: Record<string, unknown> = {
    save: () => stack.push({ state: { ...state }, matrix }),
    restore() {
      ({ state, matrix } = stack.pop()!);
    },
    translate(x: number, y: number) {
      const [a, b, c, d] = matrix;
      const { x: e, y: f } = place({ x, y });
      matrix = [a, b, c, d, e, f];
    },
    rotate(angle: number) {
      const [a, b, c, d, e, f] = matrix;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      matrix = [a * cos + c * sin, b * cos + d * sin, c * cos - a * sin, d * cos - b * sin, e, f];
    },
    setLineDash(dash: readonly number[]) {
      state.dash = dash;
    },
    beginPath() {
      path = new FakePath();
    },
    fill: (own?: FakePath) => note("fill", (own ?? path).parts),
    stroke: () => note("stroke", path.parts),
    fillText: (text: string, x: number, y: number, ...rest: unknown[]) => {
      if (rest.length) throw new Error("text must not be squeezed");
      note("fillText", [[{ x, y }]], text);
    },
    strokeText: (text: string, x: number, y: number) => note("strokeText", [[{ x, y }]], text),
  };
  const ctx = new Proxy(methods, {
    get: (_, name: string) =>
      name in methods ? methods[name] : name in FakePath.prototype ? (...values: number[]) => (path as unknown as Record<string, (...v: number[]) => void>)[name]!(...values) : state[name],
    has: (_, name) => name in methods || name in FakePath.prototype,
    set(_, name: string, value) {
      state[name] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, painted, depth: () => stack.length };
}

export const schema = createSchema(standardShapes);

/** What a shape paints, through the schema. */
export function paintedBy(shape: StandardShape, options: Parameters<typeof schema.render>[2] = {}): readonly Painted[] {
  const { ctx, painted, depth } = fakeCanvas();
  schema.render(ctx, [shape], options);
  if (depth() !== 0) throw new Error("the canvas is not left as it was");
  return painted;
}

/** How often an outline goes around a point: a canvas fills where this is not 0. */
export function turnsAround(parts: Painted["parts"], { x, y }: Point): number {
  let turns = 0;
  for (const part of parts) {
    part.forEach((b, i) => {
      const a = part.at(i - 1)!;
      if (a.y <= y !== b.y <= y && a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x) > x) turns += b.y > a.y ? 1 : -1;
    });
  }
  return turns;
}

// =============================================================================
// ANY SHAPE
// =============================================================================

const STYLE: ShapeStyle = { fill: "#fdd835", stroke: "#1e88e5", strokeWidth: 2 };

/** One of each type, about 60 by 40. */
export const oneOfEach = (style: ShapeStyle = STYLE): readonly StandardShape[] => [
  createRect({ x: 10, y: 20, width: 60, height: 40, style }),
  createEllipse({ cx: 40, cy: 40, rx: 30, ry: 20, style }),
  createLine({ start: { x: 10, y: 20 }, end: { x: 70, y: 60 }, control: { x: 60, y: 10 }, endHead: "arrow", style }),
  createFreehand({ points: [{ x: 10, y: 20 }, { x: 40, y: 60 }, { x: 70, y: 20 }], closed: true, style }),
  createPolygon({ points: [{ x: 10, y: 20 }, { x: 70, y: 30 }, { x: 40, y: 60 }], style }),
  createText({ text: "two words\nand more", x: 10, y: 20, fontSize: 16, fontFamily: "Arial", box: { fill: "#fff", padding: 4 }, style }),
  createTextMarkup({ kind: "highlight", text: "marked", rects: [{ x: 10, y: 20, width: 60, height: 14 }, { x: 10, y: 38, width: 30, height: 14 }], style }),
];

/** In steps of an eighth: two points are one, or are apart by more than rounding. */
const anyCoordinate = fc.integer({ min: -4000, max: 4000 }).map((eighths) => eighths / 8);
const anySize = fc.double({ min: 1, max: 300, noNaN: true });
export const anyAngle = fc.double({ min: -Math.PI, max: Math.PI, noNaN: true, minExcluded: true });
export const anyPoint: fc.Arbitrary<Point> = fc.record({ x: anyCoordinate, y: anyCoordinate });
const anyColor = fc.constantFrom("#123456", "none", undefined);
export const anyStyle: fc.Arbitrary<ShapeStyle> = fc.record(
  {
    fill: anyColor,
    stroke: anyColor,
    strokeWidth: fc.double({ min: 0, max: 20, noNaN: true }),
    strokeAlign: fc.constantFrom("center" as const, "outside" as const, "inside" as const),
    strokeLineJoin: fc.constantFrom("miter" as const, "round" as const, "bevel" as const),
    cornerRadius: fc.double({ min: 0, max: 40, noNaN: true }),
  },
  { requiredKeys: [] }
);
const anyRotation = fc.option(anyAngle, { nil: undefined });
const style = anyStyle;

export const anyOfType = {
  rect: fc.record({ x: anyCoordinate, y: anyCoordinate, width: anySize, height: anySize, rotation: anyRotation, style }).map(createRect),
  ellipse: fc.record({ cx: anyCoordinate, cy: anyCoordinate, rx: anySize, ry: anySize, rotation: anyRotation, style }).map(createEllipse),
  line: fc
    .record({
      start: anyPoint,
      end: anyPoint,
      control: fc.option(anyPoint, { nil: undefined }),
      startHead: fc.constantFrom("none" as const, "arrow" as const),
      endHead: fc.constantFrom("none" as const, "arrow" as const),
      style,
    })
    .map(createLine),
  freehand: fc
    .record({
      ink: fc.array(fc.tuple(anyPoint, fc.integer({ min: 0, max: 100 })), { minLength: 1, maxLength: 12 }),
      isPen: fc.boolean(),
      closed: fc.boolean(),
      pathMode: fc.constantFrom("smooth" as const, "linear" as const, undefined),
      style,
    })
    .map(({ ink, isPen, ...rest }) =>
      createFreehand({ ...rest, points: ink.map(([point]) => point), ...(isPen && { pressures: ink.map(([, pressure]) => pressure / 100) }) })
    ),
  polygon: fc.record({ points: fc.array(anyPoint, { minLength: 3, maxLength: 9 }), style }).map(createPolygon),
  text: fc
    .record({
      text: fc.string({ maxLength: 40 }).map((text) => text.replaceAll("~", "\n")),
      x: anyCoordinate,
      y: anyCoordinate,
      fontSize: fc.double({ min: 4, max: 60, noNaN: true }),
      fontFamily: fc.constantFrom("Arial", "monospace"),
      textAlign: fc.constantFrom("left" as const, "center" as const, "right" as const, undefined),
      textBaseline: fc.constantFrom("top" as const, "middle" as const, "bottom" as const, undefined),
      maxWidth: fc.option(fc.double({ min: 10, max: 300, noNaN: true }), { nil: undefined }),
      rotation: anyRotation,
      box: fc.option(fc.record({ fill: fc.constant("#fff"), padding: fc.integer({ min: 0, max: 20 }), stroke: fc.constant("#000") }), { nil: undefined }),
      style,
    })
    .map(createText),
  "text-markup": fc
    .record({
      kind: fc.constantFrom("highlight" as const, "underline" as const, "strikeout" as const, "squiggly" as const),
      text: fc.string(),
      rects: fc.array(fc.record({ x: anyCoordinate, y: anyCoordinate, width: anySize, height: fc.double({ min: 21, max: 60, noNaN: true }) }), { minLength: 1, maxLength: 4 }),
      style,
    })
    .map(createTextMarkup),
} satisfies { [TType in StandardShape["type"]]: fc.Arbitrary<Extract<StandardShape, BaseShape<TType>>> };

export const TYPES = Object.keys(anyOfType) as StandardShape["type"][];
export const anyShape = (type: StandardShape["type"]): fc.Arbitrary<StandardShape> => anyOfType[type];

// =============================================================================
// TOOLS
// =============================================================================

export const press = (x: number, y: number, more: Partial<ToolPointerEvent> = {}): ToolPointerEvent => ({
  point: { x, y },
  coalesced: [],
  pressure: 0.5,
  pointerType: "mouse",
  modifiers: NO_KEYS,
  clickCount: 1,
  ...more,
});

/** A tool on a page of a real document, in a view that keeps what it is shown. */
export function toolOn(id: string, shapes: readonly StandardShape[] = [], more: Partial<ToolContext> = {}) {
  const doc = createDocument({ schema, tools: standardTools, tool: id, pages: [{ id: "main", shapes }] });
  const previews: (Pick<EphemeralEntry, "kind" | "shapes" | "hidesIds"> | null)[] = [];
  const edited: (ShapeId | Point)[] = [];
  const changes: string[] = [];
  doc.on("change", ({ label, origin }) => changes.push(`${origin}: ${label}`));
  const tool = doc.tools.find((one) => one.id === id)!;
  const ctx: ToolContext = {
    doc: doc as unknown as ToolContext["doc"],
    pageId: "main",
    pageSize: null,
    scale: 1,
    measure: halfWide,
    style: { ...doc.getSnapshot().style, ...tool.styleOverride },
    textStyle: doc.getSnapshot().textStyle,
    preview: (entry) => void previews.push(entry),
    // (as a view does it, without the edges of the page)
    commit(shape, label = "Add") {
      const add = doc.transact(
        label,
        (tx) => {
          tx.add("main", shape as StandardShape);
          if (tool.adjustsSelection) tx.select([shape.id]);
        },
        { origin: "user" }
      );
      return add !== null;
    },
    editText: (target) => void edited.push(target),
    emitShapeClick: () => undefined,
    ...more,
  };
  return { doc, ctx, previews, edited, changes, shapes: () => doc.getPageSnapshot("main"), begin: (event: ToolPointerEvent) => tool.begin!(ctx, event)! };
}
