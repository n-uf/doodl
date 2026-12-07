# SDK: the page-aware line, as a consumer sees it

Signatures come from the type declarations generated from the page-aware line's source at 9b2a578 (2026-12-06), not
from READMEs. Private members are left out. Marks:

- **[P]**: exists on the page-aware line only.
- **[≠]**: exists on both lines with a different shape or meaning (the develop form is in sdk-develop.md).
- No mark: the same on both lines.

The core's published entry has 348 names. The line has no checked API report. Two entry files exist; this page
describes the one that is published (see section 9).

---

## 1. `@n-uf/doodl`: the standalone engine

On this line `Doodl` is a thin owner of three parts: a one-page `AnnotationDocument` (page id `"main"`), one
`PageView` on the canvas, and an input binding with keys heard on the whole window. Its public surface:

```ts
function createDoodl(canvas: HTMLCanvasElement, options?: DoodlOptions): Doodl;

interface DoodlOptions {
  initialState?: DrawingState;                 // read as at the fork: no envelope, no shape version   [≠]
  initialTool?: DrawTool;
  initialStyle?: ShapeStyle;
  backgroundColor?: string;
  scale?: number;
  readOnly?: boolean;
  enablePing?: boolean;
  defaultActivationAnimation?: ActivationAnimationType;
  textLayer?: HTMLElement;
  selectionOptions?: Omit<SelectionDriverOptions, "scale">;
  mergeHighlights?: boolean;                   // default true
  clampInput?: boolean;
  boundsPolicy?: BoundsPolicy;
  performanceConfig?: DoodlPerformanceConfig;  // no rendering.maxDevicePixelRatio                    [≠]
  // no initialTextStyle, minStrokePx, keyboard, touch; no history option (the document has one)  [≠]
}

interface DoodlEvents {
  shapesChange: (shapes: DrawShape[]) => void;          // once per committed change, not per move  [≠]
  selectionChange: (selectedIds: string[]) => void;
  toolChange: (tool: DrawTool) => void;
  styleChange: (style: ShapeStyle) => void;
  stateChange: (state: DrawingState) => void;
  historyChange: (state: { canUndo: boolean; canRedo: boolean }) => void;
  // no textStyleChange                                                                            [≠]
}

interface PingOptions {                                                                            // [≠]
  type?: ActivationAnimationType;
  duration?: number;
  color?: [number, number, number];
  fill?: [number, number, number];             // [P]
  timing?: PingTiming;                         // [P] type not exported from the published entry
  stagger?: number;                            // [P] ms between shapes of a multi-shape ping
  order?: PingOrder;                           // [P] type not exported from the published entry
  reducedMotion?: boolean;                     // [P]
}

class Doodl {
  constructor(canvas: HTMLCanvasElement, options?: DoodlOptions);
  destroy(): void;
  getDocument(): AnnotationDocument;           // the one-page document behind it                    [P]

  getShapes(): DrawShape[];
  getAllShapes(): DrawShape[];
  setShapes(shapes: DrawShape[]): void;        // keeps the selection of ids that still exist        [≠]
  setShapesByBehavior(preset: ShapeBehaviorPreset, shapes: DrawShape[]): void;
  clearShapesByBehavior(preset: ShapeBehaviorPreset): void;
  addShape(shape: DrawShape): void;            // a host-given text is kept                           [≠]
  updateShape(id: string, updates: Partial<DrawShape>): void;                                        // [≠]
  // no updateShapes                                                                               [≠]
  removeShape(id: string): void;
  clearAll(): void;
  deleteSelected(): void;

  canUndo(): boolean; canRedo(): boolean;
  undo(): boolean; redo(): boolean;            // the document's transaction history                 [≠]
  clearHistory(): void;

  getSelectedIds(): string[]; select(ids: string[]): void; selectAll(): void; deselectAll(): void;

  ping(target: string | readonly string[], options?: PingOptions): void;                             // [≠]
  isPingEnabled(): boolean; setEnablePing(enablePing: boolean): void;
  getDefaultActivationAnimation(): ActivationAnimationType;
  setDefaultActivationAnimation(type: ActivationAnimationType): void;

  getTool(): DrawTool; setTool(tool: DrawTool): void;
  getStyle(): ShapeStyle; setStyle(style: Partial<ShapeStyle>): void;
  // no getTextStyle, setTextStyle, remeasureText                                                  [≠]

  getState(): DrawingState;                                                                         // [≠]
  setState(state: DrawingState): void;                                                              // [≠]
  exportJSON(): string;
  importJSON(json: string): void;              // no result                                           [≠]

  setScale(scale: number): void;
  // no setMaxDevicePixelRatio, setMinStrokePx                                                     [≠]
  setDimensions(width: number, height: number): void;
  getDimensions(): { width: number; height: number };
  setBackgroundColor(color: string): void;
  setReadOnly(readOnly: boolean): void; isReadOnly(): boolean;
  render(): void;
  setClampInput(clamp: boolean): void;
  setBoundsPolicy(policy: BoundsPolicy): void; getBoundsPolicy(): BoundsPolicy;
  setTextLayer(textLayer: HTMLElement): void; clearTextLayer(): void;
  hasTextLayer(): boolean; getTextLayer(): HTMLElement | null;

  on<T extends keyof DoodlEvents>(event: T, callback: DoodlEvents[T]): void;
  off<T extends keyof DoodlEvents>(event: T, callback: DoodlEvents[T]): void;
}
```

