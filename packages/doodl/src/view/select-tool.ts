import type {
  AnyShapeDef,
  BaseShape,
  Bounds,
  DocumentSelection,
  DrawModifiers,
  HandleDef,
  HandleName,
  OrientedBox,
  Point,
  SelectToolOptions,
  ShapeId,
  ToolContext,
  ToolDef,
  ToolGesture,
  ToolPointerEvent,
} from "../contracts";
import { resolveBehavior } from "../kernel/behavior";
import { SELECT_CURSOR } from "../kernel/cursors";
import { getBoxBounds, getBoxCorners, normalizeAngle, toBox, unionBounds } from "../kernel/geometry";
import { isInside, overlaps, shiftInto } from "./bounds";
import { directionOf, fromLocal, getHandleCursor, HANDLE_SIZE, type HandleOptions, hitTestHandle, listHandles, toLocal } from "./handles";
import { clickGesture, findAt, isClickable, isDragged, tellClick, type ViewToolContext } from "./tool-context";

const COLOR = "#3b82f6";
const MARQUEE_FILL = "rgba(59,130,246,.1)";
/** Around a shape's own handle, and around one of the box: by a finger more than by a mouse. In CSS pixels. */
const OWN_TOLERANCE = 9;
const TOUCH_TOLERANCE = 16;
const BY_USER = { origin: "user" } as const;
/** The angles Shift holds a turn to. */
const TURN_STEP = Math.PI / 12;

type Shapes = readonly BaseShape[];

/** The box around the selection, and what its handles can do. */
interface Frame extends HandleOptions {
  readonly box: OrientedBox;
}

/** What a press at a point takes hold of. */
type Grab =
  | { readonly kind: "own"; readonly shape: BaseShape; readonly def: AnyShapeDef; readonly handle: HandleDef }
  | { readonly kind: "box"; readonly name: HandleName; readonly frame: Frame }
  | { readonly kind: "shape" };

/** The shapes a drag to a point gives. */
type Plan = (shapes: Shapes, point: Point, mods: DrawModifiers) => Shapes;

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const isMovable = (shape: BaseShape): boolean => !shape.locked && resolveBehavior(shape.behavior).editable;
const canEdit = (ctx: ToolContext): boolean => (ctx as ViewToolContext).canEdit ?? !ctx.doc.getSnapshot().readOnly;

const defOf = (ctx: ToolContext, shape: BaseShape): AnyShapeDef => ctx.doc.schema.getDef(shape.type)!;
const boxOf = (ctx: ToolContext, shape: BaseShape): OrientedBox => defOf(ctx, shape).getOBB(shape, ctx.measure);
const boundsOf = (ctx: ToolContext, shapes: Shapes): Bounds | null => ctx.doc.schema.combinedBounds(shapes, ctx.measure);
/** The shapes of these ids that are still there. */
const shapesOf = ({ doc }: ToolContext, ids: readonly ShapeId[]): Shapes => ids.flatMap((id) => doc.getShape(id) ?? []);
const selectedOf = (ctx: ToolContext): Shapes => shapesOf(ctx, ctx.doc.getSelection().byPage.get(ctx.pageId) ?? []);
const isSelectable = ({ behavior }: BaseShape): boolean => resolveBehavior(behavior).selectable;
/** The topmost shape a press does something with: one that can only be clicked covers what is under it. */
const shapeAt = (ctx: ToolContext, point: Point): BaseShape | null => findAt(ctx, point, (shape) => !shape.hidden && (isSelectable(shape) || isClickable(shape)));

function frameOf(ctx: ToolContext, shapes: Shapes): Frame | null {
  if (!shapes.length) return null;
  const { scale } = ctx;
  const can = (what: "resizable" | "rotatable" | "boxHandles"): boolean => shapes.every((shape) => defOf(ctx, shape).capabilities?.[what] !== false);
  const boxes = shapes.map((shape) => boxOf(ctx, shape));
  let [box] = boxes as [OrientedBox];
  const isGroup = boxes.length > 1;
  if (isGroup) {
    const around = unionBounds(boxes.map(getBoxBounds));
    if (!around) return null;
    box = toBox(around);
  }
  const hasHandles = isGroup || can("boxHandles");
  const options: HandleOptions = {
    scale,
    resizable: hasHandles && can("resizable"),
    rotatable: hasHandles && can("rotatable"),
    // A turned shape that is stretched along the page's sides is no turned shape any more, but a slanted one.
    cornersOnly: isGroup && boxes.some(({ rotation }) => rotation !== 0),
  };
  const turn = listHandles(box, options).find(({ name }) => name === "rotate");
  // (above the page it could not be reached)
  return { box, ...options, rotateBelow: turn && turn.point.y < 0 };
}

