/**
 * The canonical contracts of `@n-uf/doodl` v2: every type two slices share, and nothing that runs.
 *
 * Source: the v2 architecture council's ruling, sections 4 and 5 and the Round 2 hybrid. Every slice
 * (`kernel`, `view`, `shapes`, `text-layer`, `history`, `keyboard`, `effects`, `export`, `state`)
 * imports its types from here with `import type`, so no slice pulls another one's code in through a type.
 *
 * Laws that hold for every type below:
 * - Lengths are page units (`scale = 1`) unless a name or comment says CSS pixels. A view owns scale and offset.
 * - Angles are radians in (-π, π], clockwise on screen (y points down), stored shapes included. (v1 stored
 *   degrees; the v1 reader in `state` converts them.)
 * - Records are immutable. A changed shape is a new object, so an object can be a `WeakMap` cache key.
 */

// =============================================================================
// IDS AND GEOMETRY
// =============================================================================

export type PageId = string;
/** Ordered by creation: comparing two ids as strings compares when they were made. */
export type ShapeId = string;
/** Who an ephemeral entry belongs to: `"local"`, `"peer:<id>"`, `"pending-text-selection"`, or a host's own. */
export type ActorId = string;
export type ToolId = string;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** An axis-aligned box, by its top left corner. */
export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A box turned about its own centre. */
export interface OrientedBox {
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
  /** Radians in (-π, π]. */
  readonly rotation: number;
}

// =============================================================================
// STYLE
// =============================================================================

export type BlendMode = "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten";
export type StrokeAlign = "center" | "outside" | "inside";

export interface ShapeOutlineGlow {
  readonly color: string;
  /** CSS pixels (default 12). */
  readonly blur?: number;
}

/** A second line outside the shape, a selection accent for instance. */
export interface ShapeOutline {
  readonly stroke: string;
  readonly strokeWidth?: number;
  /** Gap between the shape and the line's inner edge (default 0). */
  readonly offset?: number;
  readonly strokeOpacity?: number;
  readonly strokeDash?: readonly number[];
  readonly glow?: ShapeOutlineGlow;
  /** `"ring"` (default): the whole line. `"corner-bracket"`: four L-shaped corner marks. */
  readonly style?: "ring" | "corner-bracket";
  /** Length of a corner mark's arms (default 10), at most half the shorter side. */
  readonly armLength?: number;
}

/** A drop shadow. All lengths are CSS pixels, as in CSS `box-shadow`. */
export interface ShapeShadow {
  readonly color: string;
  readonly blur?: number;
  readonly offsetX?: number;
  readonly offsetY?: number;
}

/** What is painted first and what over it, as `paint-order` of CSS and SVG. */
export type PaintOrder = "fill-stroke" | "stroke-fill";

export interface ShapeStyle {
  /** A CSS colour, or `"none"`. */
  readonly fill?: string;
  readonly fillOpacity?: number;
  /** A CSS colour, or `"none"`. */
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly strokeOpacity?: number;
  readonly strokeDash?: readonly number[];
  readonly strokeDashOffset?: number;
  /** Rects and ellipses; other shapes draw `"center"` (the default). */
  readonly strokeAlign?: StrokeAlign;
  /**
   * Texts, on a canvas and in an SVG; other shapes draw the fill before the stroke, `"fill-stroke"` (the default).
   * With `"stroke-fill"` the stroke is a halo around the letters and covers nothing of them.
   */
  readonly paintOrder?: PaintOrder;
  /** Stroke widths, dashes, corner radius and outline are CSS pixels, the same at every scale. */
  readonly screenSpaceStroke?: boolean;
  readonly strokeLineCap?: "butt" | "round" | "square";
  readonly strokeLineJoin?: "bevel" | "miter" | "round";
  readonly miterLimit?: number;
  readonly cornerRadius?: number;
  readonly outline?: ShapeOutline;
  readonly shadow?: ShapeShadow;
  readonly blendMode?: BlendMode;
}

/** The style the text tool gives new text. `color` and `opacity` become the shape's fill. */
export interface TextStyle {
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly fontWeight: "normal" | "bold" | number;
  readonly fontStyle: "normal" | "italic";
  readonly textAlign: "left" | "center" | "right";
  /** Not set: new text takes the drawing style's fill. */
  readonly color?: string;
  readonly opacity: number;
}

// =============================================================================
// BEHAVIOR
// =============================================================================

export type ShapeStyleMode = "normal" | "muted" | "ghost" | "glass";

/** How a shape takes part in the document. */
export interface ShapeBehavior {
  /** Written by `serializeState`. */
  readonly persisted: boolean;
  readonly selectable: boolean;
  /** Can be moved, resized, turned and restyled by the user. */
  readonly editable: boolean;
  /** Its changes are part of transactions' undo. */
  readonly tracked: boolean;
  readonly deletable: boolean;
  /**
   * A click on it fires `shapeClick`, also in a read-only view, while it is locked, or when it is not `selectable`
   * (default `false`).
   */
  readonly clickable?: boolean;
  /** Paint tier: a higher one is on top. The order inside a tier is the page's order. */
  readonly zOrder: number;
  readonly styleMode: ShapeStyleMode;
}

export type ShapeBehaviorPreset = "interactive" | "backdrop" | "staged" | "anchored" | "pinned" | "transient";
export type ShapeBehaviorValue = ShapeBehaviorPreset | ShapeBehavior;

// =============================================================================
// SHAPES
// =============================================================================

