/**
 * Geometry type definitions
 */
/**
 * 2D point in content space
 */
interface Point {
    x: number;
    y: number;
}
/**
 * Size dimensions
 */
interface Size {
    width: number;
    height: number;
}
/**
 * Bounding box
 */
interface Bounds {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * Shape Behavior System
 *
 * Defines behavioral properties that determine how shapes participate
 * in the system: persistence, interactivity, history tracking, and styling.
 *
 * Two-layer design:
 * 1. Primitive layer: ShapeBehavior interface with boolean flags
 * 2. Preset layer: SHAPE_BEHAVIORS with named configurations
 */
/**
 * Style mode for shape rendering
 *
 * Determines visual appearance based on shape's role in the system.
 */
type ShapeStyleMode = "normal" | "muted" | "ghost" | "glass";
/**
 * Shape behavior properties - primitive layer
 *
 * Determines how the shape participates in the system.
 * Each property is a boolean flag that controls a specific aspect.
 */
interface ShapeBehavior {
    /** Include in getShapes() / export / save */
    persisted: boolean;
    /** Can be selected via pointer/selection tool */
    selectable: boolean;
    /** Can be modified (resize, move, edit vertices) */
    editable: boolean;
    /** Include in undo/redo history stack */
    tracked: boolean;
    /** Can be deleted by user */
    deletable: boolean;
    /** Render order priority (lower = behind, higher = on top) */
    zOrder: number;
    /** Style mode for rendering */
    styleMode: ShapeStyleMode;
}
/**
 * Generic behavior presets
 *
 * Named configurations for common behavioral patterns.
 * Domain-specific presets should be defined in their respective packages.
 */
declare const SHAPE_BEHAVIORS: {
    /**
     * interactive - Full engagement, fully committed
     * Use: User-created annotations, imported content
     */
    readonly interactive: {
        readonly persisted: true;
        readonly selectable: true;
        readonly editable: true;
        readonly tracked: true;
        readonly deletable: true;
        readonly zOrder: 100;
        readonly styleMode: "normal";
    };
    /**
     * backdrop - Background layer, ephemeral, no interaction
     * Use: Search highlights, computed overlays, visual guides
     */
    readonly backdrop: {
        readonly persisted: false;
        readonly selectable: false;
        readonly editable: false;
        readonly tracked: false;
        readonly deletable: false;
        readonly zOrder: 10;
        readonly styleMode: "glass";
    };
    /**
     * staged - Pending commitment, limited interaction
     * Use: AI suggestions, pending approvals, drafts
     */
    readonly staged: {
        readonly persisted: false;
        readonly selectable: true;
        readonly editable: false;
        readonly tracked: false;
        readonly deletable: true;
        readonly zOrder: 50;
        readonly styleMode: "ghost";
    };
    /**
     * anchored - Fixed in place, visible but immutable
     * Use: Reference annotations, locked content, external imports
     */
    readonly anchored: {
        readonly persisted: true;
        readonly selectable: true;
        readonly editable: false;
        readonly tracked: false;
        readonly deletable: true;
        readonly zOrder: 80;
        readonly styleMode: "muted";
    };
    /**
     * pinned - Permanently fixed, cannot be removed
     * Use: System annotations, required markers, templates
     */
    readonly pinned: {
        readonly persisted: true;
        readonly selectable: true;
        readonly editable: false;
        readonly tracked: false;
        readonly deletable: false;
        readonly zOrder: 90;
        readonly styleMode: "muted";
    };
    /**
     * transient - Temporary helper, selectable but not saved
     * Use: Selection preview, drag guides, temporary markers
     */
    readonly transient: {
        readonly persisted: false;
        readonly selectable: true;
        readonly editable: true;
        readonly tracked: false;
        readonly deletable: true;
        readonly zOrder: 200;
        readonly styleMode: "normal";
    };
};
/**
 * Available preset names
 */
type ShapeBehaviorPreset = keyof typeof SHAPE_BEHAVIORS;
/**
 * Shape behavior value - can be preset name or custom object
 */
type ShapeBehaviorValue = ShapeBehaviorPreset | ShapeBehavior;
/**
 * Default behavior preset (interactive - user-created)
 */
declare const DEFAULT_BEHAVIOR_PRESET: ShapeBehaviorPreset;
/**
 * Default behavior object
 */
declare const DEFAULT_BEHAVIOR: ShapeBehavior;
/**
 * Resolve behavior from preset name or custom object
 *
 * @param behavior - Preset name, custom object, or undefined
 * @returns Resolved ShapeBehavior object
 */
declare function resolveBehavior(behavior: ShapeBehaviorValue | undefined): ShapeBehavior;
/**
 * Create custom behavior by extending a preset
 *
 * @param base - Base preset name to extend
 * @param overrides - Properties to override
 * @returns New ShapeBehavior object
 */
declare function extendBehavior(base: ShapeBehaviorPreset, overrides: Partial<ShapeBehavior>): ShapeBehavior;
/**
 * Check if shape should be persisted (saved to state)
 */
declare function isPersisted(behavior: ShapeBehaviorValue | undefined): boolean;
/**
 * Check if shape should be selectable
 */
declare function isSelectable(behavior: ShapeBehaviorValue | undefined): boolean;
/**
 * Check if shape should be editable
 */
declare function isEditable(behavior: ShapeBehaviorValue | undefined): boolean;
/**
 * Check if shape should be tracked in history
 */
declare function isTracked(behavior: ShapeBehaviorValue | undefined): boolean;
/**
 * Check if shape can be deleted
 */
declare function isDeletable(behavior: ShapeBehaviorValue | undefined): boolean;
/**
 * Get zOrder for sorting
 */
declare function getZOrder(behavior: ShapeBehaviorValue | undefined): number;
/**
 * Get style mode for rendering
 */
declare function getStyleMode(behavior: ShapeBehaviorValue | undefined): ShapeStyleMode;

/**
 * Shape style type definitions
 */
/**
 * Canvas blend modes
 */
type BlendMode = "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten";
/**
 * Where the stroke is painted relative to the path.
 * - `center` — Canvas default (half inside / half outside)
 * - `outside` — stroke sits entirely outside the fill bounds
 * - `inside` — stroke sits entirely inside the fill bounds
 *
 * Fully supported on rects and ellipses. Other shapes treat unknown aligns as `center`.
 */
type StrokeAlign = "center" | "outside" | "inside";
/**
 * Soft glow for secondary outlines (selection chrome).
 * `blur` is always in CSS pixels (screen space), matching CSS box-shadow.
 */
interface ShapeOutlineGlow {
    color: string;
    /** Blur radius in CSS pixels (default 12) */
    blur?: number;
}
/**
 * Outline geometry variant.
 * - `"ring"` (default) — a full (rounded) rect just outside the shape.
 * - `"corner-bracket"` — four sharp L-shaped corner marks; no rounding,
 *   no connecting edges (a camera-focus / crop style selection accent).
 */
type ShapeOutlineStyle = "ring" | "corner-bracket";
/**
 * Secondary outline drawn outside the shape (e.g. selection accent).
 * Widths/offset honor `ShapeStyle.screenSpaceStroke` when set on the parent style.
 */
interface ShapeOutline {
    stroke: string;
    /** Outline width (default 2) */
    strokeWidth?: number;
    /** Gap between shape bounds and outline inner edge (default 0) */
    offset?: number;
    strokeOpacity?: number;
    strokeDash?: number[];
    /** Soft glow behind the outline */
    glow?: ShapeOutlineGlow;
    /** Outline geometry — full `"ring"` (default) or `"corner-bracket"`. */
    style?: ShapeOutlineStyle;
    /**
     * Corner-bracket arm length along each edge (page units, or CSS px when the
     * parent style sets `screenSpaceStroke`). Clamped to half the shorter side.
     * Default 10. Ignored when `style` is `"ring"`.
     */
    armLength?: number;
}
/**
 * Drop shadow applied while filling/stroking (canvas shadow* attrs).
 * Offsets and blur are CSS pixels (unaffected by the page CTM), matching CSS box-shadow.
 */
interface ShapeShadow {
    color: string;
    /** Blur radius in CSS pixels (default 0) */
    blur?: number;
    /** Horizontal offset in CSS pixels (default 0) */
    offsetX?: number;
    /** Vertical offset in CSS pixels (default 0) */
    offsetY?: number;
}
/**
 * Shape styling options
 */
interface ShapeStyle {
    /** Fill color (CSS color string) or "none" */
    fill?: string;
    /** Fill opacity (0-1), default 1 */
    fillOpacity?: number;
    /** Stroke color (CSS color string) or "none" */
    stroke?: string;
    /** Stroke width in pixels, default 2 */
    strokeWidth?: number;
    /** Stroke opacity (0-1), default 1 */
    strokeOpacity?: number;
    /** Dash pattern [on, off, …] */
    strokeDash?: number[];
    /** Dash phase offset (same units as strokeDash / strokeWidth) */
    strokeDashOffset?: number;
    /** Stroke alignment relative to path (default `"center"`) */
    strokeAlign?: StrokeAlign;
    /**
     * When true, `strokeWidth`, `strokeDash`, `strokeDashOffset`, `cornerRadius`,
     * and outline width/offset are in CSS pixels and stay constant under page scale.
     */
    screenSpaceStroke?: boolean;
    /** Canvas line cap (useful for dotted approximations with round caps) */
    strokeLineCap?: CanvasLineCap;
    /** Canvas line join */
    strokeLineJoin?: CanvasLineJoin;
    /** Canvas miter limit when `strokeLineJoin` is `"miter"` */
    miterLimit?: number;
    /** Corner radius for axis-aligned rects (page units, or CSS px if screenSpaceStroke) */
    cornerRadius?: number;
    /**
     * Secondary outside outline (selection chrome). Drawn after the main stroke;
     * does not replace status/stroke color.
     */
    outline?: ShapeOutline;
    /** Drop shadow for fill/stroke (CSS-pixel blur/offsets) */
    shadow?: ShapeShadow;
    /** Blend mode, default "normal" */
    blendMode?: BlendMode;
}
/**
 * Default shape style
 */
declare const DEFAULT_SHAPE_STYLE: ShapeStyle;
/**
 * Highlight style preset (semi-transparent yellow)
 */
declare const HIGHLIGHT_STYLE: ShapeStyle;
/**
 * Redaction zone style preset (solid black)
 */
declare const REDACT_ZONE_STYLE: ShapeStyle;
/**
 * Redaction highlight style preset (semi-transparent red)
 */
declare const REDACT_HIGHLIGHT_STYLE: ShapeStyle;
/**
 * Default annotation style
 */
declare const ANNOTATION_STYLE: ShapeStyle;

/**
 * Shape data type definitions
 */

/**
 * Base shape interface - all drawable shapes extend this
 *
 * Each shape instance on the canvas implements this interface.
 * Concrete shapes (RectShape, EllipseShape, etc.) extend with geometry.
 */
interface DrawShape {
    /** Unique shape identifier */
    id: string;
    /** Shape type discriminator (e.g., "rect", "ellipse") */
    type: string;
    /** Shape styling */
    style: ShapeStyle;
    /** Extracted text content (captured at creation, updated on transform) */
    text?: string;
    /**
     * Shape behavior configuration
     *
     * Determines persistence, interactivity, history tracking, and styling.
     * Can be a preset name ("interactive", "backdrop", etc.) or custom object.
     * Defaults to "interactive" (user-created annotation behavior).
     */
    behavior?: ShapeBehaviorValue;
}

/**
 * Text extraction type definitions
 *
 * Defines the interface for extracting text content from shapes.
 * Each shape module can implement its own extraction strategy.
 */

/**
 * Context provided to text extractors
 *
 * Contains references needed for DOM-based text extraction.
 */
interface TextExtractionContext {
    /** Text layer DOM element (for DOM-based text lookup) */
    textLayer: HTMLElement | null;
    /** Canvas scale factor */
    scale: number;
    /** Canvas offset relative to text layer */
    offset?: {
        x: number;
        y: number;
    };
}
/**
 * Source of extracted text
 */
type TextSource = "shape-property" | "dom-intersection" | "none";
/**
 * Result of text extraction
 */
interface ExtractedText {
    /** The extracted text content */
    content: string;
    /** Source of the text */
    source: TextSource;
    /** Whether extraction may be incomplete (e.g., partial intersection) */
    partial?: boolean;
}
/**
 * Text extractor function signature
 *
 * Each shape module implements this to extract text relevant to the shape.
 *
 * @typeParam T - Concrete shape type extending DrawShape
 */
type TextExtractor<T extends DrawShape> = (shape: T, context: TextExtractionContext) => ExtractedText;

/**
 * Shape module interface definitions
 */

/**
 * How the shape is created via user interaction
 */
type ShapeCreationMode = "canvas-draw" | "text-selection" | "click-place";
/**
 * Shape creation behavior configuration
 *
 * Defines how the shape is created and what it requires.
 * Used by UI layers to configure interaction mode.
 */
interface ShapeCreationBehavior {
    /** How the shape is created */
    mode: ShapeCreationMode;
    /** Requires access to DOM text layer */
    requiresTextLayer?: boolean;
    /** Canvas pointer-events during creation ("none" = passthrough to text layer) */
    canvasPointerEvents?: "auto" | "none";
}
/**
 * Default creation behavior (canvas drawing)
 */
declare const DEFAULT_CREATION_BEHAVIOR: ShapeCreationBehavior;
/**
 * Edit mode types
 */
type ShapeEditMode = "vertex" | "text" | "path" | "transform";
/**
 * Generic shape edit state
 *
 * Shape-agnostic structure that each shape module can interpret.
 * The `data` field contains shape-specific edit information.
 */
interface ShapeEditState {
    /** ID of shape being edited */
    shapeId: string;
    /** Edit mode type */
    mode: ShapeEditMode;
    /** Shape-specific edit data (interpreted by shape module) */
    data: unknown;
}
/**
 * Shape module interface - each shape type implements this
 *
 * Uses method syntax (bivariant) instead of property syntax (contravariant)
 * to allow storing in heterogeneous registry without casts.
 *
 * @typeParam T - Concrete shape type extending DrawShape
 */
interface ShapeModule<T extends DrawShape> {
    /** Render the shape */
    render(ctx: CanvasRenderingContext2D, shape: T): void;
    /**
     * Render selection UI for this shape (optional)
     * Default: renders bounding box with resize handles
     */
    renderSelection?(ctx: CanvasRenderingContext2D, shape: T): void;
    /**
     * Render edit mode UI for this shape (optional)
     * Called when shape is in edit mode (e.g., vertex editing for polygon)
     */
    renderEditMode?(ctx: CanvasRenderingContext2D, shape: T, editState: ShapeEditState): void;
    /**
     * Whether this shape supports edit mode (e.g., vertex editing)
     * Default: false
     */
    supportsEditMode?: boolean;
    hitTestFill?(point: Point, shape: T): boolean;
    hitTestStroke?(point: Point, shape: T, tolerance: number): boolean;
    getBounds(shape: T): Bounds;
    getPosition(shape: T): Point;
    transform(shape: T, delta: Point): T;
    isValid(obj: unknown): obj is T;
    creation?: ShapeCreationBehavior;
    /**
     * Extract text content associated with this shape
     *
     * For property-based shapes (text, text-highlight): returns stored text.
     * For geometric shapes: finds intersecting text from DOM text layer.
     */
    extractText?: TextExtractor<T>;
    /**
     * Whether text should be captured and stored on shape creation/transform
     *
     * When true, Doodl will extract text from the DOM text layer and store
     * it in shape.text when the shape is created or transformed.
     *
     * This provides fallback text when DOM is unavailable (e.g., during zoom).
     *
     * Default: false (text-highlight captures text via selection, not via this)
     */
    capturesTextOnTransform?: boolean;
}
/**
 * Hit test result
 */
interface HitTestResult {
    hit: boolean;
    onFill: boolean;
    onStroke: boolean;
}

/**
 * Shape Registry - Self-registration pattern with type-safe interfaces
 *
 * Modules register themselves at import time.
 * Type safety enforced by ShapeModule interface.
 */

/**
 * Generate a unique shape ID
 */
declare function generateShapeId(): string;
/**
 * Register a shape module
 *
 * Called by each shape module at import time.
 * Type safety enforced by ShapeModule<T> interface.
 *
 * Note: Uses `unknown` cast to handle contravariance of extractText function.
 * The type safety is maintained at call sites via getShapeModule<T>.
 */
declare function registerShape<T extends DrawShape>(type: T["type"], module: ShapeModule<T>): void;
/**
 * Get registered shape types
 */
declare function getShapeTypes(): string[];
/**
 * Check if a type string is a registered shape type
 */
declare function isShapeType(type: string): boolean;
/**
 * Get shape module for a shape
 *
 * @throws Error if shape type is not registered
 */
declare function getShapeModule<T extends DrawShape>(shape: T): ShapeModule<T>;
/**
 * Get shape module by type string (for validation use)
 *
 * @returns undefined if not registered
 */
declare function getShapeModuleByType(type: string): ShapeModule<DrawShape> | undefined;
/**
 * Get creation behavior for a shape type
 *
 * Returns the shape's creation configuration (how it's created via user interaction).
 * Falls back to DEFAULT_CREATION_BEHAVIOR if shape not registered or no creation config.
 *
 * @param shapeType - The shape type string (e.g., "text-highlight", "rect")
 * @returns Creation behavior configuration
 */
declare function getShapeCreationBehavior(shapeType: string): ShapeCreationBehavior;

/**
 * Ellipse type definitions
 */

/**
 * Ellipse shape
 * Defined by center and radii
 */
interface EllipseShape extends DrawShape {
    type: "ellipse";
    /** Center X coordinate */
    cx: number;
    /** Center Y coordinate */
    cy: number;
    /** Horizontal radius */
    rx: number;
    /** Vertical radius */
    ry: number;
    /** Rotation in degrees (optional) */
    rotation?: number;
}
/**
 * Create an ellipse shape
 */
declare function createEllipseShape(cx: number, cy: number, rx: number, ry: number, style?: ShapeStyle): EllipseShape;
/**
 * Get bounding box of an ellipse
 */
declare function getEllipseBounds(ellipse: EllipseShape): Bounds;

/**
 * Freehand type definitions
 */

/**
 * How freehand vertices are connected when painted.
 * - `"smooth"` (default) — quadratic mid-point curves (pen look).
 * - `"linear"` — straight segments between vertices (sharp corners / polylines).
 */
type FreehandPathMode = "smooth" | "linear";
/**
 * Freehand shape
 * Path with optional closure; default render uses smooth curves.
 */
interface FreehandShape extends DrawShape {
    type: "freehand";
    /** Path points (may be simplified) */
    points: Point[];
    /** Whether the path is closed */
    closed: boolean;
    /**
     * Vertex connection mode. Omitted / `"smooth"` keeps historical pen curves;
     * `"linear"` draws sharp polylines (brackets, markers, technical chrome).
     */
    pathMode?: FreehandPathMode;
}
/**
 * Create a freehand shape
 */
declare function createFreehandShape(points: Point[], closed?: boolean, style?: ShapeStyle, pathMode?: FreehandPathMode): FreehandShape;
/**
 * Create a sharp polyline (freehand with {@link FreehandPathMode} `"linear"`).
 * Prefer this over 2-point freehand segments when you need multi-vertex
 * corners (L-brackets, underlines with joins, etc.).
 */
declare function createPolylineShape(points: Point[], style?: ShapeStyle, options?: {
    closed?: boolean;
    id?: string;
}): FreehandShape;
/**
 * Get bounding box of a freehand path
 */
declare function getFreehandBounds(freehand: FreehandShape): Bounds;

/**
 * Polygon type definitions
 */

/**
 * Polygon shape
 * Closed polygon defined by ordered vertex array
 */
interface PolygonShape extends DrawShape {
    type: "polygon";
    /** Ordered vertices (auto-closed) */
    points: Point[];
}
/**
 * Create a polygon shape
 */
declare function createPolygonShape(points: Point[], style?: ShapeStyle): PolygonShape;
/**
 * Get bounding box of a polygon
 */
declare function getPolygonBounds(polygon: PolygonShape): Bounds;

/**
 * Rectangle type definitions
 */

/**
 * Rectangle shape
 * Axis-aligned bounding box
 */
interface RectShape extends DrawShape {
    type: "rect";
    /** Top-left X coordinate */
    x: number;
    /** Top-left Y coordinate */
    y: number;
    /** Width */
    width: number;
    /** Height */
    height: number;
    /** Rotation in degrees (optional) */
    rotation?: number;
}
/**
 * Create a rectangle shape
 */
declare function createRectShape(x: number, y: number, width: number, height: number, style?: ShapeStyle): RectShape;
/**
 * Get bounding box of a rectangle
 */
declare function getRectBounds(rect: RectShape): Bounds;
/**
 * Type guard to check if a DrawShape is a RectShape
 */
declare function isRectShape(shape: DrawShape): shape is RectShape;

/**
 * Text Highlight shape type definitions
 */

/**
 * Text Highlight shape
 * Represents highlighted text regions from DOM selection
 */
interface TextHighlightShape extends DrawShape {
    type: "text-highlight";
    /** Multiple rects for multi-line selections */
    rects: Bounds[];
    /** Original text content (for search/export) */
    text: string;
    /** Optional anchor info for re-anchoring */
    anchor?: TextHighlightAnchor;
}
/**
 * Anchor information for re-associating highlight with DOM text
 */
interface TextHighlightAnchor {
    /** Container element selector or id */
    containerId?: string;
    /** Start character offset in text content */
    startOffset: number;
    /** End character offset in text content */
    endOffset: number;
}

/**
 * Text shape type definitions
 */

/**
 * Text alignment options
 */
type TextAlign = "left" | "center" | "right";
/**
 * Text vertical alignment options
 */
type TextBaseline = "top" | "middle" | "bottom";
/**
 * Text shape
 */
interface TextShape extends DrawShape {
    type: "text";
    /** Text content */
    text: string;
    /** Position X (based on alignment) */
    x: number;
    /** Position Y (based on baseline) */
    y: number;
    /** Font size in pixels */
    fontSize: number;
    /** Font family */
    fontFamily: string;
    /** Font weight */
    fontWeight?: "normal" | "bold" | number;
    /** Font style */
    fontStyle?: "normal" | "italic";
    /** Text alignment */
    textAlign?: TextAlign;
    /** Text baseline */
    textBaseline?: TextBaseline;
    /** Maximum width (for wrapping, optional) */
    maxWidth?: number;
    /** Rotation in degrees (optional) */
    rotation?: number;
}
/**
 * Default text style
 */
declare const DEFAULT_TEXT_STYLE: ShapeStyle;
/**
 * Default font settings
 */
declare const DEFAULT_FONT_SIZE = 16;
declare const DEFAULT_FONT_FAMILY = "sans-serif";
/**
 * Create a text shape
 */
declare function createTextShape(text: string, x: number, y: number, options?: {
    fontSize?: number;
    fontFamily?: string;
    fontWeight?: "normal" | "bold" | number;
    fontStyle?: "normal" | "italic";
    textAlign?: TextAlign;
    textBaseline?: TextBaseline;
    maxWidth?: number;
    style?: ShapeStyle;
}): TextShape;
/**
 * Get bounding box of a text shape
 * Note: This requires a canvas context for accurate measurement
 */
declare function getTextBounds(text: TextShape, ctx?: CanvasRenderingContext2D): Bounds;
/**
 * Measure text width using canvas context
 */
declare function measureTextWidth(text: TextShape, ctx: CanvasRenderingContext2D): number;
/**
 * Build CSS font string from text shape properties
 */
declare function buildFontString(text: TextShape): string;

/**
 * First-party shape registration harness.
 *
 * Shape modules self-register via `registerShape()` at import time, but those
 * calls are easy for bundlers to drop when `sideEffects: false` and nothing
 * references the module exports. This file keeps the registration graph
 * reachable from the package entry and from annotation viewers.
 */

/**
 * Ensure built-in shape modules are registered.
 *
 * Safe to call multiple times. Prefer relying on package-entry auto-registration;
 * call explicitly from app/viewer init when consuming a tree-shaken build.
 */
declare function registerBuiltinShapes(): void;

/**
 * Bounds Policy Types
 *
 * Defines how shapes that exceed canvas bounds are handled.
 */

/**
 * Policy for shapes that exceed canvas bounds.
 * Applied to ALL shape operations (add, update, import, move).
 *
 * - "constrain": Translate/crop shape to fit within bounds (default)
 * - "reject": Don't add shape, log warning
 * - "allow": Allow shape outside bounds (no enforcement)
 */
type BoundsPolicy = "constrain" | "reject" | "allow";
/**
 * Result of bounds enforcement
 */
type BoundsEnforcementResult<T> = {
    status: "unchanged";
    shape: T;
} | {
    status: "constrained";
    shape: T;
    delta: Point;
} | {
    status: "rejected";
    reason: string;
} | {
    status: "allowed";
    shape: T;
};
/**
 * Canvas bounds for enforcement
 */
interface CanvasBounds {
    width: number;
    height: number;
}
/**
 * Overflow details for a shape
 */
interface BoundsOverflow {
    left: number;
    top: number;
    right: number;
    bottom: number;
    exceeds: boolean;
}
/**
 * Calculate overflow of shape bounds relative to canvas
 */
declare function calculateOverflow(shapeBounds: Bounds, canvasBounds: CanvasBounds): BoundsOverflow;
/**
 * Calculate translation delta to move shape into canvas bounds
 */
declare function calculateConstrainDelta(shapeBounds: Bounds, canvasBounds: CanvasBounds): Point;

/**
 * Input type definitions for Doodl
 */
/**
 * Keyboard modifiers during drawing
 */
interface DrawModifiers {
    /** Shift key - constrain aspect ratio (square/circle) */
    shift: boolean;
    /** Ctrl/Cmd key - reserved for future use */
    ctrl: boolean;
    /** Alt key - draw from center */
    alt: boolean;
}
/**
 * Default modifiers (all false)
 */
declare const DEFAULT_MODIFIERS: DrawModifiers;

/**
 * Drawing Controller type definitions
 *
 * Unified interface for all drawing and selection controllers.
 */

/**
 * Context provided to controllers during operations
 * Generic TShape defaults to shape with id property
 */
interface ControllerContext<TShape = {
    id: string;
}> {
    /** All shapes */
    shapes: TShape[];
    /** Currently selected shape IDs */
    selectedIds: string[];
    /** Get shape by ID */
    getShape: (id: string) => TShape | undefined;
    /** Find topmost shape at point */
    findShapeAtPoint: (point: Point) => TShape | null;
}
/**
 * Action returned by controller operations
 * Generic TShape defaults to shape with id property
 */
interface ControllerAction<TShape = {
    id: string;
}> {
    /** Shape to add */
    addShape?: TShape;
    /** New selection (replaces current) */
    setSelection?: string[];
    /** Updated shapes (for move operations) */
    updateShapes?: TShape[];
    /** Preview shape to render */
    preview?: TShape | null;
    /** Clear preview */
    clearPreview?: boolean;
}
/**
 * Unified drawing controller interface
 *
 * All controllers (drawing, select, etc.) implement this interface.
 */
interface DrawingController<TShape = {
    id: string;
}> {
    /** Handle mouse down */
    onStart(point: Point, style: ShapeStyle, modifiers: DrawModifiers, context: ControllerContext<TShape>): ControllerAction<TShape>;
    /** Handle mouse move */
    onMove(point: Point, modifiers: DrawModifiers): ControllerAction<TShape>;
    /** Handle mouse up */
    onEnd(): ControllerAction<TShape>;
    /**
     * Handle double-click (optional)
     * Can receive point and context for advanced operations (e.g., vertex editing)
     */
    onDblClick?(point?: Point, modifiers?: DrawModifiers, context?: ControllerContext<TShape>): ControllerAction<TShape>;
    /**
     * Handle keyboard events (optional)
     * Used for Delete/Backspace in vertex edit mode, etc.
     */
    onKeyDown?(key: string, modifiers: DrawModifiers, context: ControllerContext<TShape>): ControllerAction<TShape>;
    /** Cancel current operation */
    onCancel(): void;
    /** Reset controller state */
    reset(): void;
}
/**
 * Extended interface for polygon-like controllers (multi-click)
 */
interface MultiClickController<TShape = {
    id: string;
}> extends DrawingController<TShape> {
    /** Check if can close (enough points) */
    canClose(): boolean;
    /** Check if near start point */
    isNearStart(): boolean;
}

/**
 * Performance configuration types for Doodl
 *
 * Feature flags for enabling/disabling performance optimizations.
 * All optimizations are enabled by default but can be disabled
 * if issues arise without reverting code.
 */
/**
 * Image smoothing mode for canvas rendering
 */
type ImageSmoothingMode = "disabled" | "low" | "medium" | "high";
/**
 * Rendering quality configuration for crisp display
 */
interface RenderingQualityConfig {
    /**
     * Enable high-DPI (Retina) rendering
     * (default: true)
     *
     * When enabled, canvas is sized at physical pixel resolution
     * and CSS is used for display sizing. This provides crisp
     * rendering on high-DPI displays (2x, 3x).
     */
    enableHighDPI?: boolean;
    /**
     * Image smoothing mode for canvas rendering
     * (default: "disabled")
     *
     * - "disabled": Sharp edges, no anti-aliasing (best for UI/selection)
     * - "low": Minimal smoothing
     * - "medium": Balanced smoothing
     * - "high": Maximum smoothing (best for images)
     */
    imageSmoothingMode?: ImageSmoothingMode;
    /**
     * Enable pixel snapping for crisp lines
     * (default: true)
     *
     * When enabled, coordinates are snapped to pixel boundaries
     * (x + 0.5) for 1px crisp lines. Only affects selection UI.
     */
    enablePixelSnapping?: boolean;
    /**
     * Use GPU-optimized canvas context options
     * (default: true)
     *
     * When enabled, uses desynchronized rendering and optimized
     * alpha/read settings for better performance.
     */
    useGPUOptimizedContext?: boolean;
}
/**
 * Performance configuration for the Doodl canvas drawing and annotation library
 */
interface DoodlPerformanceConfig {
    /**
     * Enable dirty rectangle optimization for partial canvas re-rendering
     * (default: true)
     *
     * When enabled, only changed regions of the canvas are cleared and redrawn,
     * significantly reducing rendering overhead for hover/selection changes.
     */
    useDirtyRects?: boolean;
    /**
     * Enable spatial indexing for O(log n) hit testing
     * (default: true)
     *
     * When enabled, shapes are indexed in a grid structure for faster
     * point queries. Beneficial for documents with 50+ shapes.
     */
    useSpatialIndex?: boolean;
    /**
     * Enable render batching to reduce context state changes
     * (default: true)
     *
     * When enabled, shapes are grouped by style before rendering to
     * minimize ctx.save()/restore() and style application calls.
     */
    useBatchedRender?: boolean;
    /**
     * Enable Path2D caching for text highlights
     * (default: true)
     *
     * When enabled, marker highlight paths are cached and reused across
     * frames, avoiding expensive path regeneration.
     */
    usePathCache?: boolean;
    /**
     * Cell size for spatial index grid (default: 100)
     *
     * Smaller values = more cells, faster queries for dense areas
     * Larger values = fewer cells, better for sparse areas
     */
    spatialIndexCellSize?: number;
    /**
     * Proximity threshold for dirty region merging (default: 50)
     *
     * Regions within this distance (in pixels) may be merged to reduce
     * the number of clearRect operations.
     */
    dirtyRectProximity?: number;
    /**
     * Force full redraw interval in frames (default: 60)
     *
     * Periodic full redraw to prevent accumulating visual artifacts
     * from partial updates. Set to 0 to disable.
     */
    fullRedrawInterval?: number;
    /**
     * Rendering quality configuration for crisp display
     */
    rendering?: RenderingQualityConfig;
}

/**
 * Canvas utilities - rendering and style operations
 */

/**
 * Clear entire canvas
 */
declare function clearCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): void;
/**
 * Fill canvas with background color
 */
