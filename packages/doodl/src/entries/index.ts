/** `@n-uf/doodl`: schema, document, view, and what a shape of your own is made with. */
export { BEHAVIORS, extendBehavior, resolveBehavior } from "../kernel/behavior";
export { CURSORS, cursorToCss } from "../kernel/cursors";
export { defineShape, defineTool } from "../kernel/define";
export { createDocument } from "../kernel/document";
export { getBoxBounds, getBoxCorners, isPointInBox, rotatePoint, unionBounds } from "../kernel/geometry";
export { generateShapeId } from "../kernel/ids";
export { createSchema } from "../kernel/schema";
export { ANNOTATION_STYLE, DEFAULT_STYLE, HIGHLIGHT_STYLE, REDACT_HIGHLIGHT_STYLE, REDACT_ZONE_STYLE } from "../kernel/styles";
export { isSame } from "../kernel/transaction";
export { transformBox } from "../shapes/common/box-geometry";
export { transformBoxConstrained } from "../shapes/common/transform-box-constrained";
export { createDoodl } from "../view/create-doodl";
export { getHandleCursor, hitTestHandle } from "../view/handles";
export { mountView } from "../view/mount-view";
export { paintShapes } from "../view/paint-shapes";
export { selectTool } from "../view/select-tool";

export type {
  BaseShape,
  Bounds,
  BoundsPolicy,
  CursorDescriptor,
  CursorName,
  DocumentOptions,
  DocumentPlugin,
  DocumentSnapshot,
  DocumentTransaction,
  DoodlDocument,
  DoodlInstance,
  DoodlOptions,
  EphemeralEntry,
  HandleDef,
  InferShape,
  OrientedBox,
  PageId,
  PageSnapshot,
  PageView,
  PageViewOptions,
  PaintOrder,
  Point,
  RenderConfig,
  Schema,
  SelectionChangeEvent,
  SelectToolOptions,
  ShapeBehavior,
  ShapeClickEvent,
  ShapeDef,
  ShapeId,
  ShapePatch,
  ShapeRenderContext,
  ShapeStyle,
  TextMeasurer,
  TextStyle,
  ToolContext,
  ToolDef,
  ToolGesture,
  ToolPointerEvent,
  TransformOp,
} from "../contracts";
export type { BoxTransformConstraints } from "../shapes/common/transform-box-constrained";