/** The factors a dragged handle resizes by. A side of no length has none. */
function stretch(box: OrientedBox, name: HandleName, point: Point, { shift, alt }: DrawModifiers, { cornersOnly, scale = 1 }: Frame, canFlip: boolean) {
  const { x: dirX, y: dirY } = directionOf(name as Exclude<HandleName, "rotate">);
  const { width, height } = box;
  const local = toLocal(box, point);
  /** What stays where it is: the opposite side, or with Alt the middle. */
  const fixed = alt ? { x: 0, y: 0 } : { x: (-dirX * width) / 2, y: (-dirY * height) / 2 };
  const reach = { x: (dirX * width) / 2 - fixed.x, y: (dirY * height) / 2 - fixed.y };
  const least = (factor: number, side: number): number => {
    const min = Math.min(1 / scale / side, 1);
    return !Number.isFinite(factor) ? 1 : canFlip && factor < 0 ? Math.min(factor, -min) : Math.max(factor, min);
  };
  let sx = reach.x ? least((local.x - fixed.x) / reach.x, width) : 1;
  let sy = reach.y ? least((local.y - fixed.y) / reach.y, height) : 1;
  if (cornersOnly || (shift && dirX && dirY)) {
    // How far along the diagonal the pointer is.
    const along = ((local.x - fixed.x) * reach.x + (local.y - fixed.y) * reach.y) / (reach.x ** 2 + reach.y ** 2);
    sx = sy = least(along, Math.max(width, height));
  }
  return { sx, sy, fixed };
}

function resize(ctx: ToolContext, shapes: Shapes, name: HandleName, point: Point, mods: DrawModifiers): { readonly box: OrientedBox; readonly shapes: () => Shapes } {
  const frame = frameOf(ctx, shapes)!;
  const { box } = frame;
  const isOne = shapes.length === 1;
  const { sx, sy, fixed } = stretch(box, name, point, mods, frame, isOne);
  const middle = fromLocal(box, fixed.x * (1 - sx), fixed.y * (1 - sy));
  const next = { ...box, cx: middle.x, cy: middle.y, width: box.width * Math.abs(sx), height: box.height * Math.abs(sy) };
  const op = isOne
    ? ({ kind: "resizeOBB", box: next, flipX: sx < 0, flipY: sy < 0 } as const)
    : ({ kind: "scale", origin: fromLocal(box, fixed.x, fixed.y), sx, sy } as const);
  return { box: next, shapes: () => shapes.map((shape) => ctx.doc.schema.transform(shape, op, ctx.measure)) };
}

/** Whether a turned box and an area share a point. */
const isTouched = (area: Bounds, box: OrientedBox): boolean => {
  const { cx, cy, width, height, rotation } = box;
  const middle = toLocal(box, { x: area.x + area.width / 2, y: area.y + area.height / 2 });
  return (
    overlaps(area, getBoxBounds(box)) &&
    overlaps(getBoxBounds({ cx: cx + middle.x, cy: cy + middle.y, width: area.width, height: area.height, rotation: -rotation }), {
      x: cx - width / 2,
      y: cy - height / 2,
      width,
      height,
    })
  );
};

/**
 * The tool that selects, moves, resizes and turns.
 *
 * - A press on a shape selects it, and a drag moves the selection. Shift adds and takes away.
 * - Over nothing a drag draws a box, and what it touches is selected.
 * - Shift keeps the proportions at a corner and turns in steps of 15°. Alt resizes about the middle.
 * - A double click opens what the shape says (`capabilities.editModes`): its text, or its vertices. On a
 *   shape's own handle it deletes that handle, where the shape can.
 *
 * With a finger a drag starts on the selection only; elsewhere the page scrolls, and a tap selects.
 */