declare function fillBackground(ctx: CanvasRenderingContext2D, width: number, height: number, color: string): void;
/**
 * Map BlendMode to Canvas globalCompositeOperation
 */
declare function mapBlendMode(blendMode: BlendMode): GlobalCompositeOperation;
/**
 * Apply style to canvas context
 */
declare function applyStyle(ctx: CanvasRenderingContext2D, style: ShapeStyle): void;
/**
 * Reset canvas context to defaults
 */
declare function resetStyle(ctx: CanvasRenderingContext2D): void;

/**
 * Geometry utilities shared across shapes
 */

/** Default tolerance for stroke hit testing (pixels) */
declare const DEFAULT_STROKE_TOLERANCE = 5;
/**
 * Calculate distance between two points
 */
declare function distanceBetweenPoints(p1: Point, p2: Point): number;
/**
 * Calculate distance from a point to a line segment
 */
declare function distanceToLineSegment(point: Point, p1: Point, p2: Point): number;
/**
 * Test if a point is inside bounds
 */
declare function isPointInBounds(point: Point, bounds: Bounds): boolean;
/**
 * Calculate drawing bounds from start/current points with modifier support
 * - Shift: Constrain to square (equal width/height)
 * - Alt: Draw from center
 */
declare function calculateDrawingBounds(startPoint: Point, currentPoint: Point, modifiers: DrawModifiers): Bounds;
/**
 * Merge multiple bounds into one encompassing bounds
 */
