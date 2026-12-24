/** What the view's tests share: shapes of their own, a canvas that writes down what is painted, frames and pointers by hand. */
import { vi } from "vitest";
import type { BaseShape, DocumentOptions, DoodlDocument, HandleDef, OrientedBox, PageViewOptions, Point, ShapeDef, ToolDef } from "../../contracts";
import { RECT_CURSOR } from "../../kernel/cursors";
import { defineShape } from "../../kernel/define";
import { createDocument } from "../../kernel/document";
import { getBoxBounds, isPointInBox, normalizeAngle, rotatePoint } from "../../kernel/geometry";
import { createSchema } from "../../kernel/schema";
import { mountView } from "../mount-view";
import { selectTool } from "../select-tool";

// =============================================================================
// SHAPES
// =============================================================================

export interface PlateShape extends BaseShape<"plate"> {
  readonly box: OrientedBox;
}
export interface WireShape extends BaseShape<"wire"> {
  readonly points: readonly Point[];
}
export type TestShape = PlateShape | WireShape;

const moveBox = (box: OrientedBox, dx: number, dy: number): OrientedBox => ({ ...box, cx: box.cx + dx, cy: box.cy + dy });

/** A box that can be turned. It refuses what would make it slanted, inside out or not a number. */
export const plateShape: ShapeDef<"plate", PlateShape> = defineShape<"plate", PlateShape>({
  type: "plate",
  capabilities: { editModes: ["text"] },
  getOBB: ({ box }) => box,
  getAABB: ({ box }) => getBoxBounds(box),
  hitTest: ({ box }, point, tolerance) => ({ hit: isPointInBox(point, box, tolerance) }),
  applyTransform(shape, op) {
    const { box } = shape;
    let next: OrientedBox;
    if (op.kind === "translate") next = moveBox(box, op.dx, op.dy);
    else if (op.kind === "resizeOBB") next = op.box;
    else if (op.kind === "rotate") {
      const middle = rotatePoint({ x: box.cx, y: box.cy }, op.origin, op.deltaRad);
      next = { ...box, cx: middle.x, cy: middle.y, rotation: normalizeAngle(box.rotation + op.deltaRad) };
    } else {
      const { origin, sx, sy } = op;
      if (box.rotation !== 0 && sx !== sy) throw new Error("a turned box would be slanted");
      next = { ...box, cx: origin.x + (box.cx - origin.x) * sx, cy: origin.y + (box.cy - origin.y) * sy, width: box.width * sx, height: box.height * sy };
    }
    if (!Object.values(next).every(Number.isFinite) || next.width < 0 || next.height < 0) throw new Error(`no box: ${JSON.stringify(next)}`);
    return { ...shape, box: next };
  },
  render: (ctx, shape) => ctx.fillText(shape.id, shape.box.cx, shape.box.cy),
  validate: (raw): raw is PlateShape => typeof (raw as PlateShape).box === "object",
});

const handle = (index: number, point: Point, kind: HandleDef["kind"]): HandleDef => ({ id: `${kind}-${index}`, point, kind, cursor: "crosshair" });