export function selectTool({ snap }: SelectToolOptions = {}): ToolDef<"select"> {
  /** Selections of one shape that shows its vertices. It ends with the selection: another one is another object. */
  const vertexModes = new WeakSet<DocumentSelection>();
  /** The box that is being drawn in a view. */
  const marquees = new WeakMap<ToolContext, Bounds>();

  const isVertexMode = ({ doc }: ToolContext): boolean => vertexModes.has(doc.getSelection());
  const handlesOf = (ctx: ToolContext, shape: BaseShape): readonly HandleDef[] =>
    defOf(ctx, shape).getHandles?.(shape, isVertexMode(ctx) ? "vertex" : "select") ?? [];

  const touchedBy = (ctx: ToolContext, area: Bounds): Shapes =>
    ctx.doc.getPageSnapshot(ctx.pageId).filter((shape) => {
      const isPickable = !shape.hidden && !shape.locked && isSelectable(shape) && ctx.doc.schema.getDef(shape.type);
      return isPickable && isTouched(area, boxOf(ctx, shape));
    });

  const grabAt = (ctx: ToolContext, point: Point, isTouch: boolean): Grab | null => {
    if (!canEdit(ctx)) return null;
    const shapes = selectedOf(ctx).filter(isMovable);
    const { scale } = ctx;
    const [shape] = shapes;
    if (!shape) return null;
    if (shapes.length === 1) {
      let found: HandleDef | null = null;
      let nearest = (isTouch ? TOUCH_TOLERANCE : OWN_TOLERANCE) / scale;
      for (const handle of handlesOf(ctx, shape)) {
        const distance = Math.hypot(handle.point.x - point.x, handle.point.y - point.y);
        if (distance > nearest) continue;
        nearest = distance;
        found = handle;
      }
      if (found) return { kind: "own", shape, def: defOf(ctx, shape), handle: found };
    }
    const frame = isVertexMode(ctx) ? null : frameOf(ctx, shapes);
    const name = frame && hitTestHandle(frame.box, point, isTouch ? { ...frame, tolerance: TOUCH_TOLERANCE } : frame);
    if (name) return { kind: "box", name, frame };
    const hit = shapeAt(ctx, point);
    return hit && shapes.includes(hit) ? { kind: "shape" } : null;
  };

  /** What the page lets the shapes reach: its area, and as far out as they are already. */
  const areaOf = (ctx: ToolContext, shapes: Shapes): Bounds | null => {
    const { pageSize } = ctx;
    const { boundsPolicy = "constrain" } = ctx as ViewToolContext;
    const around = boundsPolicy === "allow" || !pageSize ? null : boundsOf(ctx, shapes);
    return around && unionBounds([{ x: 0, y: 0, ...pageSize! }, around]);
  };
  const isAllowed = (ctx: ToolContext, shapes: Shapes, area: Bounds | null): boolean => {
    const around = area && boundsOf(ctx, shapes);
    return !around || isInside(around, area!);
  };
  /** `plan` for the point nearest to `to`, along each side of the page, that keeps the shapes in it. */
  const within = (ctx: ToolContext, shapes: Shapes, from: Point, to: Point, plan: (point: Point) => Shapes): Shapes => {
    const wanted = plan(to);
    const area = areaOf(ctx, shapes);
    if ((ctx as ViewToolContext).boundsPolicy === "reject" || isAllowed(ctx, wanted, area)) return wanted;
    let at = from;
    for (const axis of ["x", "y"] as const) {
      const move = (share: number): Point => ({ ...at, [axis]: from[axis] + (to[axis] - from[axis]) * share });
      let inside = 0;
      if (isAllowed(ctx, plan(move(1)), area)) inside = 1;
      else {
        for (let step = 0.5; step > 1e-5; step /= 2) if (isAllowed(ctx, plan(move(inside + step)), area)) inside += step;
      }
      at = move(inside);
    }
    return plan(at);
  };
  const translate = (ctx: ToolContext, shapes: Shapes, { x: dx, y: dy }: Point): Shapes =>
    dx || dy ? shapes.map((shape) => ctx.doc.schema.transform(shape, { kind: "translate", dx, dy }, ctx.measure)) : shapes;
  /** Moves shapes that left the area back to its edge. */
  const pushIn = (ctx: ToolContext, before: Shapes, shapes: Shapes): Shapes => {
    const area = (ctx as ViewToolContext).boundsPolicy === "reject" ? null : areaOf(ctx, before);
    const around = area && boundsOf(ctx, shapes);
    return around ? translate(ctx, shapes, shiftInto(around, area!)) : shapes;
  };
  const snapped = (ctx: ToolContext, box: OrientedBox): Point => {
    const { dx, dy } = snap?.(box, ctx) ?? { dx: 0, dy: 0 };
    return { x: Number.isFinite(dx) ? dx : 0, y: Number.isFinite(dy) ? dy : 0 };
  };

  // Each works on the shapes as the document has them at that moment, so it goes on when the page moves
  // under them (`reprojectPage`). That is why it keeps the place it holds them by, and not where they were.
  const planMove = (ctx: ToolContext, shapes: Shapes, start: Point): Plan => {
    const middleOf = (now: Shapes): Point => {
      const { cx, cy } = frameOf(ctx, now)!.box;
      return { x: cx, y: cy };
    };
    const held = subtract(start, middleOf(shapes));
    return (now, point) => {
      const { box } = frameOf(ctx, now)!;
      const middle = subtract(point, held);
      const to = add(middle, snapped(ctx, { ...box, cx: middle.x, cy: middle.y }));
      return pushIn(ctx, now, translate(ctx, now, { x: to.x - box.cx, y: to.y - box.cy }));
    };
  };
  const planResize = (ctx: ToolContext, name: HandleName, { box }: Frame, start: Point): Plan => {
    const { x, y } = directionOf(name as Exclude<HandleName, "rotate">);
    const handleOf = (of: OrientedBox): Point => fromLocal(of, (x * of.width) / 2, (y * of.height) / 2);
    const held = subtract(start, handleOf(box));
    return (now, point, mods) => {
      const wanted = subtract(point, held);
      const to = snap ? add(wanted, snapped(ctx, resize(ctx, now, name, wanted, mods).box)) : wanted;
      return within(ctx, now, handleOf(frameOf(ctx, now)!.box), to, (at) => resize(ctx, now, name, at, mods).shapes());
    };
  };
  const planTurn = (ctx: ToolContext, { box }: Frame, start: Point): Plan => {
    const angleTo = ({ cx, cy }: OrientedBox, point: Point): number => Math.atan2(point.y - cy, point.x - cx);
    const held = angleTo(box, start) - box.rotation;
    return (now, point, { shift }) => {
      const { box: from } = frameOf(ctx, now)!;
      const wanted = angleTo(from, point) - held;
      const deltaRad = normalizeAngle((shift ? Math.round(wanted / TURN_STEP) * TURN_STEP : wanted) - from.rotation);
      const op = { kind: "rotate", origin: { x: from.cx, y: from.cy }, deltaRad } as const;
      return pushIn(ctx, now, now.map((shape) => ctx.doc.schema.transform(shape, op, ctx.measure)));
    };
  };
  const planHandle = (ctx: ToolContext, { def, handle }: Extract<Grab, { kind: "own" }>, start: Point): Plan => {
    const held = subtract(start, handle.point);
    return (now, point, mods) =>
      within(ctx, now, handle.point, subtract(point, held), (at) => now.map((shape) => def.applyHandle?.(shape, handle.id, at, mods) ?? shape));
  };

  /** A drag of the shapes. Nothing of it is in the document before the release. */
  const drag = (ctx: ToolContext, start: ToolPointerEvent, ids: readonly ShapeId[], label: string, plan: Plan, onClick?: (event: ToolPointerEvent) => void): ToolGesture => {
    let isMoved = false;
    const planned = ({ point, modifiers }: ToolPointerEvent): Shapes => {
      isMoved ||= isDragged(ctx, start.point, point);
      // (from the document's own shapes each time, never from the preview: a handle that adds a vertex adds one, not one for each move)
      const now = isMoved ? shapesOf(ctx, ids) : [];
      return now.length ? plan(now, point, modifiers) : now;
    };
    return {
      move(event) {
        const shapes = planned(event);
        if (shapes.length) ctx.preview({ kind: "transform", shapes, hidesIds: ids });
        else if (isMoved) ctx.preview(null);
      },
      up(event) {
        const shapes = planned(event);
        if (!isMoved) onClick?.(event);
        else if ((ctx as ViewToolContext).boundsPolicy !== "reject" || isAllowed(ctx, shapes, areaOf(ctx, shapesOf(ctx, ids)))) {
          ctx.doc.transact(label, (tx) => shapes.forEach((shape) => tx.update(shape.id, () => shape)), { origin: "user" });
        }
        ctx.preview(null);
        return "done";
      },
      cancel: () => ctx.preview(null),
    };
  };

  /** A box over nothing, or over a shape that can only be clicked: what it touches is selected. */
  const marquee = (ctx: ToolContext, { point: start }: ToolPointerEvent, isAdding: boolean, clicked: BaseShape | null): ToolGesture => {
    const { doc } = ctx;
    const move = ({ point }: ToolPointerEvent): void => {
      const isOpen = marquees.has(ctx);
      if (!isOpen && !isDragged(ctx, start, point)) return;
      marquees.set(ctx, { x: Math.min(start.x, point.x), y: Math.min(start.y, point.y), width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y) });
      // (not at the press: a click leaves the selection as it is)
      if (!isOpen && !isAdding) doc.clearSelection(BY_USER);
    };
    return {
      move,
      up(event) {
        move(event);
        const area = marquees.get(ctx);
        marquees.delete(ctx);
        const ids = area ? touchedBy(ctx, area).map(({ id }) => id) : [];
        if (ids.length) doc.select(ids, isAdding ? "add" : "replace", BY_USER);
        if (!area && clicked) tellClick(ctx, clicked, event);
        return "done";
      },
      cancel: () => void marquees.delete(ctx),
    };
  };

  return {
    id: "select",
    label: "Select",
    shortcut: "v",
    cursor: SELECT_CURSOR,

    ownsTouch: (ctx, point) => grabAt(ctx, point, true) !== null,

    begin(ctx, event) {
      const { doc, pageId } = ctx;
      const { point, modifiers, clickCount } = event;
      const isDouble = clickCount === 2;
      const grab = grabAt(ctx, point, event.pointerType === "touch");
      const movableIds = (): ShapeId[] => selectedOf(ctx).filter(isMovable).map(({ id }) => id);

      if (grab?.kind === "own") {
        const { shape, def, handle } = grab;
        const without = isDouble && def.deleteHandle?.(shape, handle.id);
        if (without) {
          doc.transact("Edit points", (tx) => tx.update(shape.id, () => without), { origin: "user" });
          return null;
        }
        return drag(ctx, event, [shape.id], "Edit points", planHandle(ctx, grab, point));
      }
      if (grab?.kind === "box") {
        const { name, frame } = grab;
        return name === "rotate"
          ? drag(ctx, event, movableIds(), "Rotate", planTurn(ctx, frame, point))
          : drag(ctx, event, movableIds(), "Resize", planResize(ctx, name, frame, point));
      }

      const shape = shapeAt(ctx, point);
      if (!shape || !isSelectable(shape)) {
        // (where nothing can be changed the view tells of clicks, whatever the tool)
        if (shape && !canEdit(ctx)) return null;
        if (!shape && !modifiers.shift) doc.clearSelection(BY_USER);
        return marquee(ctx, event, modifiers.shift, shape);
      }
      const isSelected = (): boolean => doc.getSelection().ids.includes(shape.id);
      const wasSelected = isSelected();
      if (modifiers.shift) doc.select([shape.id], "toggle", BY_USER);
      else if (!wasSelected) doc.select([shape.id], "replace", BY_USER);
      const ids = movableIds();
      if (!canEdit(ctx)) return null;
      if (!isSelected() || !ids.includes(shape.id)) return isClickable(shape) ? clickGesture(ctx, event, shape) : null;

      return drag(ctx, event, ids, "Move", planMove(ctx, shapesOf(ctx, ids), point), (end) => {
        try {
          if (modifiers.shift) return;
          // A click on one of several leaves that one.
          if (wasSelected && doc.getSelection().ids.length > 1) doc.select([shape.id], "replace", BY_USER);
          if (!isDouble || doc.getPageOf(shape.id) !== pageId) return;
          const modes = defOf(ctx, shape).capabilities?.editModes;
          if (modes?.includes("text")) ctx.editText(shape.id);
          else if (modes?.includes("vertex") && doc.getSelection().ids.length === 1) vertexModes.add(doc.getSelection());
        } finally {
          tellClick(ctx, shape, end);
        }
      });
    },

    hoverCursor(ctx, { point, pointerType }) {
      const grab = grabAt(ctx, point, pointerType === "touch");
      if (!grab) {
        // (With another tool the answer says whether a press adjusts the selection, and here it does not. And a page that has
        // nothing to click is not searched with every move.)
        const shape = ctx.doc.getSnapshot().tool === "select" && findAt(ctx, point, isClickable) && shapeAt(ctx, point);
        return shape && isClickable(shape) && !(isSelectable(shape) && isMovable(shape)) ? "pointer" : null;
      }
      return grab.kind === "own" ? (grab.handle.cursor ?? "move") : grab.kind === "box" ? getHandleCursor(grab.name, grab.frame.box.rotation) : "move";
    },

    renderOverlay(c, ctx) {
      const { doc, pageId, scale } = ctx;
      const px = 1 / scale;
      const preview = doc.ephemeral.get("local", pageId);
      const isDragged = preview?.kind === "transform";
      const moved = new Map((isDragged && preview.shapes ? preview.shapes : []).map((shape) => [shape.id, shape] as const));
      const shapes = selectedOf(ctx).map((shape) => moved.get(shape.id) ?? shape);
      const movable = canEdit(ctx) ? shapes.filter(isMovable) : [];

      const outline = (box: OrientedBox): void => {
        c.beginPath();
        for (const { x, y } of getBoxCorners(box)) {
          // (a line that is not turned runs through the middle of a pixel)
          if (box.rotation) c.lineTo(x, y);
          else c.lineTo((Math.round(x * scale) + 0.5) * px, (Math.round(y * scale) + 0.5) * px);
        }
        c.closePath();
        c.stroke();
      };
      const knob = ({ x, y }: Point, size: number, rotation?: number): void => {
        const half = (size / 2) * px;
        c.save();
        c.translate(x, y);
        c.rotate(rotation ?? 0);
        c.beginPath();
        if (rotation === undefined) c.arc(0, 0, half, 0, 2 * Math.PI);
        else c.rect(-half, -half, 2 * half, 2 * half);
        c.fill();
        c.stroke();
        c.restore();
      };

      c.strokeStyle = COLOR;
      c.lineWidth = px;
      const area = marquees.get(ctx);
      if (area) {
        c.fillStyle = MARQUEE_FILL;
        c.fillRect(area.x, area.y, area.width, area.height);
        c.strokeRect(area.x, area.y, area.width, area.height);
        for (const shape of touchedBy(ctx, area)) outline(boxOf(ctx, shape));
      }
      if (!shapes.length) return;

      const frame = frameOf(ctx, movable);
      const own = movable.length === 1 ? handlesOf(ctx, movable[0]!) : [];
      c.setLineDash([4 * px, 4 * px]);
      // (a shape that shows handles of its own needs no box: a line, or a polygon and its vertices)
      const isBare = own.length > 0 && (isVertexMode(ctx) || (!frame!.resizable && !frame!.rotatable));
      for (const shape of shapes) if (!isBare || shape !== movable[0]) outline(boxOf(ctx, shape));
      if (frame && movable.length > 1) outline(frame.box);
      c.setLineDash([]);
      // Nothing is in the way of what is dragged.
      if (!frame || isDragged) return;

      c.fillStyle = "#fff";
      if (!isVertexMode(ctx)) {
        const { box } = frame;
        for (const { name, point } of listHandles(box, frame)) {
          if (name === "rotate") {
            const edge = fromLocal(box, 0, (box.height / 2) * (frame.rotateBelow ? 1 : -1));
            c.beginPath();
            c.moveTo(edge.x, edge.y);
            c.lineTo(point.x, point.y);
            c.stroke();
          }
          knob(point, HANDLE_SIZE, name === "rotate" ? undefined : box.rotation);
        }
      }
      for (const { point, kind } of own) knob(point, kind === "midpoint" ? HANDLE_SIZE - 3 : HANDLE_SIZE);
    },
  };
}