declare function mergeBounds(boundsList: Bounds[]): Bounds | null;
/**
 * Convert bounds to ellipse parameters (center and radii)
 */
declare function boundsToEllipse(bounds: Bounds): {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
};

/**
 * Common validation utilities
 */

/**
 * Validate a point object
 */
declare function isValidPoint(obj: unknown): obj is Point;
/**
 * Validate a shape style object
 */
declare function isValidStyle(obj: unknown): obj is ShapeStyle;
/**
 * Validate base shape properties (id, type, style)
 */
declare function hasValidDrawShape(obj: unknown, expectedType: string): boolean;

/**
 * Text Bounds Finder
 *
 * Utilities for finding text in a DOM text layer and returning bounding rectangles.
 * This is the reverse operation of text-intersection.ts:
 * - text-intersection: bounds → text (what text is inside this region?)
 * - text-bounds-finder: text → bounds (where does this text appear?)
 *
 * Geometry strategy for PDF.js text layers:
 * Spans use `transform: scaleX(--scale-x)`, which makes
 * `Range.getClientRects()` unreliable for substring matches (wrong/phantom
 * rects, often full-span or misaligned). Instead we:
 * 1. Map concatenated text → DOM char positions
 * 2. Find substring matches
 * 3. Derive bounds from each parent span's *visual*
 *    `getBoundingClientRect()` sliced proportionally by character offsets
 *    within that span (matches how PDF.js lays out glyph advances)
 */

/**
 * Match result with bounding rectangles
 */
interface TextMatch {
    /** Matched text (may differ in case from search) */
    text: string;
    /** Bounding rectangles (multiple for multi-line / multi-span matches) */
    bounds: Bounds[];
    /** Start index in concatenated text */
    startIndex: number;
    /** End index in concatenated text */
    endIndex: number;
}
/**
 * Result of findTextInTextLayerDetailed
 */
interface FindTextResult {
    /** Matches found, at most `maxMatches` */
    matches: TextMatch[];
    /** True when more matches exist than `maxMatches` allowed */
    truncated: boolean;
}
/**
 * Match mode for text search
 *
 * - "substring": Match anywhere in text (e.g., "STD" matches inside "STANDARD")
 * - "word": Match only at word boundaries (e.g., "STD" won't match inside "STANDARD")
 */
type TextMatchMode = "substring" | "word";
/**
 * Options for findTextInTextLayer
 */
interface FindTextOptions {
    /** Scale factor for coordinate conversion */
    scale: number;
    /** Case-insensitive matching (default: true) */
    ignoreCase?: boolean;
    /** Maximum matches to find (default: 50) */
    maxMatches?: number;
    /** Merge adjacent/overlapping rects (default: true) */
    mergeRects?: boolean;
    /**
     * Match mode (default: "substring")
     *
     * - "substring": Find text anywhere (handles PDF font subsetting where
     *   "SOFTWARE" may be split as "SOFT"+"WARE" across text nodes)
     * - "word": Require word boundaries around match (prevents "STD" matching
     *   inside "STANDARD")
     */
    matchMode?: TextMatchMode;
}
/**
 * Find all occurrences of text in a text layer and return their bounds
 *
 * 1. Build char→node position map from text layer
 * 2. Find substring matches in concatenated text
 * 3. Derive substring-accurate bounds from parent span visual rects
 *    (proportional character slices — safe under PDF.js scaleX transforms)
 *
 * Layer text and query are normalised alike (NFKC, whitespace runs, soft
 * hyphen, case) and `startIndex`/`endIndex` refer to the original text.
 * Overlapping occurrences ("aa" in "aaaa") are merged into one match covering
 * all of them, so matches never overlap and none is left uncovered.
 *
 * @param searchText - Text to search for
 * @param textLayer - The text layer DOM element
 * @param options - Search options
 * @returns Array of TextMatch with bounds
 *
 * @example
 * ```typescript
 * const matches = findTextInTextLayer("BlueForge", textLayerEl, { scale: 1.5 });
 * // Returns: [{ text: "BlueForge", bounds: [{x, y, width, height}], ... }]
 * ```
 */
declare function findTextInTextLayer(searchText: string, textLayer: HTMLElement, options: FindTextOptions): TextMatch[];
/**
 * Same search as {@link findTextInTextLayer}, but also reports whether the
 * `maxMatches` cap cut the list short.
 *
 * `truncated` is true only when at least one further reportable match exists
 * beyond the returned ones, so a layer with exactly `maxMatches` matches is not
 * flagged. Callers that must not miss an occurrence (redaction) should use this
 * and raise `maxMatches` or warn when it is true.
 */
declare function findTextInTextLayerDetailed(searchText: string, textLayer: HTMLElement, options: FindTextOptions): FindTextResult;
/**
 * Check if text layer contains the search text
 *
 * Quick existence check without computing bounds.
 *
 * @param searchText - Text to search for
 * @param textLayer - The text layer DOM element
 * @param ignoreCase - Case-insensitive matching (default: true)
 * @returns true if text is found
 */
declare function hasTextInTextLayer(searchText: string, textLayer: HTMLElement, ignoreCase?: boolean): boolean;

/**
 * Shape Dispatch - Unified operations on any shape via registry
 */

/**
 * Validate any shape
 */
declare function isValidShape(obj: unknown): obj is DrawShape;
/**
 * Render a shape
 */
declare function renderShape<T extends DrawShape>(ctx: CanvasRenderingContext2D, shape: T): void;
/**
 * Render multiple shapes
 */
declare function renderShapes<T extends DrawShape>(ctx: CanvasRenderingContext2D, shapes: T[]): void;
/**
 * Sort shapes by behavior zOrder (ascending - lower zOrder renders first)
 */
declare function sortShapesByBehavior<T extends DrawShape>(shapes: T[]): T[];
/**
 * Render a shape with behavior-aware styling
 */
declare function renderShapeWithBehavior<T extends DrawShape>(ctx: CanvasRenderingContext2D, shape: T): void;
/**
 * Render multiple shapes with behavior-aware sorting and styling
 *
 * Shapes are sorted by zOrder and rendered with their style mode applied.
 * This is the recommended function for behavior-aware rendering.
 */
declare function renderShapesWithBehavior<T extends DrawShape>(ctx: CanvasRenderingContext2D, shapes: T[]): void;
/**
 * Filter shapes by persisted behavior (for save/export)
 */
declare function filterPersistedShapes<T extends DrawShape>(shapes: T[]): T[];
/**
 * Filter shapes by selectable behavior
 */
declare function filterSelectableShapes<T extends DrawShape>(shapes: T[]): T[];
/**
 * Filter shapes by editable behavior
 */
declare function filterEditableShapes<T extends DrawShape>(shapes: T[]): T[];
/**
 * Filter shapes by tracked behavior (for undo/redo)
 */
declare function filterTrackedShapes<T extends DrawShape>(shapes: T[]): T[];
/**
 * Filter shapes by deletable behavior
 */
declare function filterDeletableShapes<T extends DrawShape>(shapes: T[]): T[];
/**
 * Check if a specific shape is selectable based on its behavior
 */
declare function isShapeSelectable<T extends DrawShape>(shape: T): boolean;
/**
 * Check if a specific shape is editable based on its behavior
 */
declare function isShapeEditable<T extends DrawShape>(shape: T): boolean;
/**
 * Check if a specific shape is deletable based on its behavior
 */
declare function isShapeDeletable<T extends DrawShape>(shape: T): boolean;
/**
 * Hit test a shape
 */
declare function hitTestShape<T extends DrawShape>(point: Point, shape: T, tolerance?: number): HitTestResult;
/**
 * Test if point is in shape (simple boolean)
 */
declare function isPointInShape<T extends DrawShape>(point: Point, shape: T, tolerance?: number): boolean;
/**
 * Find all shapes at a point
 */
declare function findShapesAtPoint<T extends DrawShape>(point: Point, shapes: T[], tolerance?: number): T[];
/**
 * Find topmost shape at a point
 */
declare function findTopmostShapeAtPoint<T extends DrawShape>(point: Point, shapes: T[], tolerance?: number): T | null;
/**
 * Get bounding box for shape
 */
declare function getShapeBounds<T extends DrawShape>(shape: T): Bounds;
/**
 * Get position for shape
 */
declare function getShapePosition<T extends DrawShape>(shape: T): Point;
/**
 * Transform shape by delta
 */
declare function transformShape<T extends DrawShape>(shape: T, delta: Point): T;
/**
 * Enforce shape bounds according to policy
 *
 * @param shape - Shape to enforce bounds on
 * @param canvasBounds - Canvas dimensions
 * @param policy - How to handle out-of-bounds shapes
 * @returns Enforcement result with status and potentially modified shape
 */
declare function enforceShapeBounds<T extends DrawShape>(shape: T, canvasBounds: CanvasBounds, policy?: BoundsPolicy): BoundsEnforcementResult<T>;
/**
 * Extract text content associated with a shape
 *
 * Delegates to the shape module's extractText implementation.
 * Returns empty result if shape doesn't support text extraction.
 *
 * @param shape - Shape to extract text from
 * @param context - Text extraction context (text layer, scale, etc.)
 * @returns Extracted text result
 */
declare function extractShapeText<T extends DrawShape>(shape: T, context: TextExtractionContext): ExtractedText;

/**
 * Drawing Controllers
 *
 * Base classes for controller implementations.
 */

/**
 * Empty action (no changes)
 */