/** What every shape has. A custom shape extends it with its own geometry. */
export interface BaseShape<TType extends string = string> {
  readonly id: ShapeId;
  readonly type: TType;
  readonly style: ShapeStyle;
  /** Default `"interactive"`. */
  readonly behavior?: ShapeBehaviorValue;
  readonly text?: string;
  /** Shapes with the same group id are selected, moved and ordered together (flat: no groups in groups). */
  readonly groupId?: string;
  readonly locked?: boolean;
  readonly hidden?: boolean;
  /** The host's own data. Kept as it is, also through a save. */
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface RectShape extends BaseShape<"rect"> {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** About the centre. */
  readonly rotation?: number;
}

export interface EllipseShape extends BaseShape<"ellipse"> {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly rotation?: number;
}

export type LineHead = "none" | "arrow";

/** A straight line, or with `control` a quadratic curve. */
export interface LineShape extends BaseShape<"line"> {
  readonly start: Point;
  readonly end: Point;
  /** The curve's control point. Left out: straight. */
  readonly control?: Point;
  /** Default `"none"`. */
  readonly startHead?: LineHead;
  /** Default `"none"`. */
  readonly endHead?: LineHead;
}

export interface FreehandShape extends BaseShape<"freehand"> {
  readonly points: readonly Point[];
  readonly closed: boolean;
  /** `"smooth"` (default): curves through the middles. `"linear"`: straight segments. */
  readonly pathMode?: "smooth" | "linear";
  /** Pen pressure, one per point, 0 to 1 with two decimals. Left out for a mouse. */
  readonly pressures?: readonly number[];
}

/** A closed polygon. */
export interface PolygonShape extends BaseShape<"polygon"> {
  readonly points: readonly Point[];
}

/** The box behind a text, a callout or a pill. */
export interface TextBox {
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly cornerRadius?: number;
  readonly padding?: number;
}

export interface TextShape extends BaseShape<"text"> {
  /** `\n` starts a new line. */
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly fontSize: number;
  readonly fontFamily: string;
  readonly fontWeight?: "normal" | "bold" | number;
  readonly fontStyle?: "normal" | "italic";
  readonly textAlign?: "left" | "center" | "right";
  readonly textBaseline?: "top" | "middle" | "bottom";
  /** Words wrap at this width. The text is never squeezed. */
  readonly maxWidth?: number;
  /** A multiple of `fontSize` (default 1.25). */
  readonly lineHeight?: number;
  readonly rotation?: number;
  readonly box?: TextBox;
}

export type TextMarkupKind = "highlight" | "underline" | "strikeout" | "squiggly";

/** Where marked text is in its layer's text, to find it again. */
export interface TextAnchor {
  readonly containerId?: string;
  readonly startOffset: number;
  readonly endOffset: number;
}

/** Marked text of a DOM text layer (v1's `text-highlight`). */
export interface TextMarkupShape extends BaseShape<"text-markup"> {
  readonly kind: TextMarkupKind;
  /** One box per line of text. */
  readonly rects: readonly Bounds[];
  readonly text: string;
  readonly anchor?: TextAnchor;
  /** A part was erased while the text layer was not there, so `text` may hold more than is marked. */
  readonly textStale?: boolean;
}

/** What `createRect` and its siblings take: the shape's fields, with an id and a style only if you have them. */
export type ShapeInit<TShape extends BaseShape> = Omit<TShape, "id" | "type" | "style"> & {
  readonly id?: ShapeId;
  readonly style?: ShapeStyle;
};

// =============================================================================
// SHAPE DEFINITIONS
// =============================================================================

export interface DrawModifiers {
  readonly shift: boolean;
  /** Ctrl, or Cmd on a Mac. */
  readonly ctrl: boolean;
  readonly alt: boolean;
}

/** Measures one line of text. Without one, text is laid out with a built-in table of character widths. */
export interface TextMeasurer {
  /** Width in page units of `text` in the CSS `font`. */
  measureWidth(text: string, font: string): number;
}

export interface HitTestResult {
  readonly hit: boolean;
  readonly part?: "fill" | "stroke";
}

/** One change of a shape's geometry. */
export type TransformOp =
  | { readonly kind: "translate"; readonly dx: number; readonly dy: number }
  | { readonly kind: "resizeOBB"; readonly box: OrientedBox; readonly flipX: boolean; readonly flipY: boolean }
  | { readonly kind: "rotate"; readonly origin: Point; readonly deltaRad: number }
  | { readonly kind: "scale"; readonly origin: Point; readonly sx: number; readonly sy: number };

/** A handle a shape puts on itself: a polygon's vertex, a line's end or bend. */
export interface HandleDef {
  readonly id: string;
  readonly point: Point;
  readonly kind: "vertex" | "control" | "midpoint";
  /** A CSS cursor. */
  readonly cursor?: string;
}

export interface ShapeCapabilities {
  readonly rotatable?: boolean;
  readonly resizable?: boolean;
  /** `false`: no box around the selected shape, only its own handles (a line). */
  readonly boxHandles?: boolean;
  /** What a double click opens. */
  readonly editModes?: readonly ("vertex" | "text")[];
}

/** Paints a text markup in place of the crisp default. `organicMarker()` makes one. */
export type MarkupRenderer = (ctx: CanvasRenderingContext2D, shape: TextMarkupShape, renderCtx: ShapeRenderContext) => void;

/** What a document or a paint call sets for all its shapes. */
export interface RenderConfig {
  readonly markupRenderer?: MarkupRenderer;
}

export interface ShapeRenderContext extends RenderConfig {
  /** CSS pixels per page unit. */
  readonly scale: number;
  /** Device pixels per CSS pixel (default 1). */
  readonly dpr?: number;
  /** The thinnest a stroke is drawn, in CSS pixels (default 0: no floor). */
  readonly minStrokePx?: number;
  /** Default `"normal"`. */
  readonly styleMode?: ShapeStyleMode;
  readonly measure?: TextMeasurer;
}

export interface SvgRenderContext extends RenderConfig {
  readonly measure?: TextMeasurer;
  /** An id that is unique in the file, for a filter or a clip path. */
  uniqueId(prefix: string): string;
}

/**
 * What one type of shape is, without how it is painted: its boxes, hits, changes, handles and validity. Enough for a
 * document on a server or in a worker, see `createModelSchema` of `@n-uf/doodl/models`.
 */
export interface ShapeModel<TType extends string = string, TShape extends BaseShape<TType> = BaseShape<TType>> {
  readonly type: TType;
  readonly capabilities?: ShapeCapabilities;
  /** The box the selection frame and its handles follow. */
  getOBB(shape: TShape, measure?: TextMeasurer): OrientedBox;
  /** Bounds of everything that is painted: turned, with stroke, outline and shadow. */
  getAABB(shape: TShape, measure?: TextMeasurer): Bounds;
  /** `tolerance` is in page units. */
  hitTest(shape: TShape, point: Point, tolerance: number, measure?: TextMeasurer): HitTestResult;
  applyTransform(shape: TShape, op: TransformOp, measure?: TextMeasurer): TShape;
  getHandles?(shape: TShape, editMode: "select" | "vertex"): readonly HandleDef[];
  applyHandle?(shape: TShape, handleId: string, point: Point, mods: DrawModifiers): TShape;
  /** `null`: this handle cannot be deleted. */
  deleteHandle?(shape: TShape, handleId: string): TShape | null;
  validate(raw: unknown): raw is TShape;
}

/** Any shape model. (Methods compare their parameters both ways, so every `ShapeModel` is one.) */
export type AnyShapeModel = ShapeModel<string, BaseShape>;

/** How one type of shape is painted, and nothing else: enough to show a drawing, see `createRenderer` of `@n-uf/doodl/render`. */
export interface ShapePainter<TType extends string = string, TShape extends BaseShape<TType> = BaseShape<TType>> {
  readonly type: TType;
  /** `ctx` is already in page units. */
  render(ctx: CanvasRenderingContext2D, shape: TShape, renderCtx: ShapeRenderContext): void;
}

/** Any shape painter. */
export type AnyShapePainter = ShapePainter<string, BaseShape>;

/**
 * Everything the engine needs to know about one type of shape: its model and its painter in one. Pure: no DOM is
 * read, and nothing is registered anywhere. It holds no tool, so a renderer that takes only shapes gets no input code.
 */
export interface ShapeDef<TType extends string = string, TShape extends BaseShape<TType> = BaseShape<TType>>
  extends ShapeModel<TType, TShape>,
    ShapePainter<TType, TShape> {
  readonly type: TType;
  /**
   * SVG markup in page units, for `toSVG` of `@n-uf/doodl/export`.
   *
   * - The built-in shapes leave it out on purpose: `toSVG()` knows how to write them by an internal symbol, so a
   *   bundle that does not export holds nothing of `/export`.
   * - A shape of your own says it here. Without it the shape is left out of the SVG.
   * - A copy of a built-in definition (`{ ...rectShape, … }`): a `toSVG` function of its own goes first, an own
   *   `toSVG: undefined` leaves the shape out, and one that does not name it is written as the built-in shape.
   */
  toSVG?(shape: TShape, renderCtx: SvgRenderContext): string;
}

/** Any shape definition. (Methods compare their parameters both ways, so every `ShapeDef` is one.) */
export type AnyShapeDef = ShapeDef<string, BaseShape>;

// =============================================================================
// SCHEMA
// =============================================================================

/** The shape a definition, or a model, defines. */
export type ShapeOf<TDef> = TDef extends { validate(raw: unknown): raw is infer TShape extends BaseShape } ? TShape : never;

/** The shape a painter paints. */
export type PaintedBy<TPainter> = TPainter extends { render(ctx: CanvasRenderingContext2D, shape: infer TShape extends BaseShape, renderCtx: ShapeRenderContext): void }
  ? TShape
  : never;

export interface PaintOptions extends Partial<ShapeRenderContext> {
  /** Shapes that are not painted, a dragged one's old place for instance. */
  readonly hidesIds?: ReadonlySet<ShapeId>;
}

export interface HitTestOptions {
  /** Page units (default 0). */
  readonly tolerance?: number;
  readonly measure?: TextMeasurer;
  /** Which shapes can be hit. Default: those that are not hidden and whose behavior is selectable. */
  readonly filter?: (shape: BaseShape) => boolean;
}

/**
 * A closed set of shape types that nobody paints: what a document needs of its schema, and no more. `createModelSchema`
 * of `@n-uf/doodl/models` makes one. A `Schema` is one too; `mountView` asks for that.
 */
export interface ModelSchema<TShape extends BaseShape = BaseShape> {
  readonly defs: readonly AnyShapeModel[];
  /** The model of a type, or `undefined` for one that is not in this schema. */
  getDef(type: string): AnyShapeModel | undefined;
  bounds(shape: TShape, measure?: TextMeasurer): Bounds;
  /** `null` for an empty list. */
  combinedBounds(shapes: readonly TShape[], measure?: TextMeasurer): Bounds | null;
  hitTest(shape: TShape, point: Point, options?: HitTestOptions): HitTestResult;
  /** The topmost shape at a point, in the reverse of the paint order. */
  findTopmost(shapes: readonly TShape[], point: Point, options?: HitTestOptions): TShape | null;
  transform<TOne extends TShape>(shape: TOne, op: TransformOp, measure?: TextMeasurer): TOne;
  validate(raw: unknown): raw is TShape;
}

/**
 * A closed set of shape types. It belongs to whoever made it: there is no list shared by the page.
 * All of its methods are pure, so a renderer needs no document.
 */
export interface Schema<TShape extends BaseShape = BaseShape> extends ModelSchema<TShape> {
  readonly defs: readonly AnyShapeDef[];
  /** The definition of a type, or `undefined` for one that is not in this schema. */
  getDef(type: string): AnyShapeDef | undefined;
  /** Paints in paint order: by the behavior's tier, then by place in the list. */
  render(ctx: CanvasRenderingContext2D, shapes: readonly TShape[], options?: PaintOptions): void;
}

/** A closed set of painters, to show shapes with and nothing else. `createRenderer` of `@n-uf/doodl/render` makes one. */
export interface ShapeRenderer<TShape extends BaseShape = BaseShape> {
  readonly painters: readonly AnyShapePainter[];
  /** The painter of a type, or `undefined` for one that is not in this renderer. */
  getPainter(type: string): AnyShapePainter | undefined;
  /** As `Schema.render`: in paint order, on a canvas that is in page units already. */
  render(ctx: CanvasRenderingContext2D, shapes: readonly TShape[], options?: PaintOptions): void;
  /**
   * As `paintShapes`: sets up the canvas for `scale`, `offset` (CSS pixels) and `dpr`, on top of what it is set to, and
   * wipes nothing. It has no `clip`: a painter does not know how far its shape reaches.
   */
  paint(ctx: CanvasRenderingContext2D, shapes: readonly TShape[], options?: PaintOptions & { readonly offset?: Point }): void;
}

/** The union of a schema's shapes: `type NotesShape = InferShape<typeof schema>`. */
export type InferShape<TSchema> = TSchema extends { validate(raw: unknown): raw is infer TShape extends BaseShape } ? TShape : never;

// =============================================================================
// CURSORS
// =============================================================================

/**
 * A cursor as a drawing, so the CSS cursor of this page and the pointer another person sees are one.
 * The box is 24 by 24 and the hotspot is on whole pixels.
 */
export interface CursorDescriptor {
  readonly viewBox: 24;
  readonly hotspot: readonly [x: number, y: number];
  /** The markup inside a 24 by 24 `<svg>`, in `color` where the drawing shows one. */
  svg(color?: string): string;
  /** The browser's own cursor, for where the drawing cannot show (default `"default"`). */
  readonly fallback?: string;
}

export type CursorName =
  | "select"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "freehand"
  | "highlighter"
  | "polygon"
  | "text"
  | "eraser"
  | "text-markup"
  | "text-erase";

/** The eight box handles and the rotate handle. */
export type HandleName = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "rotate";

// =============================================================================
// PATCHES, TRANSACTIONS
// =============================================================================

/**
 * One change of one shape, that can be undone. `before: null` adds, `after: null` removes, the same
 * object on both sides moves it in the order.
 *
 * A place in the order is given by a neighbour, not by an index: shapes that are not tracked come and
 * go between the others, and an index would drift.
 */
export interface ShapePatch<TShape extends BaseShape = BaseShape> {
  readonly pageId: PageId;
  readonly id: ShapeId;
  readonly before: TShape | null;
  readonly after: TShape | null;
  /** The tracked shape just below it in its paint tier before the change. `null`: it was the lowest. */
  readonly beforePrevId?: ShapeId | null;
  /** The same after the change. */
  readonly afterPrevId?: ShapeId | null;
  /** On the further pieces of a markup that was erased in its middle: the shape they were cut from. */
  readonly splitFromId?: ShapeId;
}

export interface DocumentTransaction<TShape extends BaseShape = BaseShape> {
  /** Goes up by at least one with every transaction of a document. */
  readonly id: number;
  readonly label: string;
  /**
   * Who made it: `"user"`, `"host"`, `"sync"` (brings the document to what a host's own state says, which knows of it
   * already), `"undo"`, `"redo"`, `"host-undo"` (the undo of a host that keeps its own), or a caller's own word.
   */
  readonly origin: string;
  /** Whether it is a step of undo, also for a host that keeps its own: `if (!tx.recordHistory) return`. */
  readonly recordHistory: boolean;
  readonly pageIds: readonly PageId[];
  readonly patches: readonly ShapePatch<TShape>[];
  readonly selectionBefore: readonly ShapeId[];
  readonly selectionAfter: readonly ShapeId[];
  /** Milliseconds since the epoch. */
  readonly time: number;
  /** Transactions with one key that follow each other closely are one step of undo. */
  readonly coalesceKey?: string;
}

export interface TransactOptions {
  /** Default `"host"`. The words that mean something are at `DocumentTransaction.origin`. */
  readonly origin?: string;
  /** Whether undo takes it back. Default: yes, but for the origins `"undo"`, `"redo"`, `"host-undo"` and `"sync"`. */
  readonly recordHistory?: boolean;
  readonly coalesceKey?: string;
}

/** The fields of a shape that can be changed. `id` and `type` stay. */
export type ShapeUpdate<TShape extends BaseShape> = TShape extends BaseShape ? Partial<Omit<TShape, "id" | "type">> : never;

/** Where `reorder` puts shapes: right above another one, or at the bottom of their tier with `null`. */
export type OrderTarget = ShapeId | null;

/** The changes a transaction can make. Reads show what was changed so far. */
export interface TransactionBuilder<TShape extends BaseShape = BaseShape> {
  get(id: ShapeId): TShape | undefined;
  /** On top of its paint tier. A shape with an id that is there replaces it, in its place. */
  add(pageId: PageId, shape: TShape, options?: { readonly splitFromId?: ShapeId }): void;
  update(id: ShapeId, changes: ShapeUpdate<TShape> | ((shape: TShape) => TShape)): void;
  remove(id: ShapeId): void;
  reorder(ids: readonly ShapeId[], above: OrderTarget): void;
  /** The selection after the transaction. */
  select(ids: readonly ShapeId[]): void;
}

// =============================================================================
// SNAPSHOTS
// =============================================================================

export interface DocumentSelection {
  /** In the order they were selected. */
  readonly ids: readonly ShapeId[];
  readonly byPage: ReadonlyMap<PageId, readonly ShapeId[]>;
}

export interface SelectionOptions {
  /** Who selects (default `"host"`), for `SelectionChangeEvent.origin`. */
  readonly origin?: string;
}

/** The selection as it is now, and who changed it. */
export interface SelectionChangeEvent extends DocumentSelection {
  /** `"user"`, `"host"`, or the origin of the transaction that changed it (see `DocumentTransaction.origin`). */
  readonly origin: string;
}

/** The shapes of a page in paint order. The same array until a shape of this page changes. */
export type PageSnapshot<TShape extends BaseShape = BaseShape> = readonly TShape[];

export interface HistorySnapshot {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
  /** The pages the next undo changes. */
  readonly undoPageIds: readonly PageId[];
  readonly redoPageIds: readonly PageId[];
}

/**
 * The committed state of a document, for `useSyncExternalStore`: the same object until something in
 * it changes. What moves with the pointer is not here; see `EphemeralEntry`.
 */
export interface DocumentSnapshot<TShape extends BaseShape = BaseShape> {
  /** Goes up with every new snapshot. */
  readonly version: number;
  /** The keys are in page order. */
  readonly pages: ReadonlyMap<PageId, PageSnapshot<TShape>>;
  readonly selection: DocumentSelection;
  readonly tool: ToolId | null;
  readonly style: ShapeStyle;
  readonly textStyle: TextStyle;
  readonly readOnly: boolean;
  readonly activePageId: PageId;
  readonly history: HistorySnapshot;
}

// =============================================================================
// EPHEMERAL LAYER
// =============================================================================

/**
 * What one actor shows on one page and nobody saves: a stroke that is being drawn, shapes that are
 * being dragged, another person's pointer. There is one entry per actor and page. It is in no
 * transaction, no undo and no saved file.
 */
export interface EphemeralEntry<TShape extends BaseShape = BaseShape> {
  readonly actorId: ActorId;
  readonly pageId: PageId;
  readonly kind: "draw" | "transform" | "text-selection" | "cursor" | "custom";
  /** Painted above the page's shapes. */
  readonly shapes?: readonly TShape[];
  /** Shapes of the page that are not painted while this entry is there. */
  readonly hidesIds?: readonly ShapeId[];
  readonly cursor?: {
    readonly point: Point;
    readonly tool?: ToolId;
    readonly color?: string;
    readonly label?: string;
  };
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface EphemeralStore<TShape extends BaseShape = BaseShape> {
  /** Puts the entry in the place of the one with its actor and page. */
  set(entry: EphemeralEntry<TShape>): void;
  get(actorId: ActorId, pageId: PageId): EphemeralEntry<TShape> | undefined;
  /** Without a page: everything of the actor. */
  clear(actorId: ActorId, pageId?: PageId): void;
}

// =============================================================================
// PLUGINS
// =============================================================================

/**
 * Undo and redo of one document. The document calls it; a host uses the document's own `undo` and
 * `redo`. It changes the document only through `applyPatches`, with the origin `"undo"` or `"redo"`,
 * and is not asked to record those.
 */
export interface HistoryController<TShape extends BaseShape = BaseShape> {
  /** Called once for every transaction with `recordHistory` that has a tracked change, after it is made. */
  record(transaction: DocumentTransaction<TShape>): void;
  /** `false`: there was nothing to undo. `pageId` counts in `"per-page"` mode only. */
  undo(pageId?: PageId): boolean;
  redo(pageId?: PageId): boolean;
  /** The same object until something in it changes. */
  getState(pageId?: PageId): HistorySnapshot;
  /**
   * Adds to a step it still holds. `commit` makes the changes and gives their patches; it is not
   * called when the step is gone, and the result is then `false`.
   */
  amend(transactionId: number, commit: () => readonly ShapePatch<TShape>[]): boolean;
  clear(pageId?: PageId): void;
}

export interface PingOptions {
  /** `"ping"`, `"locateFlash"`, `"pulse"`, `"halo"`, `"spotlight"`, or one of the plugin's own animations. */
  readonly type?: string;
  /** Milliseconds. */
  readonly duration?: number;
  readonly color?: readonly [r: number, g: number, b: number];
  /** A second colour, for the animations that fill something: `halo` (default: a lighter tint of `color`). */
  readonly fill?: readonly [r: number, g: number, b: number];
  /** With several targets: milliseconds between the start of one and of the next (default 0: together). */
  readonly stagger?: number;
  /** Which target is first: as they are given (default), or the topmost, and of those on one height the leftmost. */
  readonly order?: "given" | "reading";
  /** Default: what the person has asked the system for (`prefers-reduced-motion`). */
  readonly reducedMotion?: boolean;
}

/** What an animation is on: a shape, wherever it is by then, or a place on the page that is no shape. */
export type EffectTarget =
  | { readonly kind: "shape"; readonly shapeId: ShapeId; readonly bounds?: undefined }
  | { readonly kind: "bounds"; readonly bounds: Bounds; readonly shapeId?: undefined };

/** An animation that runs. It has a start time, so a view that is mounted later joins it where it is. */
export type ActiveEffect = EffectTarget & {
  readonly pageId: PageId;
  readonly type: string;
  /** On the clock of `performance.now()`. Still to come for one that waits for its turn (`PingOptions.stagger`). */
  readonly startTime: number;
  readonly duration: number;
  readonly color: readonly [r: number, g: number, b: number];
  readonly fill?: readonly [r: number, g: number, b: number];
  readonly reducedMotion?: boolean;
};

export interface EffectFrame {
  /** Progress, 0 to 1. */
  readonly t: number;
  /** The bounds of the shape or the place, in page units. */
  readonly bounds: Bounds;
  readonly color: readonly [r: number, g: number, b: number];
  readonly fill?: readonly [r: number, g: number, b: number];
  readonly scale: number;
  /** What the caller of `ping` said. Not set: ask the system (`prefers-reduced-motion`). */
  readonly reducedMotion?: boolean;
}

/** One target of an animation that paints a page as a whole. */
export interface EffectLayerItem {
  /** Another one each time the target is pinged. */
  readonly id: string;
  /** The same for the same shape or place. */
  readonly targetKey: string;
  /** In page units. */
  readonly bounds: Bounds;
  /** Progress, 0 to 1. */
  readonly t: number;
  readonly startTime: number;
  readonly duration: number;
  readonly color: readonly [r: number, g: number, b: number];
  readonly fill?: readonly [r: number, g: number, b: number];
}

/** What `EffectAnimation.renderLayer` paints from: all targets of one animation on one page. */
export interface EffectLayerFrame {
  readonly pageId: PageId;
  readonly pageSize: Size;
  /** Empty while an animation that asked for more frames settles. */
  readonly items: readonly EffectLayerItem[];
  readonly scale: number;
  readonly now: number;
  /** Milliseconds since this animation was last painted on this page, 100 at most; 0 for its first frame. */
  readonly dt: number;
  readonly reducedMotion: boolean;
  /** The animation's own, to keep something from frame to frame. It is of this document and page, and gone when the animation is over. */
  readonly state: Record<string, unknown>;
}

/** How an effect looks: painted target by target (`render`), as one layer over the page (`renderLayer`), or both. */
export interface EffectAnimation {
  /** Default length in milliseconds (default 1200). */
  readonly duration?: number;
  readonly color?: readonly [r: number, g: number, b: number];
  readonly fill?: readonly [r: number, g: number, b: number];
  readonly render?: (ctx: CanvasRenderingContext2D, frame: EffectFrame) => void;
  /**
   * Called once for a page and frame, before any `render`, so what it lays over the page is under them. `true`: paint
   * another frame, also when no target is left, until what it shows has faded out.
   */
  readonly renderLayer?: (ctx: CanvasRenderingContext2D, frame: EffectLayerFrame) => boolean | void;
}

/** The animations of one document. The document's `locate` and the views call it. */
export interface EffectsController {
  /** Plays an animation on a shape, or on several at once. An id that is there twice counts once. */
  ping(shapeIds: ShapeId | readonly ShapeId[], pageId: PageId, options?: PingOptions): void;
  /** The same on places that are no shapes, in page units: a search hit. */
  pingBounds(bounds: Bounds | readonly Bounds[], pageId: PageId, options?: PingOptions): void;
  /** Ends the animation of a shape, or without an id all of them. */
  clear(shapeId?: ShapeId): void;
  /** Also those that wait for their turn. */
  getActive(pageId: PageId): readonly ActiveEffect[];
  /**
   * Paints a page's animations at `now`. `true`: one still runs, so paint another frame. Without `pageSize` it is the
   * document's, else that of the canvas.
   */
  paint(ctx: CanvasRenderingContext2D, pageId: PageId, now: number, scale: number, pageSize?: Size): boolean;
}

/** What a plugin gives the document it is attached to. */
export interface PluginHandle<TShape extends BaseShape = BaseShape> {
  readonly history?: HistoryController<TShape>;
  readonly effects?: EffectsController;
  detach?(): void;
}

/**
 * An optional part of a document. One plugin object can be attached to several documents: it keeps its state per `attach`.
 * The schema of a document that no view shows can be a `ModelSchema`: then `doc.schema` has no `render` here either.
 */
export interface DocumentPlugin {
  readonly name: string;
  attach<TShape extends BaseShape>(doc: DoodlDocument<TShape>): PluginHandle<TShape>;
}

/** What `createHistory` makes. */
export interface HistoryPlugin extends DocumentPlugin {
  readonly name: "history";
  attach<TShape extends BaseShape>(doc: DoodlDocument<TShape, ModelSchema<TShape>>): PluginHandle<TShape>;
}

export interface HistoryOptions {
  /** `"document"` (default): one stack. `"per-page"`: `undo` and `redo` take a page. */
  readonly mode?: "document" | "per-page";
  /** Older steps are dropped (default 100). */
  readonly maxEntries?: number;
  /** How closely transactions with one `coalesceKey` follow each other to be one step (default 800 ms). */
  readonly coalesceMs?: number;
}

export interface EffectsOptions {
  /** What `ping` plays when it names no type (default `"ping"`, or with `createEffects` the first of `animations` if it has no such). */
  readonly defaultType?: string;
  /**
   * With `effectsPlugin` your own animations by name, beside the built-in ones or in their place; with `createEffects`
   * all there are. A function is one that only has a `render`.
   */
  readonly animations?: Readonly<Record<string, EffectAnimation | NonNullable<EffectAnimation["render"]>>>;
}

// =============================================================================
// TOOLS
// =============================================================================

/** A pointer on a page. */
export interface ToolPointerEvent {
  /** Page units. */
  readonly point: Point;
  /** The points the browser put into one event, oldest first; the last one is `point`. */
  readonly coalesced: readonly { readonly point: Point; readonly pressure: number }[];
  /** 0 to 1; 0.5 for a mouse. */
  readonly pressure: number;
  readonly pointerType: "mouse" | "touch" | "pen";
  readonly modifiers: DrawModifiers;
  /** 2 for the second press of a double click. */
  readonly clickCount: number;
}

/** What a tool works with: one page of one document, seen in one view. */
export interface ToolContext<TShape extends BaseShape = BaseShape> {
  readonly doc: DoodlDocument<TShape>;
  readonly pageId: PageId;
  readonly pageSize: Size | null;
  /** CSS pixels per page unit; divide a length in CSS pixels by it. */
  readonly scale: number;
  readonly measure: TextMeasurer;
  /** The style new shapes get: the document's, with the tool's `styleOverride`. */
  readonly style: ShapeStyle;
  readonly textStyle: TextStyle;
  /** Shows a preview: the local actor's ephemeral entry on this page. `null` takes it away. */
  preview(entry: Pick<EphemeralEntry<TShape>, "kind" | "shapes" | "hidesIds"> | null): void;
  /** Adds a finished shape under the view's bounds policy, in a transaction of the user. `false`: it was refused. */
  commit(shape: TShape, label?: string): boolean;
  /** Asks the host to open its text editor: on a shape, or at a point for new text. */
  editText(target: ShapeId | Point): void;
  /** Tells the document's `shapeClick` listeners that the user clicked a shape of this page. */
  emitShapeClick(shape: TShape, point: Point, modifiers: DrawModifiers): void;
}

/** A gesture that a press began. */
export interface ToolGesture {
  move?(event: ToolPointerEvent): void;
  /** A press while the gesture is open: the next point of a polygon. */
  down?(event: ToolPointerEvent): void;
  /** `"open"`: the gesture goes on after the release (a polygon). Otherwise it is over. */
  up(event: ToolPointerEvent): "done" | "open";
  /** Ends it and leaves nothing behind. */
  cancel(): void;
  /** Undo while it is open: takes back its last point. `false`: there is none, and the gesture is cancelled. */
  takeBack?(): boolean;
}

/** What a tool does with the text that is selected with it. */
export type TextToolAction =
  | { readonly action: "markup"; readonly kind: TextMarkupKind }
  | { readonly action: "erase"; readonly snap: "char" | "word" };

/** A tool, apart from the shape it draws. It keeps no state: a gesture does, and it is new with every press. */
export interface ToolDef<TId extends ToolId = ToolId> {
  readonly id: TId;
  readonly label: string;
  /** A suggestion for a toolbar's key. */
  readonly shortcut?: string;
  /** A drawing from `CURSORS` (`CURSORS.rect`), or a `CursorDescriptor` of your own. Left out: the browser's own cursor. */
  readonly cursor?: CursorDescriptor;
  /** The shape type it makes. The document's schema has to have it. */
  readonly shapeType?: string;
  readonly styleOverride?: ShapeStyle;
  /**
   * With this tool a press on the selection adjusts it, as the select tool would, and does not draw
   * (default `false`). A view's `selectionAdjustingTools` overrules it.
   */
  readonly adjustsSelection?: boolean;
  /**
   * Whether `ToolContext.commit` selects what this tool drew, whatever a press on the selection does. Default: it does
   * for a tool that adjusts the selection, by itself (`adjustsSelection`) or in this view (`selectionAdjustingTools`).
   */
  readonly selectOnCommit?: boolean;
  /** The tool selects text in the DOM text layer: `bindTextLayer` acts on it, and the view takes no pointer. */
  readonly textAction?: TextToolAction;
  /** Whether a touch here is the tool's. If not, the page scrolls. Default: always. */
  ownsTouch?(ctx: ToolContext, point: Point): boolean;
  /** `null`: the press does nothing. */
  begin?(ctx: ToolContext, event: ToolPointerEvent): ToolGesture | null;
  /** The CSS cursor at a point, where it is not the tool's own (a resize handle). */
  hoverCursor?(ctx: ToolContext, event: ToolPointerEvent): string | null;
  /** Paints above the page, in page units: the selection's frame and handles. */
  renderOverlay?(ctx2d: CanvasRenderingContext2D, ctx: ToolContext): void;
}

/** Where a dragged box should go, for `selectTool({ snap })`. */
export interface SnapResult {
  readonly dx: number;
  readonly dy: number;
}

export interface SelectToolOptions {
  /** Moves a box that is dragged or resized, before it is shown. */
  readonly snap?: (box: OrientedBox, ctx: ToolContext) => SnapResult;
}

// =============================================================================
// DOCUMENT
// =============================================================================

/** What happens to a shape that reaches over the edge of its page. */
export type BoundsPolicy = "constrain" | "reject" | "allow";

export interface PageInit<TShape extends BaseShape = BaseShape> {
  readonly id: PageId;
  /** Not known yet: leave it out. A page without a size has no edges. */
  readonly size?: Size;
  readonly shapes?: readonly TShape[];
}

export interface DocumentOptions<TShape extends BaseShape = BaseShape, TSchema extends ModelSchema<TShape> = Schema<TShape>> {
  /** Of `createSchema`; or of `createModelSchema`, for a document that no view shows. */
  readonly schema: TSchema;
  /** Default: one page, `"main"`. */
  readonly pages?: readonly PageInit<TShape>[];
  readonly tools?: readonly ToolDef[];
  /** Default: the first of `tools`. */
  readonly tool?: ToolId;
  readonly style?: ShapeStyle;
  readonly textStyle?: Partial<TextStyle>;
  readonly readOnly?: boolean;
  /** `createHistory()`, or `false` (default) for a host that keeps its own undo. */
  readonly history?: HistoryPlugin | false;
  readonly plugins?: readonly DocumentPlugin[];
  readonly renderConfig?: RenderConfig;
}

export type SelectMode = "replace" | "add" | "toggle";

export interface LocateOptions {
  /** Default `true`. */
  readonly select?: boolean;
  /** Plays an animation on the shape. Needs `effectsPlugin`. */
  readonly ping?: boolean | PingOptions;
}

/** A gesture a view has open, as the document knows it. */
export interface ActiveGesture {
  readonly pageId: PageId;
  cancel(): void;
  takeBack?(): boolean;
}

/** A click on a shape whose behavior is `clickable`: a press and a release without a drag. */
export interface ShapeClickEvent<TShape extends BaseShape = BaseShape> {
  readonly id: ShapeId;
  readonly pageId: PageId;
  readonly shape: TShape;
  /** Where the pointer was let go, in page units. */
  readonly point: Point;
  /** Of everything the shape paints, in page units: `view.toClient` says where to open a popover. */
  readonly bounds: Bounds;
  readonly modifiers: DrawModifiers;
}

/** Each is called after the change, when every read already gives the new state. */
export interface DocumentEvents<TShape extends BaseShape = BaseShape> {
  /** A transaction, also one of undo and redo. */
  change: DocumentTransaction<TShape>;
  /** Shapes were moved to follow the page (`reprojectPage`). Nothing to save, nothing to undo. */
  reproject: { readonly pageId: PageId };
  selectionChange: SelectionChangeEvent;
  /** The user clicked a shape that is `clickable`, in any view. What is selected by the click is selected already. */
  shapeClick: ShapeClickEvent<TShape>;
  toolChange: ToolId | null;
  styleChange: ShapeStyle;
  textStyleChange: TextStyle;
  historyChange: HistorySnapshot;
  /** Pages were added, removed or resized, or another one is active. */
  pagesChange: { readonly pageIds: readonly PageId[]; readonly activePageId: PageId };
  /** `locate` was called: a host scrolls to the shape. */
  locate: { readonly shapeId: ShapeId; readonly pageId: PageId };
}

/**
 * The shapes of one or many pages, the selection, the tool and the undo. It touches no DOM, so it
 * works on a server and in a worker. Any number of views show it, if its schema can paint: one of a `ModelSchema` is
 * a `DoodlDocument<TShape, ModelSchema<TShape>>`, which `mountView` does not take.
 */
export interface DoodlDocument<TShape extends BaseShape = BaseShape, TSchema extends ModelSchema<TShape> = Schema<TShape>> {
  readonly schema: TSchema;
  readonly tools: readonly ToolDef[];
  /** `false` with a host that keeps its own undo: `undo`, `redo` and `amendTransaction` do nothing. */
  readonly hasHistory: boolean;
  readonly effects: EffectsController | null;
  readonly ephemeral: EphemeralStore<TShape>;

