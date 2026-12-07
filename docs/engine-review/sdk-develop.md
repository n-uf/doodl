# SDK: the develop line, as a consumer sees it

Signatures come from the type declarations generated from develop's source at 713a720 (2026-12-06), not from
READMEs. Private members are left out. Marks:

- **[D]**: exists on develop only.
- **[≠]**: exists on both lines with a different shape or meaning (the page-aware form is in sdk-page-aware.md).
- No mark: the same on both lines.

The core's published entry has 307 names (develop's checked API report lists them; the list here agrees with it).

---

## 1. `@n-uf/doodl`: the engine

```ts
function createDoodl(canvas: HTMLCanvasElement, options?: DoodlOptions): Doodl;

interface DoodlOptions {
  initialState?: DrawingState;            // read like importJSON; newer version throws StateError   [≠]
  initialTool?: DrawTool;
  initialStyle?: ShapeStyle;
  initialTextStyle?: Partial<TextStyle>;  // style for new text; defaults DEFAULT_TEXT_TOOL_STYLE  [D]
  backgroundColor?: string;
  scale?: number;
  minStrokePx?: number;                   // display floor for strokes, CSS px (default 0)         [D]
  readOnly?: boolean;
  keyboard?: boolean;                     // default true; false: no key listener at all           [D]
  touch?: boolean;                        // default true; false: no pointer/touch listener,
                                          // no touch-action                                       [D]
  enablePing?: boolean;
  defaultActivationAnimation?: ActivationAnimationType;
  textLayer?: HTMLElement;
  selectionOptions?: Omit<SelectionDriverOptions, "scale">;
  mergeHighlights?: boolean;              // default true
  clampInput?: boolean;                   // default true
  boundsPolicy?: BoundsPolicy;            // "constrain" (default) | "reject" | "allow"
  performanceConfig?: DoodlPerformanceConfig;   // rendering.maxDevicePixelRatio added             [≠]
}

interface DoodlEvents {
  shapesChange: (shapes: DrawShape[]) => void;          // also on every move of a drag            [≠]
  selectionChange: (selectedIds: string[]) => void;
  toolChange: (tool: DrawTool) => void;
  styleChange: (style: ShapeStyle) => void;
  textStyleChange: (style: TextStyle) => void;          // only when it changed                    [D]
  stateChange: (state: DrawingState) => void;
  historyChange: (state: { canUndo: boolean; canRedo: boolean }) => void;
}

interface PingOptions {                                 // [≠] page-aware adds fill, timing,
  type?: ActivationAnimationType;                       //     stagger, order, reducedMotion
  duration?: number;
  color?: [number, number, number];
}

class Doodl {
  constructor(canvas: HTMLCanvasElement, options?: DoodlOptions);
  destroy(): void;

  // shapes
  getShapes(): DrawShape[];                 // persisted only
  getAllShapes(): DrawShape[];              // with temporary ones
  setShapes(shapes: DrawShape[]): void;     // bounds policy; no step; clears the selection             [≠]
  setShapesByBehavior(preset: ShapeBehaviorPreset, shapes: DrawShape[]): void;
  clearShapesByBehavior(preset: ShapeBehaviorPreset): void;
  addShape(shape: DrawShape): void;         // one step; reads text under it from the layer            [≠]
  updateShape(id: string, updates: Partial<DrawShape>): void;   // = updateShapes of one                [≠]
  updateShapes(updates: ShapeUpdate[]): void;                   // one step for all                     [D]
  removeShape(id: string): void;
  clearAll(): void;
  deleteSelected(): void;

  // history (snapshots of tracked shapes, per instance)
  canUndo(): boolean;
  canRedo(): boolean;
  undo(): boolean;                          // false while the pointer is down                          [≠]
  redo(): boolean;
  clearHistory(): void;

  // selection
  getSelectedIds(): string[];
  select(ids: string[]): void;
  selectAll(): void;
  deselectAll(): void;

  // ping
  ping(shapeId: string, options?: PingOptions): void;                                               // [≠]
  isPingEnabled(): boolean;
  setEnablePing(enablePing: boolean): void;
  getDefaultActivationAnimation(): ActivationAnimationType;
  setDefaultActivationAnimation(type: ActivationAnimationType): void;

  // tool and styles
  getTool(): DrawTool;
  setTool(tool: DrawTool): void;            // cancels a gesture under way
  getStyle(): ShapeStyle;
  setStyle(style: Partial<ShapeStyle>): void;
  getTextStyle(): TextStyle;                                                                        // [D]
  setTextStyle(style: Partial<TextStyle>): void;   // new text only; fires textStyleChange             [D]
  remeasureText(): void;                    // after a web font loads; no step                          [D]

  // state
  getState(): DrawingState;                 // doodl.state envelope, persisted only                     [≠]
  setState(state: DrawingState): void;      // reader: converts, drops invalid, keeps temporary        [≠]
  exportJSON(): string;                                                                             // [≠]
  importJSON(json: string): { version: number; dropped: number };   // throws StateError               [≠]

  // view
  setScale(scale: number): void;
  setMaxDevicePixelRatio(ratio: number | undefined): void;                                          // [D]
  setMinStrokePx(px: number | undefined): void;                                                     // [D]
  setDimensions(width: number, height: number): void;   // CSS px; buffer follows DPR
  getDimensions(): { width: number; height: number };
  setBackgroundColor(color: string): void;
  setReadOnly(readOnly: boolean): void;
  isReadOnly(): boolean;
  render(): void;
  setClampInput(clamp: boolean): void;
  setBoundsPolicy(policy: BoundsPolicy): void;
  getBoundsPolicy(): BoundsPolicy;
  setTextLayer(textLayer: HTMLElement): void;
  clearTextLayer(): void;
  hasTextLayer(): boolean;
  getTextLayer(): HTMLElement | null;

  // events
  on<T extends keyof DoodlEvents>(event: T, callback: DoodlEvents[T]): void;
  off<T extends keyof DoodlEvents>(event: T, callback: DoodlEvents[T]): void;
}
```