## 2. `@n-uf/doodl`: the document model **[P]**

```ts
function createAnnotationDocument(options?: AnnotationDocumentOptions): AnnotationDocument;

interface AnnotationDocumentOptions {
  pages?: readonly { id: PageIdInput; width: number; height: number }[];
  initialShapes?: Iterable<readonly [PageIdInput, readonly DrawShape[]]>;
  tool?: DrawTool;
  style?: ShapeStyle;
  readOnly?: boolean;
  history?: DocumentHistoryOptions | false;   // false: no history at all (read once; see decisions)
  warn?: (message: string) => void;
  now?: () => number;
}
interface DocumentHistoryOptions {
  mode?: DocumentHistoryMode;                 // "document" (one stack, default) | "per-page"
  maxEntries?: number;
  coalesceMs?: number;                        // joins steps with the same coalesceKey inside the window
}

type PageId = string;
type PageIdInput = PageId | number;
function toPageId(id: PageIdInput): PageId;
interface PageSize { width: number; height: number }
interface PageInfo extends PageSize { id: PageId }
type DocShape = DrawShape & { pageId: PageId };

class AnnotationDocument {
  constructor(options?: AnnotationDocumentOptions);
  on<K extends DocumentEventName>(event: K, handler: DocumentEvents[K]): () => void;   // returns unsubscribe
  off<K extends DocumentEventName>(event: K, handler: DocumentEvents[K]): void;

  // pages
  definePage(id: PageIdInput, size: PageSize): void;
  removePage(id: PageIdInput, options?: { discardShapes?: boolean }): void;
  getPageInfo(id: PageIdInput): PageInfo | undefined;
  getPageIds(): PageId[];
  getPageShapes(id: PageIdInput): readonly DocShape[];
  getPageVersion(id: PageIdInput): number;
  getAllShapes(): DocShape[];
  getShape(id: string): DocShape | undefined;
  pageOf(id: string): PageId | undefined;

  // shared settings
  get tool(): DrawTool;        setTool(tool: DrawTool): void;
  get style(): ShapeStyle;     setStyle(style: ShapeStyle): void;
  get readOnly(): boolean;     setReadOnly(readOnly: boolean): void;
  get activePageId(): PageId | null;   setActivePage(id: PageIdInput | null): void;

  // selection (one per document)
  getSelection(): DocumentSelection;
  isSelected(id: string): boolean;
  select(ids: readonly string[], options?: { mode?: SelectMode; origin?: string; keepActive?: boolean }): void;
  clearSelection(origin?: string): boolean;
  selectAll(options?: { pageId?: PageIdInput; origin?: string }): boolean;   // the active page by default
  click(target: ClickTarget, options?: ClickOptions): boolean;
  getSelectedOnPage(pageId: PageIdInput): DocShape[];

  // changes
  transact(label: string, fn: (tx: TransactionBuilder) => void, options?: TransactOptions): DocumentTransaction | null;
  setPageShapes(id: PageIdInput, shapes: readonly DrawShape[], options?: SetPageShapesOptions): boolean;
  deleteSelected(): boolean;
  amendTransaction(transactionId: number, patch: TransactionPatch | ((tx: TransactionBuilder) => void)): boolean;

  // history
  get undoCount(): number;  get redoCount(): number;
  historyState(): DocumentHistoryState;
  canUndo(pageId?: PageIdInput): boolean;  canRedo(pageId?: PageIdInput): boolean;
  undo(pageId?: PageIdInput): boolean;     redo(pageId?: PageIdInput): boolean;
  clearHistory(): void;

  // gestures (one at a time across all pages)
  get gesture(): DocumentGesture | null;
  beginGesture(pageId: PageIdInput, options?: GestureOptions): DocumentGesture | null;

  // views, locate, ping, commands
  attachView(pageId: PageIdInput, view: DocumentPageView): () => void;
  viewCount(pageId: PageIdInput): number;
  locate(id: string, options?: { ping?: boolean | DocumentPingOptions; select?: boolean }): boolean;
  ping(target: string | readonly string[], options?: DocumentPingOptions): boolean;
  pendingPingIds(pageId: PageIdInput): string[];
  command(command: DocumentCommand): boolean;
}

interface DocumentEvents {
  shapesChange: (pageId: PageId, shapes: readonly DocShape[], meta: ShapesChangeMeta) => void;
  change: (event: DocumentChangeEvent) => void;
  selectionChange: (event: DocumentSelectionChangeEvent) => void;
  historyChange: (state: DocumentHistoryState) => void;
  historyApplied: (event: HistoryAppliedEvent) => void;
  toolChange: (tool: DrawTool) => void;
  styleChange: (style: ShapeStyle) => void;
  readOnlyChange: (readOnly: boolean) => void;
  activePageChange: (pageId: PageId | null) => void;
  gestureChange: (gesture: GestureInfo | null) => void;
  gesturePreview: (event: GesturePreviewEvent) => void;
  locate: (event: LocateEvent) => void;
}
interface ShapesChangeMeta { origin: string; label: string | null; transactionId: number | null }
interface DocumentChangeEvent { pageIds: PageId[]; origin: string; transactionId: number | null }
interface HistoryAppliedEvent { kind: "undo" | "redo"; label: string; transactionId: number; pageIds: PageId[] }
interface GesturePreviewEvent { gestureId: number; pageId: PageId; kind: string; shapes: readonly DocShape[] }
interface LocateEvent { id: string; pageId: PageId; bounds: Bounds | null; ping: boolean }

interface ShapePatch { pageId: PageId; id: string; before: DocShape | null; after: DocShape | null; index: number }
interface DocumentTransaction {
  id: number; label: string; patches: ShapePatch[];
  selectionBefore: string[]; selectionAfter: string[];
  pageIds: PageId[]; origin: string; time: number; coalesceKey?: string;
}
interface DocumentHistoryState {
  readonly canUndo: boolean; readonly canRedo: boolean;
  readonly undoLabel: string | null; readonly redoLabel: string | null;
  readonly undoPageIds: readonly PageId[]; readonly redoPageIds: readonly PageId[];
}
type SelectMode = "replace" | "add" | "toggle";
interface DocumentSelection { readonly ids: readonly string[]; readonly byPage: ReadonlyMap<PageId, readonly string[]> }
interface DocumentSelectionChangeEvent extends DocumentSelection { origin: string }
type ClickTarget =
  | { kind: "shape"; id: string } | { kind: "paper"; pageId: PageIdInput }
  | { kind: "gap" } | { kind: "outside" };
interface ClickOptions { shift?: boolean; preserveGroup?: boolean }
interface GestureOptions { kind?: string; pointerId?: number | null; multiClick?: boolean }
interface GestureInfo { id: number; pageId: PageId; pointerId: number | null; kind: string; multiClick: boolean }
interface GestureCommitOptions { label?: string; select?: "new" | "keep" | readonly string[] }
interface DocumentGesture extends GestureInfo {
  readonly active: boolean; readonly points: readonly Point[]; readonly shapes: readonly DocShape[];
  setPreview(shapes: readonly DrawShape[]): void;
  addPoint(point: Point): void;
  commit(options?: GestureCommitOptions): DocumentTransaction | null;
  cancel(): void;
}
interface TransactionBuilder {
  add(pageId: PageIdInput, shape: DrawShape): void;
  update(shape: DrawShape, pageId?: PageIdInput): boolean;
  remove(id: string, pageId?: PageIdInput): boolean;
  get(id: string, pageId?: PageIdInput): DocShape | undefined;
  select(ids: readonly string[], mode?: SelectMode): void;
}
interface TransactOptions {
  origin?: string;          // reported in ShapesChangeMeta
  history?: boolean;        // false: applied, not recorded
  coalesceKey?: string;
  bypassReadOnly?: boolean;
  trackAll?: boolean;       // record shapes whose behaviour is untracked too
}
interface TransactionPatch {
  add?: readonly { pageId: PageIdInput; shape: DrawShape }[];
  update?: readonly (DrawShape | { pageId: PageIdInput; shape: DrawShape })[];
  remove?: readonly (string | { pageId: PageIdInput; id: string })[];
}
interface SetPageShapesOptions { history?: boolean; origin?: string }
interface DocumentPageView {
  invalidate?(): void;
  ping?(shapeId: string | readonly string[], options?: DocumentPingOptions): void;
}
interface DocumentPingOptions {
  type?: string; duration?: number; color?: [number, number, number]; fill?: [number, number, number];
  reducedMotion?: boolean; timing?: PingTiming; stagger?: number; order?: PingOrder;
}
type DocumentCommand =
  | "delete" | "undo" | "redo" | "escape" | "selectAll"
  | { nudge: readonly [number, number] } | { undo: PageIdInput } | { redo: PageIdInput };
```