  // Pages
  readonly pageIds: readonly PageId[];
  getPageSize(pageId: PageId): Size | null;
  /** Adds a page, or sets the size of one that is there. */
  setPage(pageId: PageId, size?: Size): void;
  /** Takes a page and its shapes away. Cannot be undone. */
  removePage(pageId: PageId): void;
  setActivePage(pageId: PageId): void;

  // Shapes
  getShape(id: ShapeId): TShape | undefined;
  getPageOf(id: ShapeId): PageId | undefined;
  /** The shapes of a page in paint order. The same array until a shape of this page changes. */
  getPageSnapshot(pageId: PageId): PageSnapshot<TShape>;
  /**
   * Makes changes as one step. `null`: nothing changed. When `fn` throws, nothing is changed and the
   * error goes on to the caller.
   */
  transact(label: string, fn: (tx: TransactionBuilder<TShape>) => void, options?: TransactOptions): DocumentTransaction<TShape> | null;
  /** Adds to a step that was made, so one undo takes both back. `false`: undo does not hold it any more. */
  amendTransaction(transactionId: number, fn: (tx: TransactionBuilder<TShape>) => void): boolean;
  /** Plays patches back or forward, in one transaction: the undo of a host that keeps its own. */
  applyPatches(patches: readonly ShapePatch<TShape>[], direction: "undo" | "redo", options?: { readonly origin?: string; readonly selection?: readonly ShapeId[] }): void;
  /** Moves the shapes of a page with the page under them: no transaction, no undo step, and a gesture goes on. */
  reprojectPage(pageId: PageId, mapShape: (shape: TShape) => TShape): void;