No `getDocument()`, no document model, no page view, no input binder in this entry (they exist in the source,
unexported, and a test asserts they stay out).

## 2. `@n-uf/doodl`: data types that matter to the question

```ts
interface DrawShape {
  id: string;
  type: string;
  style: ShapeStyle;
  text?: string;
  behavior?: ShapeBehaviorValue;  // preset name or object: persisted, tracked, selectable, ...
  pageId?: string;                // kept on export; set by a multi-page document
  // no groupId                                                                                    [≠]
}

interface ShapeUpdate { id: string; updates: Partial<DrawShape> }

interface TextHighlightShape extends DrawShape {
  type: "text-highlight";
  rects: Bounds[];
  text: string;                   // after an erase: whole words of the piece (see concept)           [≠]
  anchor?: TextHighlightAnchor;   // { containerId?, startOffset, endOffset }
  // no textStale                                                                                  [≠]
}

interface TextStyle {                                                                              // [D]
  fontFamily: string; fontSize: number;
  fontWeight: number | "normal" | "bold" /* as TextShape */; fontStyle: "normal" | "italic" /* as TextShape */;
  textAlign: "left" | "center" | "right" /* as TextShape */;
  color?: string; opacity: number;
}
const DEFAULT_TEXT_TOOL_STYLE: Readonly<TextStyle>;                                                // [D]
const GENERIC_FONT_FAMILIES: readonly string[];                                                    // [D]

interface DrawingState {                                                                           // [≠]
  format?: "doodl.state";         // [D]
  version: number;
  shapeVersion?: number;          // [D]
  shapes: DrawShape[];
  metadata?: DrawingMetadata;
}
const SHAPE_VERSION = 1;                                                                           // [D]
function validateShapes(shapes: unknown): { /* valid shapes and the count dropped */ };           // [D]
function migrateShapes(shapes: readonly unknown[], fromVersion: number): DrawShape[];             // [D]
class StateError extends Error { details?: unknown }

interface SelectionDriverOptions {
  scale?: number;
  minSelectionLength?: number;
  clearNativeSelection?: boolean;
  mergeHighlights?: boolean;      // joins only the rects of the selection being made
  validateAgainstSpans?: boolean | "auto";
}
interface SelectionDriverCallbacks {
  onSelectionStart?: (point: Point) => void;
  onSelectionChange?: (rects: Bounds[], text: string) => void;
  onSelectionEnd: (rects: Bounds[], text: string) => void;   // page-aware adds info?: SelectionEndInfo [≠]
  onSelectionCancel?: () => void;
}

// text search
interface FindTextOptions {
  scale: number;
  ignoreCase?: boolean;           // default true
  maxMatches?: number;            // default 50
  mergeRects?: boolean;           // default true
  matchMode?: "substring" | "word";
  // accept?: FindTextAccept  -- not on develop's head; carried by the integration branch          [≠]
}
function findTextInTextLayer(searchText: string, textLayer: HTMLElement, options: FindTextOptions): TextMatch[];
function findTextInTextLayerDetailed(searchText: string, textLayer: HTMLElement, options: FindTextOptions): FindTextResult;
function hasTextInTextLayer(searchText: string, textLayer: HTMLElement, ignoreCase?: boolean): boolean;

// text under a mark
type TextSnapMode = /* "char" | "word" */;                                                         // [D] exported
interface ExtractTextOptions { snap?: TextSnapMode; whole?: boolean }                              // [D] exported
function extractTextFromBounds(textLayer: HTMLElement, bounds: Bounds, scale: number,
  offset?: { x: number; y: number }, options?: ExtractTextOptions): /* text */;                    // [D] exported
function extractShapeText(/* shape, context */): ExtractedText;

// keys
type KeyboardCommand = "undo" | "redo" | "delete" | "escape";
interface KeyboardDriverCallbacks {
  onCommand?: (command: KeyboardCommand) => boolean | void;  // false: leave the key to the page     [≠]
  onModifiersChange?: (modifiers: DrawModifiers) => void;
}
interface KeyboardDriverOptions {
  target?: EventTarget;           // default window
  disabled?: boolean;
  surface?: Element;              // scope: the canvas, its container, the page                       [D]
  isBusy?: () => boolean;         // Escape handled anywhere while busy                               [D]
}
function isEditableKeyboardTarget(target: EventTarget | null, surface?: Element): boolean;        // [≠]

// pointer
interface MouseDriverOptions {
  /* as at the fork, plus: */
  getLogicalSize?: () => { width: number; height: number };   // clamp to CSS size                 [D]
  ownsTouch?: (point: Point) => boolean;                      // turns touch and pen on             [D]
}
interface MouseDriverCallbacks { /* as at the fork, plus: */ onCancel?: () => void }             // [D]

// hit testing at a scale (develop added the trailing arguments)                                    [≠]
interface HitTestView { scale?: number; minStrokePx?: number }   // not exported by name
function hitTestShape<T extends DrawShape>(point: Point, shape: T, tolerance?: number,
  ctx?: CanvasRenderingContext2D, view?: HitTestView): HitTestResult;
function isPointInShape<T extends DrawShape>(point: Point, shape: T, tolerance?: number,
  ctx?: CanvasRenderingContext2D, view?: HitTestView): boolean;
function findShapesAtPoint<T extends DrawShape>(point: Point, shapes: T[], tolerance?: number,
  ctx?: CanvasRenderingContext2D, view?: HitTestView): T[];
function findTopmostShapeAtPoint<T extends DrawShape>(point: Point, shapes: T[], tolerance?: number,
  ctx?: CanvasRenderingContext2D, view?: HitTestView): T | null;
function getShapeBounds<T extends DrawShape>(shape: T, ctx?: CanvasRenderingContext2D): Bounds;
function getCombinedBounds(shapes: DrawShape[], ctx?: CanvasRenderingContext2D): Bounds | null;
function enforceShapeBounds<T extends DrawShape>(shape: T, canvasBounds: CanvasBounds,
  policy?: BoundsPolicy, ctx?: CanvasRenderingContext2D): BoundsEnforcementResult<T>;
function hitTestHandle(point: Point, bounds: Bounds, tolerance?: number, scale?: number): HandlePosition | null;
function getHandlePositions(bounds: Bounds, scale?: number): Map<HandlePosition, Point>;
const DEFAULT_HIT_TOLERANCE = 6;  // CSS px (page-aware: 5, in shape units)                         [≠]
const HANDLE_HIT_TOLERANCE = 5;   // CSS px (page-aware: 4)                                          [≠]
const HANDLE_SIZE = 9;            // CSS px (page-aware: 8)                                          [≠]

// ping registry
type BuiltinActivationAnimation = "ping" | "locateFlash" | "pulse";                               // [≠]
function registerActivationAnimation(type: string, renderer: ActivationAnimationRenderer): void;  // [≠]
```