declare const NO_ACTION: ControllerAction<DrawShape>;
/**
 * Check if controller supports multi-click
 */
declare function isMultiClickController(controller: DrawingController<DrawShape>): controller is MultiClickController<DrawShape>;
/**
 * Base controller with common functionality for drawing controllers.
 *
 * Manages:
 * - Drawing state (isDrawing, startPoint, currentPoint)
 * - Style and modifiers
 * - Bounds calculation with shift/alt modifiers
 *
 * Subclasses implement:
 * - createShape(): Create the final shape from current state
 * - createPreview(): Create preview shape for rendering
 */
declare abstract class BaseController implements DrawingController<DrawShape> {
    protected _isDrawing: boolean;
    protected _startPoint: Point | null;
    protected _currentPoint: Point | null;
    protected _style: ShapeStyle | null;
    protected _modifiers: DrawModifiers;
    onStart(point: Point, style: ShapeStyle, modifiers: DrawModifiers, _context: ControllerContext<DrawShape>): ControllerAction<DrawShape>;
    onMove(point: Point, modifiers: DrawModifiers): ControllerAction<DrawShape>;
    onEnd(): ControllerAction<DrawShape>;
    onCancel(): void;
    reset(): void;
    /**
     * Create the final shape from current state
     * Returns null if shape is invalid (too small, etc.)
     */
    protected abstract createShape(): DrawShape | null;
    /**
     * Create preview shape for rendering
     * Returns null if no valid preview
     */
    protected abstract createPreview(): DrawShape | null;
    /**
     * Calculate bounds from start to current point
     * Applies shift (constrain) and alt (center) modifiers
     */
    protected calculateBounds(): Bounds | null;
}

/**
 * Rectangle Controller
 *
 * Handles rectangle/square drawing with modifier support.
 * - Shift: Constrain to square
 * - Alt: Draw from center
 */

/**
 * Rectangle controller
 */
declare class RectController extends BaseController {
    /**
     * Create the rectangle shape from current bounds
     */
    protected createShape(): DrawShape | null;
    /**
     * Create preview rectangle for rendering
     */
    protected createPreview(): DrawShape | null;
}
/**
 * Create a new rectangle controller
 */
declare function createRectController(): RectController;

/**
 * Tool configuration for Doodl (client-facing)
 */

/**
 * Available drawing tools
 */
type DrawTool = "select" | "rect" | "ellipse" | "polygon" | "freehand" | "highlight" | "text" | "text-highlight" | "text-unhighlight";
/**
 * Tool configuration (UI + runtime)
 */
interface ToolConfig {
    /** Tool identifier */
    id: DrawTool;
    /** Display name */
    name: string;
    /** Keyboard shortcut */
    shortcut?: string;
    /** Tool icon (emoji or icon name) */
    icon: string;
    /** Cursor style */
    cursor: string;
    /** Style override (e.g., highlight uses HIGHLIGHT_STYLE) */
    styleOverride?: ShapeStyle;
}
/**
 * Tool configurations (single source of truth)
 */
declare const TOOL_CONFIGS: Record<DrawTool, ToolConfig>;
/**
 * Get tool config by ID
 */
declare function getToolConfig(tool: DrawTool): ToolConfig;
/**
 * Maps tools to the shape type they create/modify
 *
 * null = tool doesn't create shapes (e.g., select)
 * Used to derive creation behavior from shape registry.
 */
declare const TOOL_TARGET_SHAPE: Record<DrawTool, string | null>;
/**
 * Get the target shape type for a tool
 *
 * @param tool - The drawing tool
 * @returns Shape type string or null if tool doesn't target a shape
 */
declare function getToolTargetShape(tool: DrawTool): string | null;

/**
 * State type definitions for Doodl
 */

/**
 * Current version of the state format
 */
declare const DRAWING_STATE_VERSION = 1;
/**
 * Metadata for a drawing state
 */
interface DrawingMetadata {
    /** Creation timestamp (ISO 8601) */
    createdAt: string;
    /** Last modification timestamp (ISO 8601) */
    modifiedAt: string;
    /** Source identifier (consumer-defined) */
    source?: string;
    /** Page or layer index (consumer-defined) */
    pageIndex?: number;
    /** Custom metadata (consumer-defined) */
    custom?: Record<string, unknown>;
}
/**
 * Complete drawing state (serializable)
 */
interface DrawingState {
    /** State format version */
    version: number;
    /** All shapes in the drawing */
    shapes: DrawShape[];
    /** Optional metadata */
    metadata?: DrawingMetadata;
}
/**
 * Create an empty drawing state
 */
declare function createEmptyState(source?: DrawingMetadata["source"]): DrawingState;
/**
 * Selection state
 */
interface SelectionState {
    /** Set of selected shape IDs */
    selectedIds: Set<string>;
    /** Primary selected shape (for property editing) */
    primaryId: string | null;
}
/**
 * Create empty selection state
 */
declare function createEmptySelection(): SelectionState;
/**
 * Active drawing state (during drawing operation)
 */
interface ActiveDrawingState {
    /** Whether a drawing operation is in progress */
    isDrawing: boolean;
    /** Starting point of the drawing */
    startPoint: {
        x: number;
        y: number;
    } | null;
    /** Current point during drawing */
    currentPoint: {
        x: number;
        y: number;
    } | null;
    /** Preview shape (not yet committed) */
    previewShape: DrawShape | null;
    /** Points collected for polygon/freehand */
    collectedPoints: {
        x: number;
        y: number;
    }[];
}
/**
 * Create idle active drawing state
 */
declare function createIdleDrawingState(): ActiveDrawingState;
/**
 * Complete runtime state
 */
interface DoodlRuntimeState {
    /** Persisted drawing state */
    drawing: DrawingState;
    /** Current selection */
    selection: SelectionState;
    /** Active drawing operation */
    activeDrawing: ActiveDrawingState;
    /** Current tool */
    activeTool: DrawTool;
    /** Current style for new shapes */
    currentStyle: ShapeStyle;
    /** History state */
    history: {
        canUndo: boolean;
        canRedo: boolean;
    };
}
/**
 * Shape update payload
 */
interface ShapeUpdate {
    /** Shape ID */
    id: string;
    /** Partial shape properties to update */
    updates: Partial<DrawShape>;
}
/**
 * Batch update for multiple shapes
 */
interface BatchShapeUpdate {
    /** Updates to apply */
    updates: ShapeUpdate[];
}

/**
 * Rectangle hit testing
 */

/**
 * Test if a point is inside a rectangle
 */
declare function hitTestRect(point: Point, rect: RectShape): boolean;
/**
 * Test if a point is on the stroke of a rectangle
 */
declare function hitTestRectStroke(point: Point, rect: RectShape, tolerance?: number): boolean;

/**
 * Rectangle renderer
 */

/**
 * Render a rectangle
 */
declare function renderRect(ctx: CanvasRenderingContext2D, rect: RectShape): void;

/**
 * Rectangle transformation
 */

/**
 * Transform a rectangle by delta
 */
declare function transformRect(rect: RectShape, delta: Point): RectShape;
/**
 * Get position of a rectangle (top-left corner)
 */
declare function getRectPosition(rect: RectShape): Point;

/**
 * Rectangle validation
 */

/**
 * Validate a rectangle shape
 */
declare function isValidRect(obj: unknown): obj is RectShape;

/**
 * Ellipse Controller
 *
 * Handles ellipse/circle drawing with modifier support.
 * - Shift: Constrain to circle
 * - Alt: Draw from center
 */

/**
 * Ellipse controller
 */
declare class EllipseController extends BaseController {
    /**
     * Create the ellipse shape from current bounds
     */
    protected createShape(): DrawShape | null;
    /**
     * Create preview ellipse for rendering
     */
    protected createPreview(): DrawShape | null;
}
/**
 * Create a new ellipse controller
 */
declare function createEllipseController(): EllipseController;

/**
 * Ellipse hit testing
 */

/**
 * Test if a point is inside an ellipse
 */
declare function hitTestEllipse(point: Point, ellipse: EllipseShape): boolean;
/**
 * Test if a point is on the stroke of an ellipse
 */
declare function hitTestEllipseStroke(point: Point, ellipse: EllipseShape, tolerance?: number): boolean;

/**
 * Ellipse renderer
 */

/**
 * Render an ellipse
 */
declare function renderEllipse(ctx: CanvasRenderingContext2D, ellipse: EllipseShape): void;

/**
 * Ellipse transformation
 */

/**
 * Transform an ellipse by delta
 */
declare function transformEllipse(ellipse: EllipseShape, delta: Point): EllipseShape;
/**
 * Get position of an ellipse (center)
 */
declare function getEllipsePosition(ellipse: EllipseShape): Point;

/**
 * Ellipse validation
 */

/**
 * Validate an ellipse shape
 */
declare function isValidEllipse(obj: unknown): obj is EllipseShape;

/**
 * Polygon Controller
 *
 * Handles polygon drawing with click-to-add-vertex interaction.
 * - Click: Add vertex
 * - Double-click: Close polygon
 * - Click near start: Close polygon
 * - Escape: Cancel
 */

/**
 * Polygon controller
 */
declare class PolygonController implements MultiClickController<DrawShape> {
    private _isDrawing;
    private _points;
    private _currentPoint;
    private _style;
    private _modifiers;
    onStart(point: Point, style: ShapeStyle, modifiers: DrawModifiers, _context: ControllerContext<DrawShape>): ControllerAction<DrawShape>;
    onMove(point: Point, modifiers: DrawModifiers): ControllerAction<DrawShape>;
    onEnd(): ControllerAction<DrawShape>;
    onDblClick(_point?: Point, _modifiers?: DrawModifiers, _context?: ControllerContext<DrawShape>): ControllerAction<DrawShape>;
    canClose(): boolean;
    isNearStart(): boolean;
    onCancel(): void;
    reset(): void;
    /**
     * Add a vertex at the given point
     */
    private addVertex;
    /**
     * Close polygon and return finished shape
     */
    private closeAndFinish;
    /**
     * Create preview polygon for rendering
     */
    private createPreview;
}
/**
 * Create a new polygon controller
 */
declare function createPolygonController(): PolygonController;

/**
 * Polygon hit testing
 */

/**
 * Test if a point is inside a polygon using ray casting algorithm
 */
declare function hitTestPolygon(point: Point, vertices: Point[]): boolean;
/**
 * Test if a point is on the stroke of a polygon
 */
declare function hitTestPolygonStroke(point: Point, vertices: Point[], strokeWidth?: number, tolerance?: number): boolean;

/**
 * Polygon renderer
 */

/**
 * Render a polygon
 */
declare function renderPolygon(ctx: CanvasRenderingContext2D, polygon: PolygonShape): void;

/**
 * Polygon transformation
 */

/**
 * Transform a polygon by delta
 */
declare function transformPolygon(polygon: PolygonShape, delta: Point): PolygonShape;
/**
 * Get position of a polygon (first point)
 */
declare function getPolygonPosition(polygon: PolygonShape): Point;

/**
 * Polygon validation
 */

/**
 * Validate a polygon shape
 */
declare function isValidPolygon(obj: unknown): obj is PolygonShape;

/**
 * Decorative selection / marker chrome built on sharp freehand polylines.
 *
 * Hosts (e.g. annotate overlays) use these instead of hand-rolling 2-point
 * freehand segments to dodge quadratic smoothing.
 */

interface InkBracketBounds {
    x: number;
    y: number;
    width: number;
    height: number;
}
interface CreateInkBracketShapesOptions {
    /** Outset beyond the bounds before drawing arms (default: 2). */
    pad?: number;
    /** Max arm length along each edge (default: 10). */
    armMax?: number;
    /**
     * Stable id prefix; shapes are `${prefix}:tl` / `${prefix}:br`.
     * When omitted, each shape gets a fresh generated id.
     */
    idPrefix?: string;
}
/**
 * Two L-shaped corner marks (top-left + bottom-right) as sharp polylines.
 * Returns an empty array when the geometry cannot host a positive arm.
 */
declare function createInkBracketShapes(bounds: InkBracketBounds, style: ShapeStyle, options?: CreateInkBracketShapesOptions): FreehandShape[];
/** Axis-aligned rect an underline is measured against (page units). */
interface UnderlineRect {
    x: number;
    y: number;
    width: number;
    height: number;
}
/** Where a length-limited underline sits within the available span. */
type UnderlineAlign = "start" | "center" | "end";
interface UnderlineBelowRectOptions {
    /**
     * Vertical gap between the rect's bottom edge and the underline (page units,
     * default 0). NOTE: a zero-area horizontal path is stroked *centred* on this
     * y, so with `ShapeStyle.screenSpaceStroke` the visible clearance is only
     * `gap` minus half the on-screen stroke width converted to page space — and
     * that clearance shrinks as the viewer zooms out. Pick a `gap` that clears
     * half the stroke in page space at the lowest zoom you care about.
     */
    gap?: number;
    /** Horizontal inset applied to each side before measuring (page units, default 0). */
    inset?: number;
    /**
     * Cap the underline length (page units). When omitted the line spans the
     * full inset width. Clamped to the available span.
     */
    maxWidth?: number;
    /** Placement of a `maxWidth`-limited line within the span (default `"start"`). */
    align?: UnderlineAlign;
    /** Stable shape id (a fresh id is generated when omitted). */
    id?: string;
}
/**
 * Pure geometry: a straight horizontal underline placed just *below* a rect's
 * bottom edge (`rect.y + rect.height + gap`). Returns a sharp two-point
 * polyline the consumer styles/positions in a layer; it performs NO text,
 * word, lexeme, or occurrence detection — the caller owns what/when to draw.
 *
 * Returns `null` when the inset span collapses to a non-positive width.
 */
declare function underlineBelowRect(rect: UnderlineRect, style: ShapeStyle, options?: UnderlineBelowRectOptions): FreehandShape | null;

/**
 * Freehand Controller
 *
 * Handles freehand path drawing with continuous point capture.
 * - Mouse down: Start path
 * - Mouse move: Capture points
 * - Mouse up: Complete path with simplification
 */

/**
 * Freehand controller
 */