  // Order, in the shape's paint tier
  bringToFront(ids: readonly ShapeId[]): void;
  sendToBack(ids: readonly ShapeId[]): void;
  bringForward(ids: readonly ShapeId[]): void;
  sendBackward(ids: readonly ShapeId[]): void;

  // Undo
  undo(pageId?: PageId): boolean;
  redo(pageId?: PageId): boolean;
  canUndo(pageId?: PageId): boolean;
  canRedo(pageId?: PageId): boolean;
  historyState(pageId?: PageId): HistorySnapshot;
  clearHistory(pageId?: PageId): void;

  // Selection
  getSelection(): DocumentSelection;
  /**
   * Ids that are not there, or cannot be selected, are left out. This one and the next two: `false`, and no event, when
   * the selection was that already. (Inside a transaction it changes with it, and they say `false`.)
   */
  select(ids: readonly ShapeId[], mode?: SelectMode, options?: SelectionOptions): boolean;
  /** Without a page: the active one. */
  selectAll(pageId?: PageId, options?: SelectionOptions): boolean;
  clearSelection(options?: SelectionOptions): boolean;
  /** `false`: nothing that can be deleted was selected. */
  deleteSelection(): boolean;
  /** Moves the selection, in page units. Calls that follow each other closely are one undo step. */
  nudgeSelection(dx: number, dy: number): boolean;
  /** `null`: there is no such shape. */
  locate(id: ShapeId, options?: LocateOptions): { readonly pageId: PageId; readonly bounds: Bounds } | null;