## 3. `@n-uf/doodl`: the page view and the input binder **[P]**

```ts
function createPageView(doc: AnnotationDocument, pageId: PageIdInput, canvas: HTMLCanvasElement,
  options?: PageViewOptions): PageView;

interface PageViewOptions {
  scale?: number; textLayer?: HTMLElement | null; backgroundColor?: string;
  performanceConfig?: DoodlPerformanceConfig;
  selectionOptions?: Omit<SelectionDriverOptions, "scale">;
  mergeHighlights?: boolean; clampInput?: boolean; boundsPolicy?: BoundsPolicy;
  enablePing?: boolean; defaultActivationAnimation?: ActivationAnimationType;
  syncPageSize?: boolean;
}

class PageView {
  readonly document: AnnotationDocument;
  readonly pageId: PageId;
  readonly canvas: HTMLCanvasElement;
  constructor(doc: AnnotationDocument, pageId: PageIdInput, canvas: HTMLCanvasElement, options?: PageViewOptions);
  destroy(): void;
  getScale(): number; setScale(scale: number): void;
  setDimensions(width: number, height: number): void;
  getDimensions(): { width: number; height: number };
  getPageSize(): PageSize;
  setBackgroundColor(color: string): void;
  setClampInput(clamp: boolean): void;
  setBoundsPolicy(policy: BoundsPolicy): void; getBoundsPolicy(): BoundsPolicy;
  render(): void;
  containsTarget(target: Node | null): boolean;
  setTextLayer(textLayer: HTMLElement | null): void; getTextLayer(): HTMLElement | null;
  applyTextSelection(rects: Bounds[], text: string, info?: { textStale?: boolean; groupId?: string }): void;
  hitTest(point: Point): DocShape | null;
  ping(target: string | readonly string[], options?: DocumentPingOptions): void;
  isPingEnabled(): boolean; setEnablePing(enablePing: boolean): void;
  getDefaultActivationAnimation(): ActivationAnimationType;
  setDefaultActivationAnimation(type: ActivationAnimationType): void;
  cancel(): void;
  handleKey(key: string, modifiers: DrawModifiers): boolean;
  // also public, for the text-selection driver: getTextSelectionOptions, setTextSelectionPreview
}

function bindDocumentInput(doc: AnnotationDocument, root: HTMLElement | null,
  options?: DocumentInputOptions): () => void;          // returns unbind
interface DocumentInputOptions {
  keyTarget?: "root" | "window";   // where keys are heard; the standalone Doodl uses "window"
  extendedKeys?: boolean;          // select all and arrow nudge
  outside?: string;                // CSS selector: a press there deselects
  gapArea?: string;                // CSS selector: the space between pages
}
```