## 3. `@n-uf/doodl`: the rest of the entry

Same names on both lines; signatures equal unless listed in section 2.

Types: `ActivationAnimationFrame`, `ActivationAnimationRenderer`, `ActivationAnimationType`, `ActiveDrawingState`,
`BatchShapeUpdate`, `BlendMode`, `Bounds`, `BoundsEnforcementResult`, `BoundsOverflow`, `BoundsPolicy`,
`BuiltinActivationAnimation`, `CanvasBounds`, `ControllerAction`, `ControllerContext`, `CreateInkBracketShapesOptions`,
`DoodlRuntimeState`, `DrawModifiers`, `DrawTool`, `DrawToolConfig`, `DrawingController`, `DrawingMetadata`,
`EllipseShape`, `ExtractedText`, `FindTextResult`, `FreehandPathMode`, `FreehandShape`, `HandlePosition`,
`HighlightMergeOptions`, `HistoryChangeCallback`, `HistoryDriverOptions`, `HistoryState`, `HitTestResult`,
`InkBracketBounds`, `MarkerSettings`, `MultiClickController`, `Point`, `PointerDriverCallbacks`,
`PointerDriverOptions`, `PointerPoint`, `PolygonShape`, `RectShape`, `RenderDriverOptions`, `RenderStateProvider`,
`SelectionState`, `ShapeBehavior`, `ShapeBehaviorPreset`, `ShapeBehaviorValue`, `ShapeCreationBehavior`,
`ShapeCreationMode`, `ShapeModule`, `ShapeOutline`, `ShapeOutlineGlow`, `ShapeOutlineStyle`, `ShapeShadow`,
`ShapeStyle`, `ShapeStyleMode`, `Size`, `StrokeAlign`, `TextAlign`, `TextBaseline`, `TextExtractionContext`,
`TextHighlightAnchor`, `TextMatch`, `TextShape`, `Transform`, `TransformOrigin`, `TransformState`, `TransformType`,
`UnderlineAlign`, `UnderlineBelowRectOptions`, `UnderlineRect`.