  // Tool and style
  /** Cancels a gesture that is open. */
  setTool(id: ToolId | null): void;
  setStyle(style: ShapeStyle): void;
  setTextStyle(style: Partial<TextStyle>): void;
  setReadOnly(readOnly: boolean): void;
  readonly renderConfig: RenderConfig;
  setRenderConfig(config: RenderConfig): void;

  // Gestures (a view tells the document of its own; there is one at a time)
  /** Gives back the call that ends it. */
  beginGesture(gesture: ActiveGesture): () => void;
  readonly hasGesture: boolean;
  /** `false`: there was none. */
  cancelGesture(): boolean;

  // Reading along
  on<TName extends keyof DocumentEvents>(name: TName, listener: (event: DocumentEvents<TShape>[TName]) => void): () => void;
  /** With `getSnapshot`, for `useSyncExternalStore`. Never called for a pointer that moves. */
  subscribe(listener: () => void): () => void;
  getSnapshot(): DocumentSnapshot<TShape>;
  /** Previews and pointers, as often as the pointer moves. */
  subscribeEphemeral(listener: () => void): () => void;
  /** The same array until an entry of the page changes (without a page: of any page). */
  getEphemeralSnapshot(pageId?: PageId): readonly EphemeralEntry<TShape>[];
  destroy(): void;
}

// =============================================================================
// VIEW
// =============================================================================

export interface ViewTransform {
  /** CSS pixels per page unit. */
  readonly scale: number;
  /** Where the page's top left corner is, in CSS pixels from the canvas's. */
  readonly offset: Point;
}

export interface PageViewOptions extends Partial<ViewTransform> {
  /** Default: the document's active page. */
  readonly pageId?: PageId;
  /** Shows and selects, and changes nothing, in this view alone. */
  readonly readOnly?: boolean;
  /** Default `"constrain"`. */
  readonly boundsPolicy?: BoundsPolicy;
  /** `false`: a finger or a pen does nothing here (default `true`). */
  readonly touch?: boolean;
  /** Tools whose press adjusts the selection. Default: those that say so (`ToolDef.adjustsSelection`). */
  readonly selectionAdjustingTools?: readonly ToolId[];
  /** Called at each press before the view reads it. What it changes counts for this very press. */
  readonly onBeforePress?: (event: PointerEvent, point: Point) => void;
  /** Double click or the text tool: open a text editor on a shape, or at a point for new text. */
  readonly onEditText?: (target: { readonly shapeId: ShapeId } | { readonly point: Point }) => void;
  /** Cursors by tool in place of doodl's, as CSS values, or `false` for the browser's own. */
  readonly cursors?: Readonly<Record<ToolId, string>> | false;
  readonly backgroundColor?: string;
  readonly maxDpr?: number;
  /** The thinnest a stroke is drawn, in CSS pixels (default 0). Stored widths stay. */
  readonly minStrokePx?: number;
}

/** One canvas that shows one page. A page can have any number of views, and none. */
export interface PageView<TShape extends BaseShape = BaseShape> {
  readonly doc: DoodlDocument<TShape>;
  readonly canvas: HTMLCanvasElement;
  readonly pageId: PageId;
  readonly readOnly: boolean;
  readonly transform: ViewTransform;
  setTransform(transform: Partial<ViewTransform>): void;
  /** The canvas's size in CSS pixels. */
  resize(size: Size): void;
  setOptions(options: Omit<PageViewOptions, "pageId" | "scale" | "offset">): void;
  /** From a pointer event's `clientX` and `clientY` to page units. */
  toPage(client: Point): Point;
  toClient(point: Point): Point;
  /** Paints in the next frame. Changes of the document do it by themselves. */
  requestRender(): void;
  /** Paints now. */
  renderNow(): void;
  /** Cancels its own gesture and lets go of the canvas. The document stays as it is. */
  destroy(): void;
}

export interface DoodlOptions<TDefs extends readonly AnyShapeDef[] = readonly AnyShapeDef[]>
  extends Omit<DocumentOptions<ShapeOf<TDefs[number]>>, "schema" | "pages">,
    Omit<PageViewOptions, "pageId" | "readOnly"> {
  /** The shape types of the drawing; the schema is made of them. */
  readonly shapes: TDefs;
  readonly initialShapes?: readonly ShapeOf<TDefs[number]>[];
}

/** One canvas and its document of one page. */
export interface DoodlInstance<TShape extends BaseShape = BaseShape> {
  readonly doc: DoodlDocument<TShape>;
  readonly view: PageView<TShape>;
  /** Ends both. */
  destroy(): void;
}

// =============================================================================
// TEXT LAYER
// =============================================================================

export interface TextLayerIndexOptions {
  /** CSS pixels of the layer per page unit (default 1). */
  readonly scale?: number;
  /** Where the page's top left corner is in the layer, in CSS pixels. */
  readonly offset?: Point;
  /** Leaves out text in form fields and `contenteditable` elements. */
  readonly skipEditable?: boolean;
  /** Which text nodes count. */
  readonly filterNode?: (node: Text) => boolean;
  /**
   * `true`: two elements with a visible gap between them, or on two lines, are two words, also where the markup has
   * nothing between them: the cells of a table in a PDF. The gap is a space in `text` that is in no node. It reads the
   * layout once for each element; default `false`: nothing is measured.
   */
  readonly measureGaps?: boolean;
}

/** One reading of a DOM text layer. The layer changed: make a new one. */
export interface TextLayerIndex {
  readonly layer: HTMLElement;
  /** The text of all nodes. All offsets below are UTF-16 offsets into it, the end not included. */
  readonly text: string;
  /** The boxes of a stretch of text in page units, one or more per line. This is what asks the browser. */
  getRects(start: number, end: number): readonly Bounds[];
  /** Text nodes with their first offset, in reading order. */
  readonly nodes: readonly { readonly node: Text; readonly start: number }[];
}

export interface ExtractTextOptions {
  /** `"char"` (default): each character whose centre is inside. `"word"`: whole words. */
  readonly snap?: "char" | "word";
}

export interface FindTextOptions {
  /** Default `true`. */
  readonly ignoreCase?: boolean;
  /** Default 50. */
  readonly maxMatches?: number;
  /** `"substring"` (default), or `"word"`: only between word boundaries. */
  readonly matchMode?: "substring" | "word";
  /**
   * Drops a candidate by returning `false`. Asked once for each, before it is joined with one it
   * overlaps and before any box is measured. `text` is the index's text.
   */
  readonly accept?: (text: string, start: number, end: number) => boolean;
}

export interface TextSearchMatch {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly rects: readonly Bounds[];
}

export interface FindTextResult {
  readonly matches: readonly TextSearchMatch[];
  /** There are more than `maxMatches`. */
  readonly truncated: boolean;
}

export interface SubtractRectsOptions {
  /** Pieces narrower than this are dropped (default 2 page units). */
  readonly minWidth?: number;
}

export interface TextMarkupToolOptions {
  /** Default `"highlight"`. */
  readonly kind?: TextMarkupKind;
  readonly style?: ShapeStyle;
}

export interface TextEraseToolOptions {
  /** Whether a partly erased word goes as a whole (default `"word"`). */
  readonly snap?: "char" | "word";
}

/** What the host can change on a pending selection as it commits it. */
export interface TextSelectionOverrides {
  readonly id?: ShapeId;
  readonly kind?: TextMarkupKind;
  readonly style?: ShapeStyle;
  readonly behavior?: ShapeBehaviorValue;
  readonly text?: string;
  readonly meta?: Readonly<Record<string, unknown>>;
}

/** Text the user selected and the host decides on (`selectionMode: "host"`). It is shown until then. */
export interface PendingTextSelection {
  readonly pageId: PageId;
  readonly tool: ToolId;
  /** `"erase"` only with `interceptErase`. */
  readonly action: "markup" | "erase";
  readonly rects: readonly Bounds[];
  readonly text: string;
  readonly anchor: TextAnchor;
  /** Makes the markup, or erases. `null`: nothing changed, or it was decided before. */
  commit(overrides?: TextSelectionOverrides): DocumentTransaction | null;
  cancel(): void;
}

export interface TextLayerOptions extends Pick<TextLayerIndexOptions, "skipEditable" | "filterNode"> {
  /**
   * As in `TextLayerIndexOptions`, and here the default is `true`. For an index of your own that a `TextAnchor`'s
   * offsets are to fit, give both the same.
   */
  readonly measureGaps?: boolean;
  /** `"commit"` (default): a selection is a markup at once. `"host"`: `onPendingSelection` decides. */
  readonly selectionMode?: "commit" | "host";
  /** With `"host"`: erasing waits for the host too (default `false`). */
  readonly interceptErase?: boolean;
  readonly onPendingSelection?: (pending: PendingTextSelection) => void;
  /** Joins a new markup with those it touches (default `true`). The lines of one selection are always one markup. */
  readonly mergeHighlights?: boolean;
  /** Fewer characters make no markup (default 1). */
  readonly minSelectionLength?: number;
  /** Takes the browser's own selection away afterwards (default `true`). */
  readonly clearNativeSelection?: boolean;
  /**
   * `true`: a finger marks and erases text by dragging over it, and two fingers scroll and zoom. Default `false`: a
   * finger scrolls the page, and a long press selects as the browser does. A mouse and a pen always drag.
   */
  readonly touch?: boolean;
}

/** A text layer tied to a view. */
export interface TextLayerController {
  readonly layer: HTMLElement;
  /** The index of the layer as it is now, made on the first call. */
  getIndex(): TextLayerIndex;
  /** The layer's text changed: the next `getIndex` reads it again. */
  invalidate(): void;
  readonly pending: PendingTextSelection | null;
  commitTextSelection(overrides?: TextSelectionOverrides): DocumentTransaction | null;
  cancelTextSelection(): void;
  destroy(): void;
}

// =============================================================================
// KEYBOARD
// =============================================================================

export type KeyboardCommand = "undo" | "redo" | "delete" | "escape" | "selectAll" | "nudge";

export interface KeyboardOptions {
  /** Default: all. Undo and redo are left to the page anyway where the document has no history. */
  readonly commands?: readonly KeyboardCommand[];
  /** Whether a key is for this document. Default: it is not typed into a field. */
  readonly accept?: (event: KeyboardEvent) => boolean;
  /** Page units for an arrow key, and with Shift (default 1 and 10). */
  readonly nudgeStep?: number;
  readonly nudgeStepShift?: number;
}

// =============================================================================
// SAVED STATE
// =============================================================================

export interface SerializedPage<TShape extends BaseShape = BaseShape> {
  readonly id: PageId;
  readonly size?: Size;
  /** In paint order. Shapes whose behavior is not persisted are left out. */
  readonly shapes: readonly TShape[];
}

/** The JSON of a saved document, version 2. Version 1 had one list of shapes and no pages. */
export interface SerializedDocument<TShape extends BaseShape = BaseShape> {
  readonly format: "doodl.state";
  readonly version: 2;
  readonly pages: readonly SerializedPage<TShape>[];
  /** The host's own data. */
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface SerializeOptions {
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface MigrateOptions {
  /** The page of shapes that name none (default `"main"`). */
  readonly pageId?: PageId;
  /**
   * Asked for a shape type v2 does not have, `region` for instance. Give a v2 shape, or `null` to
   * leave it out. Without it such a shape is kept as it is, for the schema to judge.
   */
  readonly convertUnknown?: (raw: Readonly<Record<string, unknown>>) => BaseShape | null;
}

export interface DroppedShape {
  readonly pageId: PageId;
  readonly index: number;
  readonly raw: unknown;
}

export interface ParseStateResult<TShape extends BaseShape = BaseShape> {
  readonly state: SerializedDocument<TShape>;
  /** The version the input was. */
  readonly sourceVersion: number;
  /** Shapes that are not valid in the schema, so a host can tell and keep them. */
  readonly dropped: readonly DroppedShape[];
}

export interface ValidateShapesResult<TShape extends BaseShape = BaseShape> {
  readonly shapes: readonly TShape[];
  readonly dropped: readonly { readonly index: number; readonly raw: unknown }[];
}

// =============================================================================
// EXPORT
// =============================================================================

/** What to export: a page of a document (without `pageId`: the active one), or shapes in paint order. */
export type ExportTarget<TShape extends BaseShape = BaseShape> =
  | readonly TShape[]
  | { readonly doc: DoodlDocument<TShape>; readonly pageId?: PageId };

export interface SvgExportOptions extends RenderConfig {
  /** The part to export. Default: the page, or without a size the bounds of the shapes. */
  readonly bounds?: Bounds;
  readonly padding?: number;
  readonly backgroundColor?: string;
  readonly measure?: TextMeasurer;
}

export interface BlobExportOptions extends SvgExportOptions {
  /** Pixels per page unit (default 1). */
  readonly scale?: number;
  readonly type?: "image/png" | "image/webp" | "image/jpeg";
  /** 0 to 1, for WebP and JPEG. */
  readonly quality?: number;
}