## 4. `@n-uf/doodl`: other differences in the core entry

```ts
interface DrawShape { /* as on develop, plus */ groupId?: string }     // one mark split over pages  [≠]
interface TextHighlightShape extends DrawShape {
  type: "text-highlight"; rects: Bounds[]; text: string; anchor?: TextHighlightAnchor;
  textStale?: boolean;            // text no longer matches the rects; the host may refresh it     [≠]
}
function createTextHighlightShape(rects: Bounds[], text: string, style?: ShapeStyle,
  anchor?: TextHighlightAnchor, groupId?: string): TextHighlightShape;                              // [≠]

interface SelectionEndInfo { textStale?: boolean }                                                  // [P]
interface SelectionDriverCallbacks {
  onSelectionEnd: (rects: Bounds[], text: string, info?: SelectionEndInfo) => void;                 // [≠]
  /* others as on develop */
}
interface HighlightTextContext extends TextExtractionContext {                                      // [P]
  extractRectText?: (rect: Bounds) => string;   // how to re-read the text under one rect
}
function deriveTextFromRects(rects: Bounds[], ctx: HighlightTextContext): string | null;            // [P]
function refreshHighlightText(shape: TextHighlightShape, ctx: HighlightTextContext): TextHighlightShape; // [P]
interface HighlightMergeOptions { /* as on develop, plus */ textContext?: HighlightTextContext }     // [≠]

type FindTextAccept = (text: string, start: number, end: number) => boolean;                       // [P]
interface FindTextOptions { /* as on develop, plus */ accept?: FindTextAccept }                     // [≠]

// keys
type KeyboardCommand = "undo" | "redo" | "delete" | "escape";
type ExtendedKeyboardCommand = "selectAll" | { nudge: readonly [number, number] };                  // [P]
const KEYBOARD_NUDGE_STEP = 1;                                                                      // [P]
const KEYBOARD_NUDGE_STEP_SHIFT = 10;                                                               // [P]
interface KeyboardDriverCallbacks {
  onCommand?: (command: KeyboardCommand) => void;            // no return: the key is always taken  [≠]
  onExtendedCommand?: (command: ExtendedKeyboardCommand) => boolean;                                 // [P]
  onModifiersChange?: (modifiers: DrawModifiers) => void;
}
interface KeyboardDriverOptions {
  target?: EventTarget;
  disabled?: boolean;
  accept?: (event: KeyboardEvent) => boolean;   // a filter, used by the binder for its root          [P]
  history?: boolean;                            // false: undo and redo keys are not handled          [P]
  // no surface, isBusy                                                                            [≠]
}
function isEditableKeyboardTarget(target: EventTarget | null): boolean;   // no surface argument    [≠]

// pointer: MouseDriverOptions and callbacks as at the fork (no getLogicalSize, ownsTouch, onCancel) [≠]

// hit testing as at the fork: (point, shape, tolerance?, ctx?) with no view argument;
// tolerance in shape units. DEFAULT_HIT_TOLERANCE = 5, HANDLE_HIT_TOLERANCE = 4, HANDLE_SIZE = 8.  [≠]

// ping registry
type BuiltinActivationAnimation = "ping" | "locateFlash" | "pulse" | "ring" | "halo" | "spotlight" | "sweep"; // [≠]
function registerActivationAnimation(type: string, renderer: ActivationAnimationRenderer,
  layer?: ActivationLayerRenderer): void;      // draws once per frame for all shapes of a ping;
                                               // the type is not exported from the published entry // [≠]
interface ActivationAnimationFrame { /* as on develop, plus */ fill?: [number, number, number] }    // [≠]

// state: DrawingState as at the fork { version, shapes, metadata? }; no format, shapeVersion,
// SHAPE_VERSION, validateShapes, migrateShapes                                                     [≠]
```