declare class FreehandController implements DrawingController<DrawShape> {
    private _isDrawing;
    private _points;
    private _style;
    private _modifiers;
    private _epsilon;
    private _closePath;
    /**
     * Set simplification epsilon
     */
    setEpsilon(epsilon: number): void;
    /**
     * Set whether to close the path
     */
    setClosePath(close: boolean): void;
    onStart(point: Point, style: ShapeStyle, modifiers: DrawModifiers, _context: ControllerContext<DrawShape>): ControllerAction<DrawShape>;
    onMove(point: Point, modifiers: DrawModifiers): ControllerAction<DrawShape>;
    onEnd(): ControllerAction<DrawShape>;
    onCancel(): void;
    reset(): void;
    /**
     * Create preview freehand for rendering
     */
    private createPreview;
}
/**
 * Create a new freehand controller
 */
declare function createFreehandController(): FreehandController;
/**
 * Create a highlight controller (freehand with closed path)
 */
declare function createHighlightController(): FreehandController;

/**
 * Freehand hit testing
 */

/**
 * Test if a point is on a freehand path stroke
 */
declare function hitTestFreehandStroke(point: Point, path: Point[], closed: boolean, strokeWidth?: number, tolerance?: number): boolean;
/**
 * Test if a point is inside a closed freehand path
 * (Uses polygon hit test for closed paths)
 */
declare function hitTestFreehandFill(point: Point, path: Point[]): boolean;

/**
 * Freehand path renderer
 */

/**
 * Render a freehand path
 */
declare function renderFreehand(ctx: CanvasRenderingContext2D, freehand: FreehandShape): void;

/**
 * Path Simplification - Ramer-Douglas-Peucker Algorithm
 *
 * Reduces the number of points in a path while preserving its shape.
 */

/**
 * Default epsilon (tolerance) for simplification
 */
declare const DEFAULT_EPSILON = 2;
/**
 * Ramer-Douglas-Peucker algorithm implementation
 *
 * Recursively simplifies a polyline by removing points that don't
 * significantly affect the shape.
 *
 * @param points - Input points
 * @param epsilon - Maximum distance a point can be from the line
 * @returns Simplified points
 */
declare function simplifyPath(points: Point[], epsilon?: number): Point[];
/**
 * Simplify path with minimum point count
 *
 * Ensures the simplified path has at least minPoints points.
 *
 * @param points - Input points
 * @param epsilon - Maximum distance tolerance
 * @param minPoints - Minimum number of points to keep
 * @returns Simplified points with at least minPoints
 */
declare function simplifyPathWithMinPoints(points: Point[], epsilon?: number, minPoints?: number): Point[];
/**
 * Calculate path length
 */
declare function getPathLength(points: Point[]): number;
/**
 * Resample path to have evenly spaced points
 *
 * @param points - Input points
 * @param numPoints - Number of points in output
 * @returns Resampled points
 */
declare function resamplePath(points: Point[], numPoints: number): Point[];
/**
 * Smooth path using moving average
 *
 * @param points - Input points
 * @param windowSize - Size of the smoothing window (must be odd)
 * @returns Smoothed points
 */
declare function smoothPath(points: Point[], windowSize?: number): Point[];

/**
 * Freehand transformation
 */

/**
 * Transform a freehand path by delta
 */
declare function transformFreehand(freehand: FreehandShape, delta: Point): FreehandShape;
/**
 * Get position of a freehand path (first point)
 */
declare function getFreehandPosition(freehand: FreehandShape): Point;

/**
 * Freehand validation
 */

/**
 * Validate a freehand shape
 */
declare function isValidFreehand(obj: unknown): obj is FreehandShape;

/**
 * Text validation
 */

/**
 * Validate text shape
 */
declare function isValidText(obj: unknown): obj is TextShape;

/**
 * Text Highlight factory and defaults
 */

/**
 * Default text highlight style (yellow marker)
 */
declare const DEFAULT_TEXT_HIGHLIGHT_STYLE: ShapeStyle;
/**
 * Create a text highlight shape
 */
declare function createTextHighlightShape(rects: Bounds[], text: string, style?: ShapeStyle, anchor?: TextHighlightAnchor): TextHighlightShape;
/**
 * Get bounding box of a text highlight (combined bounds of all rects)
 */
declare function getTextHighlightBounds(shape: TextHighlightShape): Bounds;

/**
 * Text Highlight Merge - Merge overlapping/adjacent highlight rects
 *
 * Supports:
 * 1. Intra-shape: Merge rects within a single selection
 * 2. Inter-shape: Merge new highlight with existing highlights
 *
 * Algorithm:
 * 1. Group rects by Y-center (same text line)
 * 2. Sort each row by X
 * 3. Merge overlapping/adjacent rects in row
 */

interface HighlightMergeOptions {
    /** Y-tolerance for same-row grouping (default: 3) */
    rowTolerance?: number;
    /** X-gap tolerance for adjacent merge (default: 2) */
    gapTolerance?: number;
}
/**
 * Merge overlapping/adjacent highlight rects into minimal set
 */
declare function mergeHighlightRects(rects: Bounds[], options?: HighlightMergeOptions): Bounds[];

/**
 * Text Highlight renderer - Marker-like effect
 *
 * Creates an organic, hand-drawn highlighter appearance with:
 * - Slightly wavy/uneven edges
 * - Tapered capsule-like ends
 * - Layered rendering for depth
 * - Subtle opacity variation
 *
 * Performance optimization: Path2D caching to avoid regenerating
 * paths every frame.
 */

/**
 * Marker rendering settings (configurable at runtime)
 */
interface MarkerSettings {
    /** Number of segments for wavy edges (2-20) */
    edgeSegments: number;
    /** Maximum edge waviness in pixels (0-5) */
    waveAmplitude: number;
    /** Taper ratio at ends (0-1, how much to narrow) */
    endTaper: number;
    /** Capsule end radius ratio relative to height (0-1) */
    capsuleRatio: number;
    /** Glow layer opacity multiplier (0-1) */
    glowOpacity: number;
    /** Main layer opacity multiplier (0-1) */
    mainOpacity: number;
    /** Center layer opacity multiplier (0-1) */
    centerOpacity: number;
    /** Glow layer size expansion in pixels */
    glowExpand: number;
    /** Center layer inset ratio (0-0.5) */
    centerInset: number;
}
/**
 * Default marker settings
 */
declare const DEFAULT_MARKER_SETTINGS: MarkerSettings;
/**
 * Current marker settings (mutable for runtime tuning)
 */
declare const markerSettings: MarkerSettings;
/**
 * Update marker settings
 */
declare function setMarkerSettings(settings: Partial<MarkerSettings>): void;
/**
 * Reset marker settings to defaults
 */
declare function resetMarkerSettings(): void;

/**
 * Selection UI - Outlines, handles, rendering
 *
 * Renders selection bounds and resize handles for selected shapes.
 * Uses pixel snapping for crisp 1px lines on all displays.
 */

/** Handle size in pixels */
declare const HANDLE_SIZE = 8;
/** Handle border width */
declare const HANDLE_BORDER_WIDTH = 1;
/** Selection outline width */
declare const SELECTION_OUTLINE_WIDTH = 1;
/** Selection outline color */
declare const SELECTION_OUTLINE_COLOR = "#3B82F6";
/** Selection outline dash pattern */
declare const SELECTION_OUTLINE_DASH: number[];
/** Handle fill color */
declare const HANDLE_FILL_COLOR = "#FFFFFF";
/** Handle border color */
declare const HANDLE_BORDER_COLOR = "#3B82F6";
/**
 * Handle position identifiers
 */
type HandlePosition = "top-left" | "top" | "top-right" | "right" | "bottom-right" | "bottom" | "bottom-left" | "left";
/**
 * Get handle positions for a bounding box
 */
declare function getHandlePositions(bounds: Bounds): Map<HandlePosition, Point>;
/**
 * Get cursor for a handle position
 */
declare function getHandleCursor(position: HandlePosition): string;
/**
 * Hit test for handle at a point
 */
declare function hitTestHandle(point: Point, bounds: Bounds, tolerance?: number): HandlePosition | null;
/**
 * Render selection outline for a shape
 */
declare function renderSelectionOutline(ctx: CanvasRenderingContext2D, shape: DrawShape): void;
/**
 * Render selection outline for bounds
 *
 * Uses pixel snapping for crisp 1px lines.
 */
declare function renderSelectionBounds(ctx: CanvasRenderingContext2D, bounds: Bounds): void;
/**
 * Render resize handles for a shape
 */
declare function renderSelectionHandles(ctx: CanvasRenderingContext2D, shape: DrawShape): void;
/**
 * Render resize handles for bounds
 *
 * Uses pixel snapping for crisp handle borders.
 */
declare function renderHandlesForBounds(ctx: CanvasRenderingContext2D, bounds: Bounds): void;
/**
 * Render complete selection (outline + handles) for a shape.
 * Non-editable shapes get outline only (no resize chrome).
 */
declare function renderSelection(ctx: CanvasRenderingContext2D, shape: DrawShape): void;
/**
 * Render complete selection for multiple shapes
 */
declare function renderMultiSelection(ctx: CanvasRenderingContext2D, shapes: DrawShape[]): void;
/**
 * Get combined bounding box of multiple shapes
 */
declare function getCombinedBounds(shapes: DrawShape[]): Bounds | null;

/**
 * Transform System - Unified transformation for shapes
 *
 * Provides a clean abstraction for:
 * - Translate (move/drag)
 * - Scale (resize via handles)
 * - Future: Rotate, Skew
 *
 * @module shapes/select/transform
 */

/**
 * Transform operation type
 */
type TransformType = "translate" | "scale";
/**
 * Transform origin for scale operations
 */
interface TransformOrigin {
    x: number;
    y: number;
}
/**
 * Transform parameters
 */
interface Transform {
    type: TransformType;
    /** Translation delta */
    translate?: Point;
    /** Scale factors */
    scale?: {
        x: number;
        y: number;
    };
    /** Origin point for scaling */
    origin?: TransformOrigin;
    /** New bounds after transformation */
    bounds?: Bounds;
}
/**
 * Transform state for tracking an active transformation
 */
interface TransformState {
    /** Transform type in progress */
    type: TransformType;
    /** Starting mouse position */
    startPoint: Point;
    /** Current mouse position */
    currentPoint: Point;
    /** Original bounds of selection */
    originalBounds: Bounds;
    /** Handle being dragged (for scale) */
    handle: HandlePosition | null;
    /** Whether to constrain proportions */
    constrain: boolean;
    /** Original shapes before transform */
    originalShapes: Map<string, DrawShape>;
}
/**
 * Calculate translate transform from drag delta
 */
declare function calculateTranslate(startPoint: Point, currentPoint: Point): Transform;
/**
 * Calculate scale transform from handle drag
 */
declare function calculateScale(originalBounds: Bounds, startPoint: Point, currentPoint: Point, handle: HandlePosition, constrain: boolean): Transform;
/**
 * Apply a transform to a single shape
 */
declare function applyTransform(shape: DrawShape, transform: Transform, originalBounds: Bounds): DrawShape;
/**
 * Apply translation to a shape using the shape registry's transform function
 */
declare function applyTranslate(shape: DrawShape, delta: Point): DrawShape;
/**
 * Apply scale transform to a shape
 *
 * Note: Scale is more complex than translate - each shape type needs specific
 * handling for its geometry. Unlike translate (which uses registry.transform()),
 * scale logic is centralized here since shapes have different scaling semantics.
 */
declare function applyScale(shape: DrawShape, transform: Transform, selectionBounds: Bounds): DrawShape;
/**
 * Apply transform to multiple shapes
 */
declare function applyTransformToShapes(shapes: Map<string, DrawShape>, transform: Transform, originalBounds: Bounds): DrawShape[];

/**
 * Vertex Editing - Figma-like polygon vertex manipulation
 *
 * Features:
 * - Double-click polygon to enter vertex edit mode
 * - Drag vertices to reposition them
 * - Visual feedback with vertex handles
 * - Exit edit mode by clicking outside or pressing Escape
 */

/**
 * Vertex edit state
 */
interface VertexEditState {
    /** ID of shape being edited */
    shapeId: string;
    /** Index of vertex being dragged (null if not dragging) */
    draggingVertexIndex: number | null;
    /** Index of hovered vertex (for visual feedback) */
    hoveredVertexIndex: number | null;
    /** Index of hovered edge (for adding vertices) */
    hoveredEdgeIndex: number | null;
    /** Original points before drag started */
    originalPoints: Point[] | null;
    /** Start point of drag operation */
    dragStartPoint: Point | null;
}

/**
 * Select Controller - Unified selection with transform (drag & resize)
 *
 * Handles:
 * - Click to select shapes
 * - Shift+click for multi-select
 * - Drag to move (translate)
 * - Handle drag to resize (scale)
 * - Double-click polygon to enter vertex edit mode
 * - Vertex dragging in edit mode
 */

/**
 * Controller mode
 */
type SelectMode = "idle" | "transforming" | "vertex-editing";
/**
 * Select controller with integrated transform support
 */
declare class SelectController implements DrawingController<DrawShape> {
    private _state;
    private _context;
    onStart(point: Point, _style: ShapeStyle, modifiers: DrawModifiers, context: ControllerContext<DrawShape>): ControllerAction<DrawShape>;
    onMove(point: Point, modifiers: DrawModifiers): ControllerAction<DrawShape>;
    onEnd(): ControllerAction<DrawShape>;
    /**
     * Handle double-click - enters vertex edit mode for polygons
     */
    onDblClick(point: Point, _modifiers: DrawModifiers, context: ControllerContext<DrawShape>): ControllerAction<DrawShape>;
    /**
     * Handle keyboard events - Delete/Backspace removes hovered vertex
     */
    onKeyDown(key: string, _modifiers: DrawModifiers, context: ControllerContext<DrawShape>): ControllerAction<DrawShape>;
    onCancel(): void;
    reset(): void;
    private _resetTransform;
    private _beginTransform;
    private _beginVertexDrag;
    /**
     * Add a new vertex at the clicked edge position
     */
    private _addVertexAtEdge;
    private _handleVertexDrag;
    private _endVertexDrag;
    private _exitVertexEditMode;
    /**
     * Update vertex/edge hover state for visual feedback
     */
    private _updateVertexHover;
    private _getSelectionBounds;
    /** True when every selected shape allows drag/resize */
    private _selectionIsEditable;
    /**
     * Get current mode
     */
    getMode(): SelectMode;
    /**
     * Get active transform type (if transforming)
     */
    getTransformType(): TransformType | null;
    /**
     * Get active resize handle (if scaling)
     */
    getActiveHandle(): HandlePosition | null;
    /**
     * Check if currently transforming
     */
    isTransforming(): boolean;
    /**
     * Check if in vertex edit mode
     */
    isVertexEditing(): boolean;
    /**
     * Get vertex edit state (if editing)
     */
    getVertexEditState(): VertexEditState | null;
    /**
     * Exit vertex edit mode programmatically
     */
    exitVertexEdit(): void;
    /**
     * Enter vertex edit mode for a polygon
     */
    enterVertexEdit(shapeId: string): boolean;
}
/**
 * Create select controller instance
 */
