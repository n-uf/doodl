import type { BaseShape, BoundsPolicy, Point, ToolContext, ToolGesture, ToolPointerEvent } from "../contracts";
import { resolveBehavior } from "../kernel/behavior";

/** How far from a shape a press still hits it, in CSS pixels. */
const HIT_TOLERANCE = 6;
/** A press that moves no more is a click, in CSS pixels. */
const DRAG_SLOP = 3;

/**
 * What a view tells the select tool beyond the contract. A context made by somebody else may leave it
 * out: the document's `readOnly` and `"constrain"` hold then.
 */
export interface ViewToolContext<TShape extends BaseShape = BaseShape> extends ToolContext<TShape> {
  /** Whether a press here may change the selection's shapes: the view is not read-only, and its tool adjusts them. */
  readonly canEdit?: boolean;
  readonly boundsPolicy?: BoundsPolicy;
}

export const isClickable = ({ hidden, behavior }: BaseShape): boolean => !hidden && resolveBehavior(behavior).clickable;
export const isSelectable = ({ behavior }: BaseShape): boolean => resolveBehavior(behavior).selectable;
/** Whether a press of the select tool does something with it: one that can only be clicked covers what is under it, and the other way round. */
export const isPickable = (shape: BaseShape): boolean => !shape.hidden && (isSelectable(shape) || isClickable(shape));

/** The topmost of the shapes at a point that `filter` lets through, in the reverse of the paint order. */
export const findAt = ({ doc, pageId, scale, measure }: ToolContext, point: Point, filter: (shape: BaseShape) => boolean): BaseShape | null =>
  // (sorted out before the page is sorted: a pointer that moves asks, and few shapes are clickable)
  doc.schema.findTopmost(doc.getPageSnapshot(pageId).filter(filter), point, { tolerance: HIT_TOLERANCE / scale, measure, filter });

export const isDragged = ({ scale }: ToolContext, from: Point, to: Point): boolean => Math.hypot(to.x - from.x, to.y - from.y) * scale > DRAG_SLOP;

/** Tells of a click on a shape, as the document has it by now, if it is one that can be clicked. */
export const tellClick = (ctx: ToolContext, { id }: BaseShape, { point, modifiers }: ToolPointerEvent): void => {
  const shape = ctx.doc.getShape(id);
  if (shape && isClickable(shape)) ctx.emitShapeClick(shape, point, modifiers);
};

/** A press on a shape that does not move: it is a click, unless it is dragged, also when it comes back. */
export const clickGesture = (ctx: ToolContext, { point: from }: ToolPointerEvent, shape: BaseShape): ToolGesture => {
  let isOver = false;
  const move = ({ point }: ToolPointerEvent): void => void (isOver ||= isDragged(ctx, from, point));
  return {
    move,
    up(event) {
      move(event);
      if (!isOver) tellClick(ctx, shape, event);
      return "done";
    },
    cancel() {},
  };
};