Names only in this line's core entry **[P]**: `AnnotationDocument`, `AnnotationDocumentOptions`, `ClickOptions`,
`ClickTarget`, `DocShape`, `DocumentChangeEvent`, `DocumentCommand`, `DocumentEventName`, `DocumentEvents`,
`DocumentGesture`, `DocumentHistoryMode`, `DocumentHistoryOptions`, `DocumentHistoryState`, `DocumentInputOptions`,
`DocumentPageView`, `DocumentPingOptions`, `DocumentSelection`, `DocumentSelectionChangeEvent`,
`DocumentTransaction`, `ExtendedKeyboardCommand`, `FindTextAccept`, `GestureCommitOptions`, `GestureInfo`,
`GestureOptions`, `GesturePreviewEvent`, `HighlightTextContext`, `HistoryAppliedEvent`, `KEYBOARD_NUDGE_STEP`,
`KEYBOARD_NUDGE_STEP_SHIFT`, `LocateEvent`, `PageId`, `PageIdInput`, `PageInfo`, `PageSize`, `PageView`,
`PageViewOptions`, `SelectMode`, `SelectionEndInfo`, `SetPageShapesOptions`, `ShapePatch`, `ShapesChangeMeta`,
`TransactOptions`, `TransactionBuilder`, `TransactionPatch`, `bindDocumentInput`, `createAnnotationDocument`,
`createPageView`, `deriveTextFromRects`, `refreshHighlightText`, `toPageId` (51 names).