declare function createSelectController(): SelectController;

/**
 * Doodl Configuration
 *
 * Centralized configuration for thresholds and defaults.
 * Values can be overridden via DoodlOptions.
 */
/**
 * Minimum size for a valid shape (in pixels)
 */
declare const MIN_SHAPE_SIZE = 2;
/**
 * Distance threshold to close polygon by clicking near start (in pixels)
 */
declare const POLYGON_CLOSE_THRESHOLD = 15;
/**
 * Minimum vertices required for a valid polygon
 */
declare const MIN_POLYGON_VERTICES = 3;
/**
 * Default tolerance for stroke hit testing (in pixels)
 */
declare const DEFAULT_HIT_TOLERANCE = 5;
/**
 * Handle hit test tolerance (extra pixels around handle)
 */
declare const HANDLE_HIT_TOLERANCE = 4;
/**
 * Default epsilon for Ramer-Douglas-Peucker simplification
 */
declare const DEFAULT_SIMPLIFICATION_EPSILON = 2;
/**
 * Minimum points to keep after simplification
 */
declare const MIN_SIMPLIFIED_POINTS = 3;
/**
 * Default maximum history size for undo/redo
 */
declare const DEFAULT_HISTORY_SIZE = 50;

/**
 * HistoryDriver - Generic snapshot-based undo/redo management
 *
 * Responsibilities:
 * - Managing undo/redo stacks
 * - Snapshot capture and restoration
 * - History size limits
 * - Change notifications
 */
interface HistoryState {
    canUndo: boolean;
    canRedo: boolean;
    undoCount: number;
    redoCount: number;
}
interface HistoryDriverOptions {
    /** Maximum history size (default: 50) */
    maxSize?: number;
}
type HistoryChangeCallback = (state: HistoryState) => void;
/**
 * Generic snapshot-based history driver for undo/redo
 *
 * @template T - The type of snapshots being stored
 */
declare class HistoryDriver<T> {
    private _undoStack;
    private _redoStack;
    private _maxSize;
    private _onChange;
    constructor(options?: HistoryDriverOptions);
    /**
     * Push current state to undo stack before making changes
     * Clears redo stack (new action invalidates redo history)
     */
    push(snapshot: T): void;
    /**
     * Undo: Move current state to redo, restore previous from undo
     * @param currentSnapshot - The current state before undoing
     * @returns The previous state to restore, or null if nothing to undo
     */
    undo(currentSnapshot: T): T | null;
    /**
     * Redo: Move current state to undo, restore next from redo
     * @param currentSnapshot - The current state before redoing
     * @returns The next state to restore, or null if nothing to redo
     */
    redo(currentSnapshot: T): T | null;
    /** Check if undo is available */
    canUndo(): boolean;
    /** Check if redo is available */
    canRedo(): boolean;
    /** Get undo stack size */
    getUndoCount(): number;
    /** Get redo stack size */
    getRedoCount(): number;
    /** Get current history state */
    getState(): HistoryState;
    /** Set maximum history size */
    setMaxSize(size: number): void;
    /** Get maximum history size */
    getMaxSize(): number;
    /** Clear all history */
    clear(): void;
    /** Set change callback */
    setOnChange(callback: HistoryChangeCallback | null): void;
    private _notifyChange;
}
/**
 * Create a new HistoryDriver instance
 */
declare function createHistoryDriver<T>(options?: HistoryDriverOptions): HistoryDriver<T>;

/**
 * KeyboardDriver - Keyboard input handling
 *
 * Encapsulates keyboard event handling, modifier tracking,
 * and command detection (undo, redo, delete, escape).
 *
 * Commands are never claimed while focus is in an editable field
 * (input / textarea / select / contenteditable) so Backspace, Escape,
 * and Ctrl+Z keep their native text-editing behavior.
 */

/**
 * Keyboard command types
 */
type KeyboardCommand = "undo" | "redo" | "delete" | "escape";
/**
 * Keyboard driver callbacks
 */
interface KeyboardDriverCallbacks {
    /** Called when a command is detected */
    onCommand?: (command: KeyboardCommand) => void;
    /** Called when modifiers change */
    onModifiersChange?: (modifiers: DrawModifiers) => void;
}
/**
 * Keyboard driver options
 */
interface KeyboardDriverOptions {
    /** Target element (defaults to window) */
    target?: EventTarget;
    /** Whether keyboard input is disabled */
    disabled?: boolean;
}
/**
 * True when keyboard events should stay with a text field / form control
 * instead of becoming canvas commands (delete selection, undo shapes, …).
 *
 * Duck-typed so unit tests can run without a full DOM implementation.
 */
declare function isEditableKeyboardTarget(target: EventTarget | null): boolean;
/**
 * KeyboardDriver - Handles keyboard input
 */
declare class KeyboardDriver {
    private _target;
    private _callbacks;
    private _disabled;
    private _modifiers;
    private _boundKeyDown;
    private _boundKeyUp;
    constructor(callbacks: KeyboardDriverCallbacks, options?: KeyboardDriverOptions);
    /**
     * Destroy and cleanup
     */
    destroy(): void;
    private _attach;
    private _detach;
    /**
     * Get current modifiers
     */
    getModifiers(): DrawModifiers;
    /**
     * Set disabled state
     */
    setDisabled(disabled: boolean): void;
    /**
     * Check if disabled
     */
    isDisabled(): boolean;
    private _handleKeyDown;
    private _handleKeyUp;
    private _updateModifiers;
    private _detectCommand;
}
/**
 * Create a new KeyboardDriver instance
 */
declare function createKeyboardDriver(callbacks: KeyboardDriverCallbacks, options?: KeyboardDriverOptions): KeyboardDriver;

/**
 * MouseDriver - Handles mouse event management for canvas interactions
 *
 * Responsibilities:
 * - Attaching/detaching mouse event listeners
 * - Coordinate conversion (client → canvas)
 * - Tracking modifier keys (shift, ctrl, alt)
 * - Managing window-level listeners during drag operations
 */

interface MouseDriverCallbacks {
    onStart: (point: Point, modifiers: DrawModifiers) => void;
    onMove: (point: Point, modifiers: DrawModifiers) => void;
    onEnd: (point: Point, modifiers: DrawModifiers) => void;
    onDblClick: (point: Point, modifiers: DrawModifiers) => void;
    /** Called on mouse move when not dragging (for multi-click tools like polygon) */
    onHover?: (point: Point, modifiers: DrawModifiers) => void;
}
interface MouseDriverOptions {
    /** Scale factor for coordinate conversion */
    scale?: number;
    /** Whether interactions are disabled */
    disabled?: boolean;
    /** Clamp points to canvas bounds (default: true) */
    clamp?: boolean;
}
declare class MouseDriver {
    private _canvas;
    private _callbacks;
    private _isActive;
    private _scale;
    private _disabled;
    private _clamp;
    private _modifiers;
    private _boundHandleMouseDown;
    private _boundHandleMouseMove;
    private _boundHandleMouseUp;
    private _boundHandleDblClick;
    private _boundHandleCanvasMouseMove;
    constructor(canvas: HTMLCanvasElement, callbacks: MouseDriverCallbacks, options?: MouseDriverOptions);
    /** Cleanup and detach all event listeners */
    destroy(): void;
    private _attachEvents;
    private _detachEvents;
    private _attachWindowEvents;
    private _detachWindowEvents;
    private _getCanvasPoint;
    private _updateModifiers;
    private _handleMouseDown;
    private _handleMouseMove;
    private _handleMouseUp;
    private _handleDblClick;
    /**
     * Handle canvas mousemove (fires onHover when not dragging)
     * Used for multi-click tools like polygon that need cursor tracking between clicks
     */
    private _handleCanvasMouseMove;
    /** Check if a drag operation is in progress */
    isActive(): boolean;
    /** Get current modifier state */
    getModifiers(): DrawModifiers;
    /** Set scale factor for coordinate conversion */
    setScale(scale: number): void;
    /** Enable/disable mouse interactions */
    setDisabled(disabled: boolean): void;
    /** Enable/disable clamping to canvas bounds */
    setClamp(clamp: boolean): void;
    /** Cancel current drag operation */
    cancel(): void;
}
/**
 * Create a new MouseDriver instance
 */
declare function createMouseDriver(canvas: HTMLCanvasElement, callbacks: MouseDriverCallbacks, options?: MouseDriverOptions): MouseDriver;

/**
 * PointerDriver - Unified input handling for mouse, touch, and pen
 *
 * Replaces MouseDriver with PointerEvent-based handling that works across:
 * - Mouse (desktop)
 * - Touch (mobile/tablet)
 * - Pen/Stylus (drawing tablets)
 *
 * Features:
 * - Coordinate conversion (client → canvas)
 * - Modifier key tracking
 * - Multi-touch prevention (only tracks primary pointer)
 * - Pressure sensitivity (for pen input)
 */

/**
 * Extended point with pressure info (for pen/stylus)
 */
interface PointerPoint extends Point {
    /** Pressure value 0-1 (1 for mouse, variable for pen/touch) */
    pressure: number;
    /** Pointer type: mouse, touch, or pen */
    pointerType: "mouse" | "touch" | "pen";
}
interface PointerDriverCallbacks {
    onStart: (point: PointerPoint, modifiers: DrawModifiers) => void;
    onMove: (point: PointerPoint, modifiers: DrawModifiers) => void;
    onEnd: (point: PointerPoint, modifiers: DrawModifiers) => void;
    onDblClick: (point: PointerPoint, modifiers: DrawModifiers) => void;
    /** Called on pointer move when not dragging (for multi-click tools like polygon) */
    onHover?: (point: PointerPoint, modifiers: DrawModifiers) => void;
}
interface PointerDriverOptions {
    /** Scale factor for coordinate conversion */
    scale?: number;
    /** Whether interactions are disabled */
    disabled?: boolean;
    /** Prevent default touch behavior (scrolling) */
    preventTouchDefault?: boolean;
}
declare class PointerDriver {
    private _canvas;
    private _callbacks;
    private _activePointerId;
    private _scale;
    private _disabled;
    private _preventTouchDefault;
    private _modifiers;
    private _boundHandlePointerDown;
    private _boundHandlePointerMove;
    private _boundHandlePointerUp;
    private _boundHandlePointerCancel;
    private _boundHandleDblClick;
    private _boundPreventTouchScroll;
    private _boundHandleCanvasPointerMove;
    constructor(canvas: HTMLCanvasElement, callbacks: PointerDriverCallbacks, options?: PointerDriverOptions);
    destroy(): void;
    private _attachEvents;
    private _detachEvents;
    private _attachWindowEvents;
    private _detachWindowEvents;
    private _preventTouchScroll;
    private _getCanvasPoint;
    private _updateModifiers;
    private _handlePointerDown;
    private _handlePointerMove;
    private _handlePointerUp;
    private _handlePointerCancel;
    private _handleDblClick;
    /**
     * Handle canvas pointermove (fires onHover when not dragging)
     * Used for multi-click tools like polygon that need cursor tracking between clicks
     */
    private _handleCanvasPointerMove;
    /** Check if a pointer operation is in progress */
    isActive(): boolean;
    /** Get current modifier state */
    getModifiers(): DrawModifiers;
    /** Set scale factor for coordinate conversion */
    setScale(scale: number): void;
    /** Enable/disable pointer interactions */
    setDisabled(disabled: boolean): void;
    /** Cancel current pointer operation */
    cancel(): void;
}
/**
 * Create a new PointerDriver instance
 */
declare function createPointerDriver(canvas: HTMLCanvasElement, callbacks: PointerDriverCallbacks, options?: PointerDriverOptions): PointerDriver;

/**
 * Activation-frame animations for `Doodl.ping()`.
 *
 * Built-in presets render on the canvas over a shape's bounds.
 * Custom strategies can be registered by name via
 * `registerActivationAnimation()`.
 */
type BuiltinActivationAnimation = "ping" | "locateFlash" | "pulse";
/** Preset name or a custom registered strategy id. */
type ActivationAnimationType = BuiltinActivationAnimation | (string & {});
interface ActivationAnimationFrame {
    /** Progress 0..1 within the effect duration. */
    t: number;
    /** Shape bounds in logical (unscaled) canvas units. */
    x: number;
    y: number;
    width: number;
    height: number;
    color: [number, number, number];
    /** Current render scale (CSS px per logical unit). */
    scale: number;
}
type ActivationAnimationRenderer = (ctx: CanvasRenderingContext2D, frame: ActivationAnimationFrame) => void;
/** Register or replace an activation animation strategy by name. */
declare function registerActivationAnimation(type: string, renderer: ActivationAnimationRenderer): void;
/** Resolve a renderer for a type; falls back to `"ping"` when unknown. */
declare function getActivationAnimationRenderer(type: ActivationAnimationType): ActivationAnimationRenderer;
/** Default duration (ms) when `PingOptions.duration` is omitted. */
declare function defaultDurationForAnimation(type: ActivationAnimationType): number;
/** Default RGB when `PingOptions.color` is omitted. */
declare function defaultColorForAnimation(type: ActivationAnimationType): [number, number, number];

/**
 * RenderDriver - Canvas rendering with RAF loop
 *
 * Handles canvas rendering lifecycle:
 * - RAF-based render loop
 * - Dirty rectangle optimization for partial re-rendering
 * - High-DPI (Retina) support with DPR-aware canvas sizing
 * - GPU-optimized canvas context options
 * - Scale and background
 * - Shape/selection/preview rendering
 * - Edit mode rendering (delegated to shape modules)
 *
 * Architecture: Shape-centric - render driver is agnostic to specific shape types.
 * Edit mode and selection rendering is delegated to shape modules via dispatch.
 */

/**
 * Ephemeral visual ping effect rendered over a shape.
 * Managed by Doodl, rendered by RenderDriver.
 */