/** A line through points. It has no box, and a double click opens its vertices when it has more than two. */
export const wireShape: ShapeDef<"wire", WireShape> = defineShape<"wire", WireShape>({
  type: "wire",
  capabilities: { boxHandles: false, editModes: ["vertex"] },
  getOBB(shape) {
    const { x, y, width, height } = wireShape.getAABB(shape);
    return { cx: x + width / 2, cy: y + height / 2, width, height, rotation: 0 };
  },
  getAABB({ points }) {
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  },
  hitTest: ({ points }, point, tolerance) => ({
    hit: points.slice(1).some((to, i) => {
      const from = points[i]!;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const along = Math.min(Math.max(((point.x - from.x) * (to.x - from.x) + (point.y - from.y) * (to.y - from.y)) / length ** 2, 0), 1);
      return Math.hypot(from.x + (to.x - from.x) * along - point.x, from.y + (to.y - from.y) * along - point.y) <= tolerance;
    }),
  }),
  applyTransform: (shape, op) => ({
    ...shape,
    points: shape.points.map((point) =>
      op.kind === "translate"
        ? { x: point.x + op.dx, y: point.y + op.dy }
        : op.kind === "rotate"
          ? rotatePoint(point, op.origin, op.deltaRad)
          : op.kind === "scale"
            ? { x: op.origin.x + (point.x - op.origin.x) * op.sx, y: op.origin.y + (point.y - op.origin.y) * op.sy }
            : point
    ),
  }),
  render: (ctx, shape) => ctx.fillText(shape.id, 0, 0),
  getHandles: ({ points }, mode) =>
    points.flatMap((point, i) =>
      mode === "vertex" || i === 0 || i === points.length - 1 ? [handle(i, point, "vertex")] : []
    ),
  applyHandle: (shape, id, point) => ({ ...shape, points: shape.points.map((old, i) => (id === `vertex-${i}` ? point : old)) }),
  deleteHandle: (shape, id) => (shape.points.length > 3 ? { ...shape, points: shape.points.filter((_, i) => id !== `vertex-${i}`) } : null),
  validate: (raw): raw is WireShape => Array.isArray((raw as WireShape).points),
});

export const schema = createSchema([plateShape, wireShape]);

/** A box by its top left corner, as it is before it is turned. */
export const plate = (id: string, x: number, y: number, width: number, height: number, fields: Partial<PlateShape> & { rotation?: number } = {}): PlateShape => {
  const { rotation = 0, ...rest } = fields;
  return { id, type: "plate", style: {}, box: { cx: x + width / 2, cy: y + height / 2, width, height, rotation }, ...rest };
};
export const wire = (id: string, ...points: readonly (readonly [number, number])[]): WireShape => ({
  id,
  type: "wire",
  style: {},
  points: points.map(([x, y]) => ({ x, y })),
});

/** Draws a plate from the press to the release. */
export const plateTool: ToolDef<"plate"> = {
  id: "plate",
  label: "Plate",
  cursor: RECT_CURSOR,
  shapeType: "plate",
  begin(ctx, { point: from }) {
    const shapeTo = (to: Point): PlateShape => ({
      ...plate("drawn", Math.min(from.x, to.x), Math.min(from.y, to.y), Math.abs(to.x - from.x), Math.abs(to.y - from.y)),
      style: ctx.style,
    });
    return {
      move: ({ point }) => ctx.preview({ kind: "draw", shapes: [shapeTo(point)] }),
      up({ point }) {
        ctx.commit(shapeTo(point), "Draw");
        return "done";
      },
      cancel: () => ctx.preview(null),
    };
  },
};

// =============================================================================
// CANVAS
// =============================================================================

export interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
  /** The scale and the offset the canvas was set to by `setTransform`. */
  readonly transform: readonly number[];
}

const recorders = new WeakMap<object, Call[]>();