Names missing here that develop has: `TextStyle`, `DEFAULT_TEXT_TOOL_STYLE`, `GENERIC_FONT_FAMILIES`,
`SHAPE_VERSION`, `validateShapes`, `migrateShapes`, `extractTextFromBounds`, `ExtractTextOptions`, `TextSnapMode`.

---

## 5. `@n-uf/doodl-react`

### Document hooks **[P]**

```tsx
function useAnnotationDocument(options?: UseAnnotationDocumentOptions): AnnotationDocument;
interface UseAnnotationDocumentOptions {
  document?: AnnotationDocument;               // use this one instead of creating
  pages?: readonly { id: PageIdInput; width: number; height: number }[];
  history?: DocumentHistoryOptions | false;
  shapes?: ReadonlyMap<PageIdInput, readonly DrawShape[]>;
  tool?: DrawTool; style?: ShapeStyle; readOnly?: boolean;
  onShapesChange?: (pageId: PageId, shapes: DrawShape[], meta: ShapesChangeMeta) => void;
  onSelectionChange?: (event: DocumentSelectionChangeEvent) => void;
  onHistoryChange?: (state: DocumentHistoryState) => void;
}
function useAnnotationDocumentRoot(doc?: AnnotationDocument | null,
  options?: DocumentInputOptions): (element: HTMLElement | null) => void;   // a ref callback for the root
function AnnotationDocumentProvider(props: AnnotationDocumentProviderProps): React.ReactElement;
interface AnnotationDocumentProviderProps extends UseAnnotationDocumentOptions { children?: React.ReactNode }
function useAnnotationDocumentContext(): AnnotationDocument | null;
function useDocumentSelection(doc: AnnotationDocument | null | undefined): DocumentSelection;
function useDocumentHistory(doc: AnnotationDocument | null | undefined): DocumentHistoryState;
```

Type re-exports of the core: `AnnotationDocument`, `DocShape`, `DocumentHistoryState`, `DocumentSelection`,
`DocumentSelectionChangeEvent`, `PageId`, `ShapesChangeMeta`.

### `<Doodl>` and `useDoodl`