interface PingEffect {
    shapeId: string;
    startTime: number;
    duration: number;
    color: [number, number, number];
    /** Animation preset (default behavior is `"ping"`). */
    type: ActivationAnimationType;
}
/**
 * Render state provider - called each frame to get current state
 */
interface RenderStateProvider {
    /** Get shapes to render */
    getShapes: () => DrawShape[];
    /** Get selected shape IDs */
    getSelectedIds: () => Set<string>;
    /** Get preview shape (during drawing) */
    getPreviewShape: () => DrawShape | null;
    /** Get edit state (generic, shape-agnostic) */
    getEditState?: () => ShapeEditState | null;
    /** Get active ping effects */
    getPingEffects?: () => PingEffect[];
    /** When true, skip resize-handle chrome (selection-only / readOnly) */
    isReadOnly?: () => boolean;
}
/**
 * Render driver options
 */
interface RenderDriverOptions {
    /** Background color (default: "transparent") */
    backgroundColor?: string;
    /** Scale factor (default: 1) */
    scale?: number;
    /** Enable dirty rectangle optimization (default: true) */
    useDirtyRects?: boolean;
    /** Rendering quality configuration */
    rendering?: RenderingQualityConfig;
}
/**
 * RenderDriver - Manages canvas rendering
 */
declare class RenderDriver {
    private _canvas;
    private _ctx;
    private _stateProvider;
    private _backgroundColor;
    private _scale;
    private _useDirtyRects;
    private _enableHighDPI;
    private _imageSmoothingMode;
    private _enablePixelSnapping;
    private _dpr;
    private _logicalWidth;
    private _logicalHeight;
    private _rafId;
    private _needsRender;
    private _dirtyRectManager;
    constructor(canvas: HTMLCanvasElement, stateProvider: RenderStateProvider, options?: RenderDriverOptions);
    /**
     * Configure canvas for high-DPI rendering
     */
    private _configureHighDPI;
    /**
     * Destroy and cleanup
     */
    destroy(): void;
    private _startLoop;
    private _stopLoop;
    /**
     * Request a render on next frame
     */
    requestRender(): void;
    /**
     * Force immediate render
     */
    renderNow(): void;
    /**
     * Set scale factor
     */
    setScale(scale: number): void;
    /**
     * Get current scale
     */
    getScale(): number;
    /**
     * Set background color
     */
    setBackgroundColor(color: string): void;
    /**
     * Set canvas dimensions (logical CSS pixels)
     *
     * The canvas buffer will be sized at physical pixel resolution
     * when high-DPI mode is enabled.
     */
    setDimensions(width: number, height: number): void;
    /**
     * Get logical dimensions (CSS pixels)
     */
    getDimensions(): {
        width: number;
        height: number;
    };
    /**
     * Get current device pixel ratio
     */
    getDevicePixelRatio(): number;
    /**
     * Check if high-DPI mode is enabled
     */
    isHighDPIEnabled(): boolean;
    /**
     * Check if pixel snapping is enabled
     */
    isPixelSnappingEnabled(): boolean;
    /**
     * Mark a shape's bounds as dirty for partial re-rendering
     */
    markShapeDirty(shape: DrawShape): void;
    /**
     * Mark bounds as dirty for partial re-rendering
     */
    markBoundsDirty(bounds: Bounds, padding?: number): void;
    /**
     * Force a full canvas redraw on next frame
     * Use this when scale/tool changes or major state changes occur
     */
    forceFullRedraw(): void;
    /**
     * Enable or disable dirty rectangle optimization
     */
    setUseDirtyRects(enabled: boolean): void;
    /**
     * Check if dirty rectangles are enabled
     */
    isUsingDirtyRects(): boolean;
    /**
     * Get background color
     */
    getBackgroundColor(): string;
    /**
     * Get canvas element
     */
    getCanvas(): HTMLCanvasElement;
    /**
     * Get 2D context
     */
    getContext(): CanvasRenderingContext2D;
    private _render;
    /**
     * Render active activation-frame effects (`ping` / `locateFlash` / …).
     * Returns true if any effects are still animating.
     */
    private _renderPingEffects;
    /**
     * Draw a single border-trace comet for one shape.
     * 1.5 laps, gradient comet trail, bright head dot, smooth collapse to vanishing point.
     */
    private _renderBorderTrace;
    /**
     * Filter shapes to only those intersecting dirty regions
     */
    private _filterShapesToDirtyRegions;
    /**
     * Check if a shape intersects any dirty region
     */
    private _shapeIntersectsDirty;
}
/**
 * Create a new RenderDriver instance
 */
declare function createRenderDriver(canvas: HTMLCanvasElement, stateProvider: RenderStateProvider, options?: RenderDriverOptions): RenderDriver;

/**
 * SelectionDriver - Handles DOM text selection for text highlight tool
 *
 * Captures text selection from underlying DOM content and converts
 * selection rectangles to canvas coordinates for highlight rendering.
 *
 * Features:
 * - Tracks DOM text selection events
 * - Converts DOMRect to canvas-relative Bounds
 * - Handles multi-line selections (multiple rects)
 * - PDF.js text layers: validates rects against the positioned text spans
 *   (filters phantom rects)
 * - Plain HTML text: takes the selected text nodes' line rects, clipped to
 *   the container
 * - Clears native selection after capture
 */

interface SelectionDriverCallbacks {
    /** Called when selection starts */
    onSelectionStart?: (point: Point) => void;
    /** Called as selection changes (for preview) */
    onSelectionChange?: (rects: Bounds[], text: string) => void;
    /** Called when selection is finalized */
    onSelectionEnd: (rects: Bounds[], text: string) => void;
    /** Called if selection cancelled */
    onSelectionCancel?: () => void;
}
interface SelectionDriverOptions {
    /** Scale factor for coordinate conversion */
    scale?: number;
    /** Minimum selection length to register (chars) */
    minSelectionLength?: number;
    /** Clear native selection after capture */
    clearNativeSelection?: boolean;
    /** Merge overlapping/adjacent highlight rects (default: true) */
    mergeHighlights?: boolean;
    /**
     * Validate selection rects against the container's text spans to drop
     * phantom rects (default: "auto").
     *
     * - "auto": validate only when the container is a PDF.js text layer
     *   (`.textLayer` / `.react-pdf__Page__textContent`, or absolutely
     *   positioned text spans)
     * - true: always validate (previous behaviour for every container)
     * - false: never validate; use the selected text nodes' rects, as for
     *   ordinary HTML text
     */
    validateAgainstSpans?: boolean | "auto";
}
declare class SelectionDriver {
    private _canvas;
    private _textContainer;
    private _callbacks;
    private _scale;
    private _minSelectionLength;
    private _clearNativeSelection;
    private _mergeHighlights;
    private _validateAgainstSpans;
    private _isEnabled;
    private _isSelecting;
    private _hasPendingFinalization;
    private _useSpanValidation;
    private _modifiers;
    private _dragTracker;
    private _spanRectsCache;
    private _boundHandleMouseDown;
    private _boundHandleMouseUp;
    private _boundHandleMouseMove;
    private _boundHandleSelectionChange;
    constructor(canvas: HTMLCanvasElement, textContainer: HTMLElement, callbacks: SelectionDriverCallbacks, options?: SelectionDriverOptions);
    /** Enable selection tracking */
    enable(): void;
    /** Disable selection tracking */
    disable(): void;
    /** Cleanup resources */
    destroy(): void;
    private _handleMouseDown;
    private _handleMouseMove;
    private _handleMouseUp;
    /**
     * Finalize the current selection (called after RAF to allow dblclick selection)
     */
    private _finalizeSelection;
    private _handleSelectionChange;
    /**
     * End the current selection gesture
     */
    private _endSelection;
    /**
     * Get filtered selection rectangles in logical (unscaled) container
     * coordinates
     */
    private _getSelectionRects;
    /**
     * Plain HTML text: line rects of the selected text nodes, clipped to the
     * container. Element border boxes (which range.getClientRects() adds for
     * fully selected elements) are never included.
     */
    private _getTextRects;
    /**
     * PDF.js text layers: range client rects filtered by drag bounds and
     * validated against the positioned text spans (drops phantom rects)
     */
    private _getSpanValidatedRects;
    private _updateModifiers;
    private _getPoint;
    /** Check if selection mode is enabled */
    isEnabled(): boolean;
    /** Check if currently selecting */
    isSelecting(): boolean;
    /** Set scale factor */
    setScale(scale: number): void;
    /** Get current modifiers */
    getModifiers(): DrawModifiers;
}
/**
 * Create a new SelectionDriver instance
 */
declare function createSelectionDriver(canvas: HTMLCanvasElement, textContainer: HTMLElement, callbacks: SelectionDriverCallbacks, options?: SelectionDriverOptions): SelectionDriver;

/**
 * StateDriver - Drawing state management
 *
 * Logical container for all DrawingState operations:
 * - Validation (isValid, isValidMetadata)
 * - Serialization (serialize, deserialize)
 * - Utilities (clone, merge, extract, repair, create)
 *
 * Similar to React hooks - bundles related functionality into a cohesive unit.
 */

/**
 * State operation error
 */
declare class StateError extends Error {
    details?: unknown | undefined;
    constructor(message: string, details?: unknown | undefined);
}
/**
 * Validate drawing metadata
 */
declare function isValidMetadata(obj: unknown): obj is DrawingMetadata;
/**
 * Validate drawing state structure
 */
declare function isValidState(obj: unknown): obj is DrawingState;
/**
 * Serialize drawing state to JSON string
 */
declare function serializeState(state: DrawingState): string;
/**
 * Serialize drawing state to plain object (for embedding)
 */
declare function serializeToObject(state: DrawingState): DrawingState;
/**
 * Deserialize drawing state from JSON string
 */
declare function deserializeState(json: string): DrawingState;
/**
 * Deserialize drawing state from plain object
 */
declare function deserializeFromObject(obj: unknown): DrawingState;
/**
 * Create a deep clone of drawing state
 */
declare function cloneState(state: DrawingState): DrawingState;
/**
 * Merge two drawing states (overlay shapes take precedence)
 */
declare function mergeStates(base: DrawingState, overlay: DrawingState): DrawingState;
/**
 * Extract shapes from state (shallow copy)
 */
declare function extractShapes(state: DrawingState): DrawShape[];
/**
 * Create state from shapes array
 */
declare function createFromShapes(shapes: DrawShape[], source?: string): DrawingState;
/**
 * Repair malformed state (returns valid state, filtering invalid shapes)
 */
declare function repairState(state: unknown): DrawingState;