Values: style presets (`ANNOTATION_STYLE`, `DEFAULT_SHAPE_STYLE`, `HIGHLIGHT_STYLE`, two further presets for a
masking highlight and a masking zone (their names are in develop's API report), `DEFAULT_TEXT_HIGHLIGHT_STYLE`,
`DEFAULT_TEXT_STYLE`); behaviour (`DEFAULT_BEHAVIOR`,
`DEFAULT_BEHAVIOR_PRESET`, `SHAPE_BEHAVIORS`, `extendBehavior`, `resolveBehavior`, `getStyleMode`, `getZOrder`,
`isDeletable`, `isEditable`, `isPersisted`, `isSelectable`, `isTracked`, `filterDeletableShapes`,
`filterEditableShapes`, `filterPersistedShapes`, `filterSelectableShapes`, `filterTrackedShapes`,
`sortShapesByBehavior`); registry (`registerShape`, `registerBuiltinShapes`, `getShapeModule`,
`getShapeModuleByType`, `getShapeTypes`, `isShapeType`, `generateShapeId` (ids are
`shape-<millisecond time>-<random>`), `getShapeCreationBehavior`, `DEFAULT_CREATION_BEHAVIOR`); tools
(`TOOL_CONFIGS`, `TOOL_TARGET_SHAPE`, `getToolConfig`, `getToolTargetShape`); shape factories and geometry
(`createRectShape`, `createEllipseShape`, `createPolygonShape`, `createPolylineShape`, `createFreehandShape`,
`createTextShape`, `createTextHighlightShape`, `createInkBracketShapes`, `underlineBelowRect`, `mergeHighlightRects`,
`get*Bounds`, `get*Position`, `boundsToEllipse`, `mergeBounds`, `isPointInBounds`, `distanceBetweenPoints`,
`distanceToLineSegment`, `getPathLength`, `resamplePath`, `simplifyPath`, `simplifyPathWithMinPoints`,
`smoothPath`, marker settings); hit tests (`hitTestRect`, `hitTestRectStroke`, `hitTestEllipse`,
`hitTestEllipseStroke`, `hitTestPolygon`, `hitTestPolygonStroke`, `hitTestFreehandFill`, `hitTestFreehandStroke`);
transforms (`applyTransform`, `applyTransformToShapes`, `applyScale`, `applyTranslate`, `calculateScale`,
`calculateTranslate`, `transformShape`, `transformRect`, `transformEllipse`, `transformPolygon`,
`transformFreehand`); rendering (`renderShape`, `renderShapes`, `renderShapeWithBehavior`,
`renderShapesWithBehavior`, `renderRect`, `renderEllipse`, `renderPolygon`, `renderFreehand`, `renderSelection*`,
`renderMultiSelection`, `renderHandlesForBounds`, `clearCanvas`, `fillBackground`, `applyStyle`, `resetStyle`,
`mapBlendMode`, `buildFontString`, `measureTextWidth`, selection outline and handle constants); validation
(`isValid*`, `hasValidDrawShape`, `isRectShape`, `isShapeDeletable`, `isShapeEditable`, `isShapeSelectable`);
state (`createEmptyState`, `createEmptySelection`, `createIdleDrawingState`, `cloneState`, `mergeStates`,
`createFromShapes`, `extractShapes`, `calculateDrawingBounds`, `serializeState`, `deserializeState`,
`serializeToObject`, `deserializeFromObject`, `repairState`, `isValidMetadata`, `DRAWING_STATE_VERSION`); drivers
and controllers (`HistoryDriver`, `KeyboardDriver`, `MouseDriver`, `PointerDriver`, `RenderDriver`,
`SelectionDriver` and their `create*` factories; `BaseController`, `RectController`, `EllipseController`,
`PolygonController`, `FreehandController`, `SelectController` and `create*Controller`, `createHighlightController`,
`isMultiClickController`, `NO_ACTION`); config constants (`DEFAULT_EPSILON`, `DEFAULT_FONT_FAMILY`,
`DEFAULT_FONT_SIZE`, `DEFAULT_HISTORY_SIZE`, `DEFAULT_SIMPLIFICATION_EPSILON`, `DEFAULT_STROKE_TOLERANCE`,
`MIN_POLYGON_VERTICES`, `MIN_SHAPE_SIZE`, `MIN_SIMPLIFIED_POINTS`, `POLYGON_CLOSE_THRESHOLD`,
`DEFAULT_MARKER_SETTINGS`, `DEFAULT_MODIFIERS`); bounds (`calculateConstrainDelta`, `calculateOverflow`); ping
(`registerActivationAnimation`, `getActivationAnimationRenderer`, `defaultColorForAnimation`,
`defaultDurationForAnimation`).

Develop-only names in the entry **[D]**: `TextStyle`, `DEFAULT_TEXT_TOOL_STYLE`, `GENERIC_FONT_FAMILIES`,
`SHAPE_VERSION`, `validateShapes`, `migrateShapes`, `extractTextFromBounds`, `ExtractTextOptions`, `TextSnapMode`.

---

## 4. `@n-uf/doodl-react`

### `<Doodl>` and `useDoodl` (one standalone engine)

```tsx
const Doodl: React.ForwardRefExoticComponent<DoodlProps & React.RefAttributes<DoodlRef>>;

interface DoodlProps extends Omit<UseDoodlOptions, "sizeRef"> {
  width?: number;                 // omit with height: fills its parent, buffer follows it            [≠]
  height?: number;                                                                                  // [≠]
  className?: string; style?: React.CSSProperties;
  withTextLayer?: boolean; textLayerContent?: React.ReactNode;
  textLayerClassName?: string; textLayerStyle?: React.CSSProperties;
}

interface DoodlRef {
  doodl: Doodl | null; canvas: HTMLCanvasElement | null; textLayer: HTMLElement | null;
  shapes: DrawShape[]; tool: DrawTool; style: ShapeStyle;
  textStyle: TextStyle;                                                                             // [D]
  selectedIds: string[]; canUndo: boolean; canRedo: boolean;
  setTool(tool: DrawTool): void; setStyle(style: Partial<ShapeStyle>): void;
  setTextStyle(style: Partial<TextStyle>): void; getTextStyle(): TextStyle;                        // [D]
  setShapes(shapes: DrawShape[]): void;
  undo(): void; redo(): void; clear(): void; deleteSelected(): void;
  exportJSON(): string;
  importJSON(json: string): { version: number; dropped: number } | undefined;                      // [≠]
}

function useDoodl(options?: UseDoodlOptions): UseDoodlReturn;

interface UseDoodlOptions extends Omit<DoodlOptions, "initialState" | "textLayer" | "initialTextStyle"> {
  width?: number; height?: number;
  sizeRef?: React.RefObject<HTMLElement | null>;   // element whose box the buffer follows          [D]
  keyboard?: boolean;                              // read at mount                                  [D]
  initialShapes?: DrawShape[];
  textStyle?: Partial<TextStyle>;                  // only changed fields are sent after mount       [D]
  onShapesChange?(shapes: DrawShape[]): void;
  onSelectionChange?(selectedIds: string[]): void;
  onToolChange?(tool: DrawTool): void;
  onStyleChange?(style: ShapeStyle): void;
  onTextStyleChange?(style: TextStyle): void;                                                       // [D]
  onHistoryChange?(state: { canUndo: boolean; canRedo: boolean }): void;
}

interface UseDoodlReturn {
  doodl: Doodl | null;
  doodlRef: React.RefObject<Doodl | null>;                                                          // [D]
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  textLayerRef: React.RefObject<HTMLElement | null>;
  shapes: DrawShape[]; tool: DrawTool; style: ShapeStyle;
  textStyle: TextStyle;                                                                             // [D]
  selectedIds: string[]; canUndo: boolean; canRedo: boolean;
  setTool(tool: DrawTool): void; setStyle(style: Partial<ShapeStyle>): void;
  setTextStyle(style: Partial<TextStyle>): void;                                                    // [D]
  setShapes(shapes: DrawShape[]): void;
  undo(): void; redo(): void; clear(): void; deleteSelected(): void;
  exportJSON(): string;
  importJSON(json: string): { version: number; dropped: number } | undefined;                      // [≠]
}
```

### `PageAnnotationLayer` (one engine per page)

```tsx
const PageAnnotationLayer: React.FC<PageAnnotationLayerProps>;

interface PageAnnotationLayerProps {
  pageWidth: number; pageHeight: number;          // native units (PDF points)
  scale: number;                                  // a change resizes in place; history kept
  textLayerRef?: React.RefObject<HTMLElement | null>;
  textLayerElement?: HTMLElement | null;
  shapes?: DrawShape[];                           // page coordinates
  tool?: DrawTool; style?: ShapeStyle;
  textStyle?: Partial<TextStyle>;                 // the text tool's editor opens on the page       [D]
  enabled?: boolean; readOnly?: boolean;
  enablePing?: boolean; defaultActivationAnimation?: ActivationAnimationType;
  mergeHighlights?: boolean;
  usePool?: boolean;
  maxDevicePixelRatio?: number;                                                                     // [D]
  minStrokePx?: number;                                                                             // [D]
  onShapesChange?(shapes: DrawShape[]): void;     // no meta                                        [≠]
  onTextStyleChange?(style: TextStyle): void;                                                       // [D]
  onHistoryChange?(state: { canUndo: boolean; canRedo: boolean }): void;   // this page's history
  controllerRef?: React.MutableRefObject<PageAnnotationController | null>;
  className?: string; style_?: React.CSSProperties;
  // no pageId, document, selectionOptions, onSelectionChange                                      [≠]
}
```

### `PageAnnotationController`

```ts
function createPageAnnotationController(options: PageAnnotationControllerOptions): PageAnnotationController;

interface PageAnnotationControllerOptions {
  pageWidth: number; pageHeight: number; scale?: number;
  initialShapes?: DrawShape[]; initialTool?: DrawTool; initialStyle?: ShapeStyle;
  initialTextStyle?: Partial<TextStyle>;                                                            // [D]
  mergeHighlights?: boolean; readOnly?: boolean;
  enablePing?: boolean; defaultActivationAnimation?: ActivationAnimationType;
  maxDevicePixelRatio?: number; minStrokePx?: number;                                               // [D]
  // no document, pageId, selectionOptions                                                         [≠]
}

interface PageAnnotationEvents {
  shapesChange: (shapes: DrawShape[]) => void;                                                     // [≠]
  toolChange: (tool: DrawTool) => void;
  styleChange: (style: ShapeStyle) => void;
  textStyleChange: (style: TextStyle) => void;                                                     // [D]
  historyChange: (state: { canUndo: boolean; canRedo: boolean }) => void;
  selectionChange: (selectedIds: string[]) => void;
}

class PageAnnotationController {
  constructor(options: PageAnnotationControllerOptions);
  attach(canvas: HTMLCanvasElement, textLayer?: HTMLElement): void;   // creates a Doodl
  detach(): void;                                                     // destroys it
  destroy(): void;
  getScale(): number; getCanvas(): HTMLCanvasElement | null;
  setScale(scale: number): void;                                      // in place; history kept
  setMaxDevicePixelRatio(ratio: number | undefined): void;                                          // [D]
  setMinStrokePx(px: number | undefined): void;                                                     // [D]
  getShapes(): DrawShape[];
  setShapes(shapes: DrawShape[]): void;                                                             // [≠]
  addShape(shape: DrawShape, options?: { asEdit?: boolean }): void;   // plain: load, no step        [≠]
  updateShape(id: string, updates: Partial<DrawShape>): void;         // one step                     [D]
  updateShapes(updates: ShapeUpdate[]): void;                         // one step                     [D]
  clearShapes(): void; removeShape(id: string): void; deleteSelected(): void;
  getTool(): DrawTool; setTool(tool: DrawTool): void;
  getStyle(): ShapeStyle; setStyle(style: Partial<ShapeStyle>): void;
  getTextStyle(): TextStyle; setTextStyle(style: Partial<TextStyle>): void;                         // [D]
  setTextLayer(textLayer: HTMLElement): void; clearTextLayer(): void;
  undo(): boolean; redo(): boolean; canUndo(): boolean; canRedo(): boolean;   // this page's engine
  getSelectedIds(): string[]; select(ids: string[]): void;
  render(): void;
  ping(shapeId: string, options?: PingOptions): void;                                               // [≠]
  setReadOnly(readOnly: boolean): void; isReadOnly(): boolean;
  setEnablePing(enablePing: boolean): void; isPingEnabled(): boolean;
  setDefaultActivationAnimation(type: ActivationAnimationType): void;
  getDefaultActivationAnimation(): ActivationAnimationType;
  on<T extends keyof PageAnnotationEvents>(event: T, cb: PageAnnotationEvents[T]): void;
  off<T extends keyof PageAnnotationEvents>(event: T, cb: PageAnnotationEvents[T]): void;
  // no getDocument, getPageId, setPageSize                                                        [≠]
}
```

### Image marks **[D]**

```tsx
const ImageAnnotation: React.FC<ImageAnnotationProps>;   // one page controller over an <img>
interface ImageAnnotationProps {
  src: string; srcSet?: string; sizes?: string; alt: string;
  coordinateSpace?: "relative" | "pixels" | { width: number; height: number };   // default relative
  shapes?: DrawShape[]; onShapesChange?(shapes: DrawShape[]): void;
  tool?: DrawTool; shapeStyle?: ShapeStyle;
  strokeScaling?: "image" | "screen"; minStrokePx?: number;
  textStyle?: Partial<TextStyle>; onTextStyleChange?(style: TextStyle): void;
  onHistoryChange?(state: { canUndo: boolean; canRedo: boolean }): void;
  readOnly?: boolean; enabled?: boolean; enablePing?: boolean;
  defaultActivationAnimation?: ActivationAnimationType;
  width?: number | string; maxHeight?: number | string; zoom?: number;
  className?: string; style?: React.CSSProperties; children?: React.ReactNode;
  onLayout?(layout: ImageAnnotationLayout): void; annotationsLabel?: string;
  controllerRef?: React.RefObject<PageAnnotationController | null>;
  crossOrigin?, referrerPolicy?, loading?, decoding?, onLoad?(size): void;
}
function toImageDocument(shapes: DrawShape[], layout: ImageDocumentLayout): string;
function readImageDocument(json: string | unknown, target?: ImageSize): ImageDocument;
function rescaleShapes(shapes: DrawShape[], from: ImageSize, to: ImageSize): DrawShape[];
function toBoxes<F extends BoxFormat>(shapes: DrawShape[], layout: BoxesLayout, options: ToBoxesOptions<F>): /* boxes in COCO, VOC, YOLO, percent or W3C form */;
```

### Other names (same on both lines unless marked)

`TextEditor` (+ `TextEditorProps`, `TextEditorState`; develop added `textAlign` and `opacity` props),
`usePageAnnotation`, coordinate transforms (`canvasToPageCoords`, `pageToCanvasCoords`, `transformBounds`,
`transformPoint`, `transformShapeCoords`), the canvas pool (`CanvasPool`, `createCanvasPool`,
`annotationCanvasPool`; develop added `CanvasPool.resized`), tool definitions (`ANNOTATION_TOOL_DEFINITIONS`,
`getToolDefinition`, `getToolsByCategory`, `formatShortcut`, `getToolTooltip`, `useAnnotationShortcuts`,
`toToolItems`, `isDrawTool`, `DRAW_TOOL_ICONS`), and the older multi-page manager, **not deprecated on develop**:
`DocumentAnnotationManager`, `createDocumentAnnotationManager`, `useDocumentAnnotations`, `GlobalHistoryManager`,
`PerPageHistoryManager`, `DEFAULT_HISTORY_CONFIG` and their types (`HistoryState`, `HistoryMode`, `ViewMode`, ...).
Re-exports of the core: `Bounds`, `DrawShape`, `DrawTool`, `Point`, `ShapeStyle`, `TextStyle` **[D]**,
`GENERIC_FONT_FAMILIES` **[D]**, `DEFAULT_SHAPE_STYLE`, `registerBuiltinShapes`.

---

## 5. `@n-uf/doodl-react-pdf`

```tsx
const PdfAnnotationViewer: React.ForwardRefExoticComponent<PdfAnnotationViewerProps & React.RefAttributes<PdfAnnotationViewerHandle>>;

interface PdfAnnotationViewerProps {
  source: string | File | null; scale: number;
  viewMode?: "single" | "scroll"; currentPage?: number; onPageChange?(page: number): void;
  annotations?: Map<number, DrawShape[]>;                   // controlled, per page
  onAnnotationsChange?(page: number, shapes: DrawShape[]): void;
  tool?: DrawTool; style?: ShapeStyle;
  textStyle?: Partial<TextStyle>; onTextStyleChange?(style: TextStyle): void;                      // [D]
  annotationsEnabled?: boolean; readOnly?: boolean;
  enablePing?: boolean; defaultActivationAnimation?: ActivationAnimationType;
  mergeHighlights?: boolean;
  onPdfLoad?(numPages: number): void; onPdfError?(error: Error): void;
  onDimensionsChange?(dimensions: { width: number; height: number } | null): void;
  onHistoryChange?(state: { canUndo: boolean; canRedo: boolean }): void;   // single mode: the page shown [≠]
  controllerRef?: React.MutableRefObject<PageAnnotationController | null>; // single mode
  pageGap?: number; renderTextLayer?: boolean;
  loadingComponent?: React.ReactNode; errorComponent?: React.ReactNode;
  className?: string; style_?: React.CSSProperties;
  // no document, onSelectionChange                                                                [≠]
}
interface PdfAnnotationViewerHandle {
  prevPage(): void; nextPage(): void; goToPage(page: number): void;
  getCurrentPage(): number; getTotalPages(): number;
  // no getDocument                                                                                [≠]
}

const PdfAnnotationPage: React.FC<PdfAnnotationPageProps>;
interface PdfAnnotationPageProps {
  pageNumber: number; scale: number;
  shapes?: DrawShape[]; tool?: DrawTool; style?: ShapeStyle;
  textStyle?: Partial<TextStyle>; onTextStyleChange?(style: TextStyle): void;                      // [D]
  annotationsEnabled?: boolean; readOnly?: boolean;
  enablePing?: boolean; defaultActivationAnimation?: ActivationAnimationType;
  mergeHighlights?: boolean;
  onShapesChange?(shapes: DrawShape[]): void;
  onHistoryChange?(state: { canUndo: boolean; canRedo: boolean }): void;   // this page's history    [≠]
  onDimensionsChange?(d: { width: number; height: number }): void;
  onRenderSuccess?(page: PageRenderResult): void;
  onTextLayerChange?(element: HTMLElement | null): void;
  controllerRef?: React.MutableRefObject<PageAnnotationController | null>;
  renderTextLayer?: boolean; renderAnnotationLayer?: boolean;
  className?: string; style_?: React.CSSProperties;
  // no pageId                                                                                     [≠]
}

function usePdfFind(options: UsePdfFindOptions): UsePdfFindReturn;
// develop's head has the older hook: no wholeWord, truncated, truncatedPages, flush, refresh,
// FindMatchRef.startIndex or accept. The integration branch carries the newer hook (as in
// sdk-page-aware.md) onto develop.                                                                [≠]
```

Same on both lines: `usePdfAnnotations`, `usePdfTextLayer`, `usePdfTextLayerAuto`, `usePdfViewportScale`,
`useCyclingFitMode`, the fit helpers (`computeFit*Scale`, `resolveFitScale`, `nextPdfFitMode`, `PDF_FIT_*`), zoom
and find-bar class and style constants, `FindBar`, `ZoomControls`, `PdfDocument`, `configureDefaultPdfWorker`,
`pdfWorkerCdnUrl`, `pdfjs`, the text-layer helpers (`getAnnotationTextLayer`, `getAnnotationTextLayerForPage`,
`getAnnotationTextLayersByPage`, `PDF_TEXT_LAYER_SELECTOR`), `getAnnotationDisplayInfo` and the annotation type
labels. Develop has no `usePdfDocumentFile` **[≠]**.

---

## 6. `@n-uf/doodl-go`

The same 61 public names on both lines (the playground component `DoodleGo`, its blocks, themes and keyboard
shortcuts). On develop its PDF content runs one engine per page and reports one page's history.

## 7. `@n-uf/doodl-notes` **[D]** (private; a consumer of the engine, not an engine entry)

Its own API does not expose the engine. What it exposes that ties it to the core is the shape format: a note's
`shapes: DrawShape[]` (in anchor pixels) is part of its saved notes JSON (`@n-uf/doodl-notes/format`).
Entries: `.` (`mount`, `unmount`, `DEFAULT_TOGGLE_KEY`, anchors and viewport projection helpers, and the format),
`./format` (`parseNotes`, `serializeNotes`, `migrate`, `createNotesDocument`, `buildAgentBrief`, `NOTES_FORMAT`,
`NOTES_VERSION`, `NotesFormatError`, the note types), `./react` (`<DoodlNotes>`), `./embed.js` (a script tag).
What it calls on the engine is listed in consumer-needs.md.