```tsx
interface DoodlProps extends UseDoodlOptions {
  width: number; height: number;               // required                                          [≠]
  className?, style?, withTextLayer?, textLayerContent?, textLayerClassName?, textLayerStyle?;
}
interface DoodlRef {
  doodl, canvas, textLayer, shapes, tool, style, selectedIds, canUndo, canRedo,
  setTool, setStyle, setShapes, undo, redo, clear, deleteSelected, exportJSON,
  importJSON(json: string): void;                                                                   // [≠]
  // no textStyle, setTextStyle, getTextStyle                                                      [≠]
}
interface UseDoodlOptions extends Omit<DoodlOptions, "initialState" | "textLayer"> {
  width?: number; height?: number; initialShapes?: DrawShape[];
  onShapesChange?, onSelectionChange?, onToolChange?, onStyleChange?, onHistoryChange?;
  // no sizeRef, keyboard, textStyle, onTextStyleChange                                            [≠]
}
interface UseDoodlReturn {
  /* as DoodlRef, plus canvasRef and textLayerRef; no doodlRef, textStyle, setTextStyle */         // [≠]
}
```

### `PageAnnotationLayer` (a page view of a shared or private document)

```tsx
interface PageAnnotationLayerProps {
  pageId?: PageIdInput;                        // which page of the document                         [P]
  document?: AnnotationDocument;               // shared; omitted: a private one-page document       [P]
  pageWidth: number; pageHeight: number; scale: number;
  textLayerRef?: React.RefObject<HTMLElement | null>;
  textLayerElement?: HTMLElement | null;
  shapes?: DrawShape[];
  tool?: DrawTool; style?: ShapeStyle;
  enabled?: boolean; readOnly?: boolean;
  enablePing?: boolean; defaultActivationAnimation?: ActivationAnimationType;
  mergeHighlights?: boolean;
  selectionOptions?: Omit<SelectionDriverOptions, "scale">;                                         // [P]
  usePool?: boolean;
  onShapesChange?: (shapes: DrawShape[], meta?: ShapesChangeMeta) => void;                          // [≠]
  /** @deprecated inside a document: use useDocumentHistory(doc) */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;                       // [≠]
  onSelectionChange?: (selectedIds: string[]) => void;                                              // [P]
  controllerRef?: React.MutableRefObject<PageAnnotationController | null>;
  className?: string; style_?: React.CSSProperties;
  // no textStyle, maxDevicePixelRatio, minStrokePx, onTextStyleChange                             [≠]
}
```

### `PageAnnotationController` (a facade over a page view)

```ts
interface PageAnnotationControllerOptions {
  document?: AnnotationDocument; pageId?: PageIdInput;                                              // [P]
  pageWidth: number; pageHeight: number; scale?: number;
  initialShapes?: DrawShape[]; initialTool?: DrawTool; initialStyle?: ShapeStyle;
  mergeHighlights?: boolean;
  selectionOptions?: Omit<SelectionDriverOptions, "scale">;                                         // [P]
  readOnly?: boolean; enablePing?: boolean; defaultActivationAnimation?: ActivationAnimationType;
}
interface PageAnnotationEvents {
  shapesChange: (shapes: DrawShape[], meta?: ShapesChangeMeta) => void;                             // [≠]
  toolChange, styleChange, historyChange, selectionChange;   // no textStyleChange                 [≠]
}
class PageAnnotationController {
  constructor(options: PageAnnotationControllerOptions);
  attach(canvas: HTMLCanvasElement, textLayer?: HTMLElement): void;   // creates a PageView
  detach(): void; destroy(): void;
  getDocument(): AnnotationDocument | null;                                                         // [P]
  getPageId(): PageId;                                                                              // [P]
  getScale(): number; getCanvas(): HTMLCanvasElement | null; setScale(scale: number): void;
  setPageSize(pageWidth: number, pageHeight: number): void;                                         // [P]
  getShapes(): DrawShape[];
  setShapes(shapes: DrawShape[], options?: { origin?: string }): void;   // not recorded             [≠]
  addShape(shape: DrawShape): void;                                                                 // [≠]
  // no updateShape, updateShapes                                                                  [≠]
  clearShapes(): void; removeShape(id: string): void; deleteSelected(): void;
  getTool(), setTool(), getStyle(), setStyle();   // the document's, shared by all pages            [≠]
  setTextLayer(textLayer: HTMLElement): void; clearTextLayer(): void;
  undo(): boolean; redo(): boolean; canUndo(): boolean; canRedo(): boolean;   // the document's      [≠]
  getSelectedIds(): string[]; select(ids: string[]): void;
  render(): void;
  ping(target: string | readonly string[], options?: PingOptions): void;                             // [≠]
  setReadOnly, isReadOnly, setEnablePing, isPingEnabled,
  setDefaultActivationAnimation, getDefaultActivationAnimation, on, off;
}
```