interface DoodlOptions {
    /** Initial drawing state */
    initialState?: DrawingState;
    /** Initial tool */
    initialTool?: DrawTool;
    /** Initial style */
    initialStyle?: ShapeStyle;
    /** Background color */
    backgroundColor?: string;
    /** Scale factor for rendering */
    scale?: number;
    /**
     * Selection-only mode (default: false).
     * Disables drawing, drag, resize, delete, and history mutations.
     * Pointer selection and programmatic `select()` still work.
     */
    readOnly?: boolean;
    /**
     * Allow activation-frame `ping()` animation (default: true).
     * When false, `ping()` is a no-op (locate/select still work).
     */
    enablePing?: boolean;
    /**
     * Default activation animation when `ping()` omits `type` (default: `"ping"`).
     * Built-ins: `"ping"` | `"locateFlash"` | `"pulse"`. Custom names via
     * `registerActivationAnimation()`.
     */
    defaultActivationAnimation?: ActivationAnimationType;
    /** Text layer element for text-highlight tool (optional) */
    textLayer?: HTMLElement;
    /** Selection driver options */
    selectionOptions?: Omit<SelectionDriverOptions, "scale">;
    /** Merge overlapping text highlight rects (default: true) */
    mergeHighlights?: boolean;
    /** Clamp mouse input to canvas bounds during drawing (default: true) */
    clampInput?: boolean;
    /**
     * Policy for shapes that exceed canvas bounds (default: "constrain")
     * - "constrain": Translate shape to fit within bounds
     * - "reject": Don't add shape, log warning
     * - "allow": Allow shape outside bounds
     */
    boundsPolicy?: BoundsPolicy;
    /**
     * Performance configuration including rendering quality options
     * Controls DPR handling, image smoothing, pixel snapping, and GPU optimization
     */
    performanceConfig?: DoodlPerformanceConfig;
}
interface DoodlEvents {
    /** Fired when shapes change */
    shapesChange: (shapes: DrawShape[]) => void;
    /** Fired when selection changes */
    selectionChange: (selectedIds: string[]) => void;
    /** Fired when tool changes */
    toolChange: (tool: DrawTool) => void;
    /** Fired when style changes */
    styleChange: (style: ShapeStyle) => void;
    /** Fired on any state change */
    stateChange: (state: DrawingState) => void;
    /** Fired when history changes (undo/redo availability) */
    historyChange: (state: {
        canUndo: boolean;
        canRedo: boolean;
    }) => void;
}
interface PingOptions {
    /**
     * Animation preset (default: doodl `defaultActivationAnimation`, else `"ping"`).
     * - `"ping"`: border-trace comet (historical default)
     * - `"locateFlash"`: expanding box-shadow flash (console pre-doodl locate)
     * - `"pulse"`: soft expanding outline
     * Custom ids work after `registerActivationAnimation(name, renderer)`.
     */
    type?: ActivationAnimationType;
    /** Duration in milliseconds (default depends on `type`) */
    duration?: number;
    /** RGB color tuple (default depends on `type`) */
    color?: [number, number, number];
}
type EventName = keyof DoodlEvents;
declare class Doodl {
    private _canvas;
    private _shapes;
    private _selectedIds;
    private _previewShape;
    private _hoveredShapeId;
    private _tool;
    private _style;
    private _controllers;
    private _mouseDriver;
    private _keyboardDriver;
    private _renderDriver;
    private _historyDriver;
    private _selectionDriver;
    private _modifiers;
    private _spatialIndex;
    private _useSpatialIndex;
    private _textLayer;
    private _readOnly;
    private _enablePing;
    private _defaultActivationAnimation;
    private _scale;
    private _selectionOptions;
    private _mergeHighlights;
    private _boundsPolicy;
    private _pingEffects;
    private _listeners;
    constructor(canvas: HTMLCanvasElement, options?: DoodlOptions);
    private _createSelectionDriver;
    /**
     * Apply text unhighlight (eraser) operation
     */
    private _applyTextUnhighlight;
    /**
     * Destroy and cleanup resources
     */
    destroy(): void;
    private _requestRender;
    /**
     * Mark a shape as dirty for partial re-rendering
     */
    private _markShapeDirty;
    /**
     * Mark multiple shapes as dirty for partial re-rendering
     */
    private _markShapesDirty;
    /**
     * Force full canvas redraw
     */
    private _forceFullRedraw;
    private _getControllerContext;
    /**
     * Find shape at point using spatial index for O(log n) performance
     */
    private _findShapeAtPointOptimized;
    /**
     * Get edit state from select controller (if in edit mode)
     * Converts controller-specific state to generic ShapeEditState
     */
    private _getEditState;
    private _applyAction;
    private _updateShapes;
    private _handleMouseStart;
    private _handleMouseMove;
    private _handleMouseEnd;
    private _handleDblClick;
    /**
     * Handle mouse hover (movement when not dragging)
     * Used for multi-click tools like polygon that need cursor tracking between clicks
     */
    private _handleMouseHover;
    private _handleKeyboardCommand;
    /**
     * Delegate key press to current controller
     * Returns true if controller handled the key
     */
    private _delegateKeyToController;
    private _cancelCurrentOperation;
    private _pushUndo;
    private _createSnapshot;
    private _addShape;
    /**
     * Check if shape wants text captured on creation/transform
     *
     * Delegates to shape module's capturesTextOnTransform flag.
     * This is shape-centric - each module declares its own capability.
     */
    private _shouldExtractText;
    /**
     * Extract text from shape bounds and store in shape.text property
     *
     * Always updates text when DOM extraction is attempted, even if result is empty.
     * Empty text is a valid signal (shape is over a blank zone).
     */
    private _extractAndStoreText;
    private _setSelection;
    /**
     * Get persisted shapes (default behavior for save/export)
     *
     * Returns only shapes with persisted: true behavior.
     * Use getAllShapes() to get all shapes including ephemeral ones.
     */
    getShapes(): DrawShape[];
    /**
     * Get all shapes including ephemeral (backdrop, transient, etc.)
     *
     * Use this for full state access. For save/export, use getShapes().
     */
    getAllShapes(): DrawShape[];
    /** Set all shapes */
    setShapes(shapes: DrawShape[]): void;
    /**
     * Set shapes with a specific behavior preset, replacing existing shapes of that behavior
     *
     * Useful for setting ephemeral shapes like search highlights without affecting user shapes.
     *
     * @param behaviorPreset - The behavior preset to match (e.g., "backdrop")
     * @param shapes - Shapes to set (will have behavior applied if not already set)
     */
    setShapesByBehavior(behaviorPreset: ShapeBehaviorPreset, shapes: DrawShape[]): void;
    /**
     * Clear all shapes with a specific behavior preset
     *
     * @param behaviorPreset - The behavior preset to clear (e.g., "backdrop")
     */
    clearShapesByBehavior(behaviorPreset: ShapeBehaviorPreset): void;
    /** Add a shape */
    addShape(shape: DrawShape): void;
    /** Update a shape */
    updateShape(id: string, updates: Partial<DrawShape>): void;
    /** Remove a shape */
    removeShape(id: string): void;
    /** Clear all shapes */
    clearAll(): void;
    /** Delete selected shapes */
    deleteSelected(): void;
    /** Check if undo is available */
    canUndo(): boolean;
    /** Check if redo is available */
    canRedo(): boolean;
    /** Undo last action */
    undo(): boolean;
    /** Redo last undone action */
    redo(): boolean;
    /** Clear history */
    clearHistory(): void;
    /** Get selected shape IDs */
    getSelectedIds(): string[];
    /** Select shapes by ID */
    select(ids: string[]): void;
    /** Select all shapes */
    selectAll(): void;
    /** Deselect all shapes */
    deselectAll(): void;
    /**
     * Show a brief activation-frame animation over a shape.
     * Default type is border-trace `"ping"`; pass `type: "locateFlash"` (etc.)
     * or set `defaultActivationAnimation` for other presets.
     * Multiple effects on different shapes can coexist.
     * Re-pinging the same shape restarts its animation.
     * No-op when `enablePing` is false.
     */
    ping(shapeId: string, options?: PingOptions): void;
    /** Whether activation-frame `ping()` animation is enabled */
    isPingEnabled(): boolean;
    /** Enable/disable activation-frame `ping()` animation */
    setEnablePing(enablePing: boolean): void;
    /** Default animation type used when `ping()` omits `type` */
    getDefaultActivationAnimation(): ActivationAnimationType;
    setDefaultActivationAnimation(type: ActivationAnimationType): void;
    /**
     * Return active (non-expired) effects and prune expired ones.
     */
    private _getActivePingEffects;
    /** Get current tool */
    getTool(): DrawTool;
    /** Set current tool */
    setTool(tool: DrawTool): void;
    private _updateSelectionDriver;
    /** Get current style */
    getStyle(): ShapeStyle;
    /** Set current style */
    setStyle(style: Partial<ShapeStyle>): void;
    private _updateCursor;
    /** Get full drawing state */
    getState(): DrawingState;
    /** Set full drawing state */
    setState(state: DrawingState): void;
    /** Export state as JSON string */
    exportJSON(): string;
    /** Import state from JSON string */
    importJSON(json: string): void;
    /** Set scale factor */
    setScale(scale: number): void;
    /**
     * Set canvas dimensions (logical CSS pixels)
     *
     * This properly handles DPR for crisp Retina rendering.
     * The canvas buffer will be sized at physical pixel resolution
     * when high-DPI mode is enabled.
     *
     * @param width - Logical width in CSS pixels
     * @param height - Logical height in CSS pixels
     */
    setDimensions(width: number, height: number): void;
    /**
     * Get canvas dimensions (logical CSS pixels)
     */
    getDimensions(): {
        width: number;
        height: number;
    };
    /** Set background color */
    setBackgroundColor(color: string): void;
    /**
     * Selection-only mode: keep pointer selection, block draw/edit/drag/resize.
     */
    setReadOnly(readOnly: boolean): void;
    /** Whether selection-only (readOnly) mode is active */
    isReadOnly(): boolean;
    /** Force re-render */
    render(): void;
    /** Enable/disable mouse input clamping to canvas bounds */
    setClampInput(clamp: boolean): void;
    /** Set bounds policy for shapes */
    setBoundsPolicy(policy: BoundsPolicy): void;
    /** Get current bounds policy */
    getBoundsPolicy(): BoundsPolicy;
    /** Set text layer element for text-highlight tool and text extraction */
    setTextLayer(textLayer: HTMLElement): void;
    /** Clear text layer (disables text-highlight functionality and text extraction) */
    clearTextLayer(): void;
    /** Check if text layer is set */
    hasTextLayer(): boolean;
    /** Get current text layer element */
    getTextLayer(): HTMLElement | null;
    /** Subscribe to an event */
    on<T extends EventName>(event: T, callback: DoodlEvents[T]): void;
    /** Unsubscribe from an event */
    off<T extends EventName>(event: T, callback: DoodlEvents[T]): void;
    private _emit;
    private _emitStateChange;
}
/**
 * Create a new Doodl instance
 */
declare function createDoodl(canvas: HTMLCanvasElement, options?: DoodlOptions): Doodl;

export { ANNOTATION_STYLE, type ActivationAnimationFrame, type ActivationAnimationRenderer, type ActivationAnimationType, type ActiveDrawingState, BaseController, type BatchShapeUpdate, type BlendMode, type Bounds, type BoundsEnforcementResult, type BoundsOverflow, type BoundsPolicy, type BuiltinActivationAnimation, type CanvasBounds, type ControllerAction, type ControllerContext, type CreateInkBracketShapesOptions, DEFAULT_BEHAVIOR, DEFAULT_BEHAVIOR_PRESET, DEFAULT_CREATION_BEHAVIOR, DEFAULT_EPSILON, DEFAULT_FONT_FAMILY, DEFAULT_FONT_SIZE, DEFAULT_HISTORY_SIZE, DEFAULT_HIT_TOLERANCE, DEFAULT_MARKER_SETTINGS, DEFAULT_MODIFIERS, DEFAULT_SHAPE_STYLE, DEFAULT_SIMPLIFICATION_EPSILON, DEFAULT_STROKE_TOLERANCE, DEFAULT_TEXT_HIGHLIGHT_STYLE, DEFAULT_TEXT_STYLE, DRAWING_STATE_VERSION, Doodl, type DoodlEvents, type DoodlOptions, type DoodlRuntimeState, type DrawModifiers, type DrawShape, type DrawTool, type ToolConfig as DrawToolConfig, type DrawingController, type DrawingMetadata, type DrawingState, EllipseController, type EllipseShape, type ExtractedText, type FindTextOptions, type FindTextResult, FreehandController, type FreehandPathMode, type FreehandShape, HANDLE_BORDER_COLOR, HANDLE_BORDER_WIDTH, HANDLE_FILL_COLOR, HANDLE_HIT_TOLERANCE, HANDLE_SIZE, HIGHLIGHT_STYLE, type HandlePosition, type HighlightMergeOptions, type HistoryChangeCallback, HistoryDriver, type HistoryDriverOptions, type HistoryState, type HitTestResult, type InkBracketBounds, type KeyboardCommand, KeyboardDriver, type KeyboardDriverCallbacks, type KeyboardDriverOptions, MIN_POLYGON_VERTICES, MIN_SHAPE_SIZE, MIN_SIMPLIFIED_POINTS, type MarkerSettings, MouseDriver, type MouseDriverCallbacks, type MouseDriverOptions, type MultiClickController, NO_ACTION, POLYGON_CLOSE_THRESHOLD, type PingOptions, type Point, PointerDriver, type PointerDriverCallbacks, type PointerDriverOptions, type PointerPoint, PolygonController, type PolygonShape, REDACT_HIGHLIGHT_STYLE, REDACT_ZONE_STYLE, RectController, type RectShape, RenderDriver, type RenderDriverOptions, type RenderStateProvider, SELECTION_OUTLINE_COLOR, SELECTION_OUTLINE_DASH, SELECTION_OUTLINE_WIDTH, SHAPE_BEHAVIORS, SelectController, SelectionDriver, type SelectionDriverCallbacks, type SelectionDriverOptions, type SelectionState, type ShapeBehavior, type ShapeBehaviorPreset, type ShapeBehaviorValue, type ShapeCreationBehavior, type ShapeCreationMode, type ShapeModule, type ShapeOutline, type ShapeOutlineGlow, type ShapeOutlineStyle, type ShapeShadow, type ShapeStyle, type ShapeStyleMode, type ShapeUpdate, type Size, StateError, type StrokeAlign, TOOL_CONFIGS, TOOL_TARGET_SHAPE, type TextAlign, type TextBaseline, type TextExtractionContext, type TextHighlightAnchor, type TextHighlightShape, type TextMatch, type TextShape, type Transform, type TransformOrigin, type TransformState, type TransformType, type UnderlineAlign, type UnderlineBelowRectOptions, type UnderlineRect, applyScale, applyStyle, applyTransform, applyTransformToShapes, applyTranslate, boundsToEllipse, buildFontString, calculateConstrainDelta, calculateDrawingBounds, calculateOverflow, calculateScale, calculateTranslate, clearCanvas, cloneState, createDoodl, createEllipseController, createEllipseShape, createEmptySelection, createEmptyState, createFreehandController, createFreehandShape, createFromShapes, createHighlightController, createHistoryDriver, createIdleDrawingState, createInkBracketShapes, createKeyboardDriver, createMouseDriver, createPointerDriver, createPolygonController, createPolygonShape, createPolylineShape, createRectController, createRectShape, createRenderDriver, createSelectController, createSelectionDriver, createTextHighlightShape, createTextShape, defaultColorForAnimation, defaultDurationForAnimation, deserializeFromObject, deserializeState, distanceBetweenPoints, distanceToLineSegment, enforceShapeBounds, extendBehavior, extractShapeText, extractShapes, fillBackground, filterDeletableShapes, filterEditableShapes, filterPersistedShapes, filterSelectableShapes, filterTrackedShapes, findShapesAtPoint, findTextInTextLayer, findTextInTextLayerDetailed, findTopmostShapeAtPoint, generateShapeId, getActivationAnimationRenderer, getCombinedBounds, getEllipseBounds, getEllipsePosition, getFreehandBounds, getFreehandPosition, getHandleCursor, getHandlePositions, getPathLength, getPolygonBounds, getPolygonPosition, getRectBounds, getRectPosition, getShapeBounds, getShapeCreationBehavior, getShapeModule, getShapeModuleByType, getShapePosition, getShapeTypes, getStyleMode, getTextBounds, getTextHighlightBounds, getToolConfig, getToolTargetShape, getZOrder, hasTextInTextLayer, hasValidDrawShape, hitTestEllipse, hitTestEllipseStroke, hitTestFreehandFill, hitTestFreehandStroke, hitTestHandle, hitTestPolygon, hitTestPolygonStroke, hitTestRect, hitTestRectStroke, hitTestShape, isDeletable, isEditable, isEditableKeyboardTarget, isMultiClickController, isPersisted, isPointInBounds, isPointInShape, isRectShape, isSelectable, isShapeDeletable, isShapeEditable, isShapeSelectable, isShapeType, isTracked, isValidEllipse, isValidFreehand, isValidMetadata, isValidPoint, isValidPolygon, isValidRect, isValidShape, isValidState, isValidStyle, isValidText, mapBlendMode, markerSettings, measureTextWidth, mergeBounds, mergeHighlightRects, mergeStates, registerActivationAnimation, registerBuiltinShapes, registerShape, renderEllipse, renderFreehand, renderHandlesForBounds, renderMultiSelection, renderPolygon, renderRect, renderSelection, renderSelectionBounds, renderSelectionHandles, renderSelectionOutline, renderShape, renderShapeWithBehavior, renderShapes, renderShapesWithBehavior, repairState, resamplePath, resetMarkerSettings, resetStyle, resolveBehavior, serializeState, serializeToObject, setMarkerSettings, simplifyPath, simplifyPathWithMinPoints, smoothPath, sortShapesByBehavior, transformEllipse, transformFreehand, transformPolygon, transformRect, transformShape, underlineBelowRect };
