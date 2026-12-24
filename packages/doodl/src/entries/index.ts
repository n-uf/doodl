/** `@n-uf/doodl`: schema, document, view, and what a shape of your own is made with. */
export { BEHAVIORS, extendBehavior, resolveBehavior } from "../kernel/behavior";
export { CURSORS, cursorToCss } from "../kernel/cursors";
export { defineShape, defineTool } from "../kernel/define";
export { createDocument } from "../kernel/document";
export { getBoxBounds, getBoxCorners, isPointInBox, rotatePoint, unionBounds } from "../kernel/geometry";
export { generateShapeId } from "../kernel/ids";
export { createSchema } from "../kernel/schema";
export { ANNOTATION_STYLE, DEFAULT_STYLE, HIGHLIGHT_STYLE, REDACT_HIGHLIGHT_STYLE, REDACT_ZONE_STYLE } from "../kernel/styles";
export { createDoodl } from "../view/create-doodl";
export { getHandleCursor, hitTestHandle } from "../view/handles";
export { mountView } from "../view/mount-view";
export { paintShapes } from "../view/paint-shapes";
export { selectTool } from "../view/select-tool";

// (`ToolDef` is not here yet: @n-uf/doodl-go still exports a type of that name, and the API report allows no new
// collision. It joins this list when Stage 3 renames doodl-go's.)
export type {
  BaseShape,
  Bounds,
  CursorDescriptor,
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
  Point,
  RenderConfig,
  Schema,
  ShapeBehavior,
  ShapeDef,
  ShapeId,
  ShapePatch,
  ShapeRenderContext,
  ShapeStyle,
  TextMeasurer,
  TextStyle,
  TransformOp,
} from "../contracts";