### Other names

As on develop, except: no `ImageAnnotation` family, `toBoxes`, box types, `toImageDocument`, `readImageDocument`,
`rescaleShapes`, `TextStyle` or `GENERIC_FONT_FAMILIES` re-exports **[≠]**. The older multi-page manager
(`DocumentAnnotationManager`, `useDocumentAnnotations`, `GlobalHistoryManager`, `PerPageHistoryManager`, the
history config types) is still exported, but **deprecated**: the manager is an adapter over an `AnnotationDocument`
(`manager.document`), and `GlobalHistoryManager` is no longer used by it **[≠]**.

---

## 6. `@n-uf/doodl-react-pdf`

```tsx
interface PdfAnnotationViewerProps {
  /* as on develop, minus textStyle and onTextStyleChange, plus: */
  document?: AnnotationDocument;               // all pages share it; omitted: the viewer makes one  [P]
  onHistoryChange?: (state: DocumentHistoryState) => void;   // the document's history               [≠]
  onSelectionChange?: (event: DocumentSelectionChangeEvent) => void;                                // [P]
}
interface PdfAnnotationViewerHandle {
  prevPage(), nextPage(), goToPage(page), getCurrentPage(), getTotalPages();
  getDocument(): AnnotationDocument;                                                                // [P]
}
interface PdfAnnotationPageProps {
  /* as on develop, minus textStyle and onTextStyleChange, plus: */
  pageId?: string | number;                                                                         // [P]
  /** @deprecated inside a document the history belongs to the document */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;                       // [≠]
}

function usePdfFind(options: UsePdfFindOptions): UsePdfFindReturn;
interface UsePdfFindOptions {
  pages: number[];
  getTextLayer: (page: number) => HTMLElement | null;
  getScale: (page: number) => number;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  debounceMs?: number;
  maxMatchesPerPage?: number;
  accept?: FindTextAccept;                     // keep or drop each candidate match
  matchStyle?: ShapeStyle;
  activeMatchStyle?: ShapeStyle;
}
interface UsePdfFindReturn {
  query: string; setQuery(query: string): void;
  caseSensitive: boolean; setCaseSensitive(value: boolean): void;
  wholeWord: boolean; setWholeWord(value: boolean): void;
  matches: FindMatchRef[]; activeIndex: number; activeMatch: FindMatchRef | null;
  locateToken: number;
  next(): void; prev(): void; clear(): void;
  getShapesForPage(page: number): DrawShape[];
  isSearching: boolean; truncated: boolean; truncatedPages: number[];
  flush(): boolean; refresh(): void;
}
interface FindMatchRef { page: number; matchIndexOnPage: number; startIndex: number; shapeId: string; text: string }

function usePdfDocumentFile(source: PdfSource): string | null;                                      // [P]
```

The find hook in this form is also on the integration branch, so it is not a reason to pick either line. Develop's
head has the older hook (no `wholeWord`, `truncated*`, `flush`, `refresh`, `startIndex`, `accept`).

## 7. `@n-uf/doodl-go`

The same 61 public names. Its PDF content shares one document across pages.

## 8. `@n-uf/doodl-notes`

Not on this line.

## 9. Entry-file drift (a defect on this line)

The core package has two entry files. The published one (used above) and an unpublished `index` file disagree:
`PingTiming`, `PingOrder`, the `ActivationLayer*` types and `getActivationLayerRenderer` are exported only from the
unpublished one. So `PingOptions.timing` and `.order` take types a consumer cannot name. Develop deleted its second
entry file and checks the published names against a committed report; this line has neither check.