function createContext(canvas: object): CanvasRenderingContext2D {
  const calls: Call[] = [];
  recorders.set(canvas, calls);
  let transform: readonly number[] = [1, 0, 0, 1, 0, 0];
  const props: Record<string, unknown> = { canvas };
  return new Proxy(props, {
    get(target, name: string) {
      if (name in target) return target[name];
      // Each letter is half as wide as the font is high.
      if (name === "measureText") return (text: string) => ({ width: (text.length * Number(/([\d.]+)px/.exec(String(target.font))?.[1] ?? 20)) / 2 });
      // (a shape knows an SVG's canvas by this one, which a real canvas has not)
      if (name === "write") return undefined;
      return (...args: unknown[]) => {
        if (name === "setTransform") transform = args as number[];
        calls.push({ name, args, transform });
      };
    },
    set(target, name: string, value) {
      target[name] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

export const callsOn = (canvas: object): Call[] => recorders.get(canvas) ?? [];
/** The ids of the shapes that were painted, in their order, since the last call of it. */
export function takePainted(canvas: object): string[] {
  const calls = callsOn(canvas);
  return calls.splice(0).flatMap(({ name, args }) => (name === "fillText" ? [args[0] as string] : []));
}

let frames = new Map<number, () => void>();
let lastFrame = 0;
export const pendingFrames = (): number => frames.size;
export function runFrame(): void {
  const due = [...frames.values()];
  frames = new Map();
  for (const call of due) call();
}

/** The parts of a browser jsdom has not. Call it in `beforeEach`; `vi.restoreAllMocks` and `vi.unstubAllGlobals` take it back. */
export function installBrowser({ dpr = 1 } = {}): void {
  frames = new Map();
  const contexts = new WeakMap<object, CanvasRenderingContext2D>();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    let context = contexts.get(this);
    if (!context) contexts.set(this, (context = createContext(this)));
    return context as never;
  });
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((call) => {
    frames.set(++lastFrame, () => call(performance.now()));
    return lastFrame;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => void frames.delete(id));
  vi.stubGlobal("devicePixelRatio", dpr);
}

// =============================================================================
// VIEW
// =============================================================================

export interface Rig {
  readonly doc: DoodlDocument<TestShape>;
  readonly view: ReturnType<typeof mountView<TestShape>>;
  readonly canvas: HTMLCanvasElement;
}

export function createCanvas(width = 1000, height = 1000): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  document.body.append(canvas);
  return canvas;
}

export function mount(shapes: readonly TestShape[], options: PageViewOptions & { readonly doc?: Partial<DocumentOptions<TestShape>> } = {}): Rig {
  const { doc: docOptions, ...viewOptions } = options;
  const doc = createDocument<TestShape>({ schema, tools: [selectTool(), plateTool], pages: [{ id: "p", shapes }], ...docOptions });
  const canvas = createCanvas();
  const view = mountView(doc, canvas, viewOptions);
  runFrame();
  return { doc, view, canvas };
}

export const boxOf = (doc: DoodlDocument<TestShape>, id: string): OrientedBox => schema.getDef(doc.getShape(id)!.type)!.getOBB(doc.getShape(id)!);

// =============================================================================
// POINTER
// =============================================================================

type PointerInit = PointerEventInit & { readonly coalesced?: readonly PointerEventInit[]; readonly at?: number };

/** Sends a pointer event as a browser does: a mouse, unless told otherwise. `at` is its time. */
export function send(canvas: HTMLElement, type: string, x: number, y: number, { coalesced, at, ...init }: PointerInit = {}): PointerEvent {
  const make = (one: PointerEventInit): PointerEvent =>
    new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y, ...init, ...one });
  const event = make({});
  if (coalesced) event.getCoalescedEvents = () => coalesced.map(make);
  if (at !== undefined) Object.defineProperty(event, "timeStamp", { value: at });
  // What a listener throws goes to the window, and a test would pass over it: here it is the caller's.
  const errors: unknown[] = [];
  const onError = (thrown: ErrorEvent): void => {
    thrown.preventDefault();
    errors.push(thrown.error);
  };
  window.addEventListener("error", onError);
  canvas.dispatchEvent(event);
  window.removeEventListener("error", onError);
  if (errors.length) throw errors[0];
  return event;
}

let time = 1e6;
export function drag(canvas: HTMLElement, from: readonly [number, number], to: readonly [number, number], init: PointerInit = {}): void {
  send(canvas, "pointerdown", ...from, { at: (time += 1e4), ...init });
  send(canvas, "pointermove", (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, init);
  send(canvas, "pointermove", ...to, init);
  send(canvas, "pointerup", ...to, init);
}
/** `count` clicks, quickly one after the other. */
export function click(canvas: HTMLElement, x: number, y: number, init: PointerInit = {}, count = 1): void {
  time += 1e4;
  for (let i = 0; i < count; i++) {
    send(canvas, "pointerdown", x, y, { at: time + i * 100, ...init });
    send(canvas, "pointerup", x, y, init);
  }
}
export const hover = (canvas: HTMLElement, x: number, y: number): void => void send(canvas, "pointermove", x, y, { buttons: 0 });
