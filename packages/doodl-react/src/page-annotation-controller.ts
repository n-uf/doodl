/**
 * PageAnnotationController - Vanilla multi-page document annotation controller
 *
 * Wraps Doodl with page-specific coordinate transformation.
 * Stores shapes in page coordinates (native units) for portability.
 * Transforms to/from canvas coordinates based on scale.
 */

import {
  createDoodl,
  DEFAULT_SHAPE_STYLE,
  type ActivationAnimationType,
  type CanvasDrawTool,
  type Doodl,
  type DrawShape,
  type DrawTool,
  type PingOptions,
  type ShapeStyle,
  type ShapeUpdate,
  type TextStyle,
} from "@n-uf/doodl";
import {
  hideShape,
  placeHiddenShape,
  showShape,
  type HiddenShape,
} from "./shape-hiding";
import { initialTextStyle, mergeTextStyleOver } from "./text-style";
import type {
  PageAnnotationControllerOptions,
  PageAnnotationEventName,
  PageAnnotationEvents,
} from "./types";

type EventCallback<T extends PageAnnotationEventName> = PageAnnotationEvents[T];

export class PageAnnotationController {
  // Doodl instance
  private _doodl: Doodl | null = null;
  private _canvas: HTMLCanvasElement | null = null;
  private _textLayer: HTMLElement | null = null;

  // Page dimensions (constant, in native units)
  private _pageWidth: number;
  private _pageHeight: number;

  // Current scale
  private _scale: number;

  // Source of truth: shapes in page coordinates
  private _pageShapes: DrawShape[] = [];

  // Tool and style
  private _tool: DrawTool;
  private _style: ShapeStyle;

  // Text style for new text, kept across attach/detach (a re-attach)
  private _textStyle: TextStyle;

  // Options
  private _mergeHighlights: boolean;
  private _readOnly: boolean;
  private _enablePing: boolean;
  private _defaultActivationAnimation: ActivationAnimationType;
  // Canvas buffer pixel ratio cap and stroke floor; both read at attach
  private _maxDevicePixelRatio: number | undefined;
  private _minStrokePx: number | undefined;
  // The tools that adjust the selection; undefined: the core's default list
  private _selectionAdjustingTools: readonly CanvasDrawTool[] | undefined;
  private _cursors: PageAnnotationControllerOptions["cursors"];

  // Flag to prevent feedback loops during transform
  private _isTransforming = false;

  // Event listeners
  private _listeners = new Map<
    PageAnnotationEventName,
    Set<EventCallback<PageAnnotationEventName>>
  >();

  constructor(options: PageAnnotationControllerOptions) {
    this._pageWidth = options.pageWidth;
    this._pageHeight = options.pageHeight;
    this._scale = options.scale ?? 1;
    this._pageShapes = options.initialShapes ?? [];
    this._tool = options.initialTool ?? "select";
    this._style = options.initialStyle ?? { ...DEFAULT_SHAPE_STYLE };
    this._textStyle = initialTextStyle(options.initialTextStyle);
    this._mergeHighlights = options.mergeHighlights ?? true;
    this._readOnly = options.readOnly ?? false;
    this._enablePing = options.enablePing ?? true;
    this._defaultActivationAnimation =
      options.defaultActivationAnimation ?? "ping";
    this._maxDevicePixelRatio = options.maxDevicePixelRatio;
    this._minStrokePx = options.minStrokePx;
    this._selectionAdjustingTools = options.selectionAdjustingTools;
    this._cursors = options.cursors;
  }

  /**
   * Which drawing tools adjust the selection (the core's
   * `selectionAdjustingTools`): with one of them active a press on the
   * selection's handles or on a selected mark resizes or moves it instead of
   * drawing. An attached canvas takes it from the next press on, with the
   * selection and the undo history kept; without one it is read at the next
   * `attach`.
   */
  setSelectionAdjustingTools(tools: readonly CanvasDrawTool[]): void {
    this._selectionAdjustingTools = [...tools];
    this._doodl?.setSelectionAdjustingTools(tools);
  }

  /**
   * Cap on the device pixel ratio the canvas buffer is sized by (`undefined`:
   * no cap). An attached canvas is resized to the new ratio at once, with the
   * selection and the undo history kept; without one it is read at the next
   * `attach`.
   */
  setMaxDevicePixelRatio(ratio: number | undefined): void {
    this._maxDevicePixelRatio = ratio;
    this._doodl?.setMaxDevicePixelRatio(ratio);
  }

  /**
   * Smallest stroke width in CSS pixels a stroke is drawn with (`undefined` or
   * 0: no floor). An attached canvas is redrawn at once, with the selection
   * and the undo history kept; without one it is read at the next `attach`.
   */
  setMinStrokePx(px: number | undefined): void {
    this._minStrokePx = px;
    this._doodl?.setMinStrokePx(px);
  }

  // ═══════════════════════════════════════════════════════════════
  // LIFECYCLE
  // ═══════════════════════════════════════════════════════════════

  /**
   * Attach to a canvas element
   */
  attach(canvas: HTMLCanvasElement, textLayer?: HTMLElement): void {
    if (this._doodl) {
      this.detach();
    }

    this._canvas = canvas;
    this._textLayer = textLayer ?? null;

    // Set initial canvas dimensions (logical pixels)
    // RenderDriver will handle DPR scaling in its constructor
    const logicalWidth = Math.round(this._pageWidth * this._scale);
    const logicalHeight = Math.round(this._pageHeight * this._scale);
    canvas.width = logicalWidth;
    canvas.height = logicalHeight;

    // Create Doodl instance with current scale
    // RenderDriver will configure canvas for DPR-aware rendering
    this._doodl = createDoodl(canvas, {
      backgroundColor: "transparent",
      textLayer: textLayer,
      initialTool: this._tool,
      initialStyle: this._style,
      initialTextStyle: this._textStyle,
      scale: this._scale, // CRITICAL: Pass scale for correct coordinate handling
      mergeHighlights: this._mergeHighlights,
      readOnly: this._readOnly,
      enablePing: this._enablePing,
      defaultActivationAnimation: this._defaultActivationAnimation,
      // Only when set: the default config is the core's own
      performanceConfig:
        this._maxDevicePixelRatio !== undefined
          ? { rendering: { maxDevicePixelRatio: this._maxDevicePixelRatio } }
          : undefined,
      minStrokePx: this._minStrokePx,
      selectionAdjustingTools: this._selectionAdjustingTools,
      cursors: this._cursors,
    });

    // Load existing shapes (page → canvas coords)
    this._syncShapesToCanvas();

    // Forward events
    this._doodl.on("shapesChange", this._handleShapesChange.bind(this));
    this._doodl.on("toolChange", (tool) => this._emit("toolChange", tool));
    this._doodl.on("styleChange", (style) => this._emit("styleChange", style));
    this._doodl.on("textStyleChange", (textStyle) => {
      this._textStyle = textStyle;
      this._emit("textStyleChange", textStyle);
    });
    this._doodl.on("historyChange", (state) =>
      this._emit("historyChange", state)
    );
    this._doodl.on("selectionChange", (ids) =>
      this._emit("selectionChange", ids)
    );
  }

  /**
   * Detach from canvas
   */
  detach(): void {
    this._doodl?.destroy();
    this._doodl = null;
    this._canvas = null;
    this._textLayer = null;
  }

  /**
   * Cleanup resources
   */
  destroy(): void {
    this.detach();
    this._listeners.clear();
  }

  // ═══════════════════════════════════════════════════════════════
  // SCALE
  // ═══════════════════════════════════════════════════════════════

  /**
   * Get current scale
   */
  getScale(): number {
    return this._scale;
  }

  /**
   * Get the canvas element this controller is attached to
   */
  getCanvas(): HTMLCanvasElement | null {
    return this._canvas;
  }

  /**
   * Set the scale factor: the attached canvas is resized and redrawn at the new
   * scale. The engine instance stays, so the selection and the undo history are
   * kept (shapes are in page units, which do not depend on the scale; only the
   * canvas size and the drawn size of the marks change). Without a canvas the
   * scale is stored for the next `attach`.
   */
  setScale(scale: number): void {
    if (scale === this._scale) return;
    this._scale = scale;

    const doodl = this._doodl;
    if (!doodl) return;

    // Resize canvas with DPR-aware dimensions
    // Use doodl.setDimensions() to properly handle Retina displays
    const logicalWidth = Math.round(this._pageWidth * scale);
    const logicalHeight = Math.round(this._pageHeight * scale);
    doodl.setDimensions(logicalWidth, logicalHeight);

    // Update the scale of the drawing, the hit tests and the text selection
    // (it also redraws and re-indexes the shapes)
    doodl.setScale(scale);
  }

  /**
   * Set the scale and the pixel ratio cap together, as a host does when a new
   * size comes with a new cap that fits it (a very large canvas). The buffer
   * never has a size that fits neither: it is written once for the new size,
   * with the lower of the two caps, and only then raised to the new cap. Done
   * in either order, a shrink would write the new (higher) ratio at the old
   * (larger) size, and a grow the old (higher) ratio at the new size, which can
   * pass what a browser allows for a canvas. The selection and the undo history
   * are kept.
   * @internal
   */
  setScaleAndMaxDevicePixelRatio(
    scale: number,
    ratio: number | undefined
  ): void {
    const open = (r: number | undefined): number =>
      r !== undefined && Number.isFinite(r) && r > 0
        ? r
        : Number.POSITIVE_INFINITY;
    const low = Math.min(open(this._maxDevicePixelRatio), open(ratio));
    // The engine is lowered first when the new cap is the lower one; when the
    // old one is, it already has it
    this._doodl?.setMaxDevicePixelRatio(
      Number.isFinite(low) ? low : undefined
    );
    this.setScale(scale);
    this.setMaxDevicePixelRatio(ratio);
  }

  // ═══════════════════════════════════════════════════════════════
  // SHAPES (always page coordinates externally)
  // ═══════════════════════════════════════════════════════════════

  /**
   * Get all shapes in page coordinates
   */
  getShapes(): DrawShape[] {
    return [...this._pageShapes];
  }

  /**
   * Set shapes (expects page coordinates)
   */
  setShapes(shapes: DrawShape[]): void {
    this._pageShapes = [...shapes];
    this._syncShapesToCanvas();
    this._emit("shapesChange", this._pageShapes);
  }

  /**
   * Add a shape (expects page coordinates).
   *
   * Plain, it loads the shape as it is: the bounds policy is off and it is no
   * undo step. With `asEdit: true` it is added the way drawing adds a shape:
   * the bounds policy applies (a shape past the page edge is moved onto it)
   * and it is one undo step. `asEdit` needs an attached canvas; without one the
   * shape is loaded as it is.
   */
  addShape(shape: DrawShape, options?: { asEdit?: boolean }): void {
    if (options?.asEdit && this._doodl) {
      // The engine adds it, and its `shapesChange` brings it to `_pageShapes`
      this._doodl.addShape(shape);
      return;
    }
    this._pageShapes = [...this._pageShapes, shape];
    this._syncShapesToCanvas();
    this._emit("shapesChange", this._pageShapes);
  }

  /**
   * Change a shape (page coordinates) as one undo step, with the selection
   * kept. The update is applied as an edit: one that changes the shape's
   * bounds is held to the page by the bounds policy, one that only restyles
   * leaves a shape past the edge where it is. `shapesChange` fires once.
   * Without an attached canvas the stored shape is updated (no policy, no undo
   * step), as `addShape` loads one. The id and the type cannot be changed.
   */
  updateShape(id: string, updates: ShapeUpdate["updates"]): void {
    this.updateShapes([{ id, updates }]);
  }

  /**
   * Change several shapes (page coordinates) as one undo step: `updateShape`
   * for a style bar's whole selection. An unknown id is skipped; a call that
   * changes nothing is no step and fires nothing.
   */
  updateShapes(updates: ShapeUpdate[]): void {
    if (this._doodl) {
      // The engine updates them, and its `shapesChange` brings them to `_pageShapes`
      this._doodl.updateShapes(updates);
      return;
    }
    let changed = false;
    this._pageShapes = this._pageShapes.map((shape) => {
      let next = shape;
      for (const u of updates) {
        if (u.id === shape.id) {
          next = { ...next, ...u.updates, id: shape.id, type: shape.type };
        }
      }
      if (JSON.stringify(next) === JSON.stringify(shape)) return shape;
      changed = true;
      return next;
    });
    if (changed) this._emit("shapesChange", this._pageShapes);
  }

  /**
   * Take a shape off the canvas while the text editor is open on it: no undo
   * step, and the selection is kept for `showShape`. Null without a canvas.
   * @internal
   */
  hideShape(id: string): HiddenShape | null {
    return this._doodl ? hideShape(this._doodl, id) : null;
  }

  /**
   * Put a shape hidden by `hideShape` back as it was (the editor's cancel, or
   * a commit that changed nothing): no undo step and no bounds policy, so a
   * shape past the page edge is not moved. Without a canvas (it was
   * detached meanwhile) it goes back into the stored shapes. False when the shapes
   * were replaced meanwhile: the shape is dropped.
   * @internal
   */
  showShape(hidden: HiddenShape): boolean {
    if (this._doodl) return showShape(this._doodl, hidden);
    const next = placeHiddenShape(this._pageShapes, hidden);
    if (!next) return false;
    if (next !== this._pageShapes) {
      this._pageShapes = next;
      this._emit("shapesChange", this._pageShapes);
    }
    return true;
  }

  /**
   * Clear all shapes
   */
  clearShapes(): void {
    this._pageShapes = [];
    this._syncShapesToCanvas();
    this._emit("shapesChange", this._pageShapes);
  }

  // ═══════════════════════════════════════════════════════════════
  // TOOL & STYLE
  // ═══════════════════════════════════════════════════════════════

  /**
   * Get current tool
   */
  getTool(): DrawTool {
    return this._doodl?.getTool() ?? this._tool;
  }

  /**
   * Set current tool
   */
  setTool(tool: DrawTool): void {
    this._tool = tool;
    this._doodl?.setTool(tool);
  }

  /**
   * Get current style
   */
  getStyle(): ShapeStyle {
    return this._doodl?.getStyle() ?? this._style;
  }

  /**
   * Set current style
   */
  setStyle(style: Partial<ShapeStyle>): void {
    this._style = { ...this._style, ...style };
    this._doodl?.setStyle(style);
  }

  /**
   * Get the text style for new text (the instance's while attached)
   */
  getTextStyle(): TextStyle {
    return this._doodl?.getTextStyle() ?? { ...this._textStyle };
  }

  /**
   * Change the text style for new text (font family, size, weight, style,
   * alignment, colour, opacity). Placed text keeps what it has. A field left
   * out keeps its value; `{ color: undefined }` makes new text follow the
   * drawing fill again. Fires `textStyleChange` when the style changed.
   */
  setTextStyle(style: Partial<TextStyle>): void {
    if (this._doodl) {
      // The instance merges (and validates) it and fires `textStyleChange`
      this._doodl.setTextStyle(style);
      return;
    }
    // No instance to merge it: the same rules, over what the controller holds
    const prev = this._textStyle;
    const next = mergeTextStyleOver(prev, style);
    this._textStyle = next;
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    if (
      [...keys].some(
        (k) => prev[k as keyof TextStyle] !== next[k as keyof TextStyle]
      )
    ) {
      this._emit("textStyleChange", { ...next });
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // TEXT LAYER
  // ═══════════════════════════════════════════════════════════════

  /**
   * Set text layer for text-highlight tool
   */
  setTextLayer(textLayer: HTMLElement): void {
    this._textLayer = textLayer;
    this._doodl?.setTextLayer(textLayer);
  }

  /**
   * Clear text layer
   */
  clearTextLayer(): void {
    this._textLayer = null;
    this._doodl?.clearTextLayer();
  }

  // ═══════════════════════════════════════════════════════════════
  // UNDO/REDO
  // ═══════════════════════════════════════════════════════════════

  /**
   * Undo last action
   */
  undo(): boolean {
    const result = this._doodl?.undo() ?? false;
    if (result) {
      // Sync back to page coords
      this._syncShapesFromCanvas();
    }
    return result;
  }

  /**
   * Redo last undone action
   */
  redo(): boolean {
    const result = this._doodl?.redo() ?? false;
    if (result) {
      // Sync back to page coords
      this._syncShapesFromCanvas();
    }
    return result;
  }

  /**
   * Check if undo is available
   */
  canUndo(): boolean {
    return this._doodl?.canUndo() ?? false;
  }

  /**
   * Check if redo is available
   */
  canRedo(): boolean {
    return this._doodl?.canRedo() ?? false;
  }

  // ═══════════════════════════════════════════════════════════════
  // SELECTION
  // ═══════════════════════════════════════════════════════════════

  /**
   * Get selected shape IDs
   */
  getSelectedIds(): string[] {
    return this._doodl?.getSelectedIds() ?? [];
  }

  /**
   * Select shapes by ID
   */
  select(ids: string[]): void {
    this._doodl?.select(ids);
  }

  /**
   * Delete selected shapes
   */
  deleteSelected(): void {
    this._doodl?.deleteSelected();
  }

  /**
   * Remove a shape by ID
   */
  removeShape(id: string): void {
    this._doodl?.removeShape(id);
    this._syncShapesFromCanvas();
  }

  // ═══════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════

  /**
   * Force re-render
   */
  render(): void {
    this._doodl?.render();
  }

  // ═══════════════════════════════════════════════════════════════
  // VISUAL EFFECTS
  // ═══════════════════════════════════════════════════════════════

  /**
   * Show a brief ping animation over a shape (expanding ring + glow).
   * Activation-frame animation for locate/select flash.
   * No-op when `enablePing` is false.
   */
  ping(shapeId: string, options?: PingOptions): void {
    this._doodl?.ping(shapeId, options);
  }

  /** Selection-only mode (draw/edit/drag/resize disabled; select still works) */
  setReadOnly(readOnly: boolean): void {
    this._readOnly = readOnly;
    this._doodl?.setReadOnly(readOnly);
  }

  isReadOnly(): boolean {
    return this._doodl?.isReadOnly() ?? this._readOnly;
  }

  /** Enable/disable activation-frame `ping()` animation */
  setEnablePing(enablePing: boolean): void {
    this._enablePing = enablePing;
    this._doodl?.setEnablePing(enablePing);
  }

  isPingEnabled(): boolean {
    return this._doodl?.isPingEnabled() ?? this._enablePing;
  }

  setDefaultActivationAnimation(type: ActivationAnimationType): void {
    this._defaultActivationAnimation = type;
    this._doodl?.setDefaultActivationAnimation(type);
  }

  getDefaultActivationAnimation(): ActivationAnimationType {
    return (
      this._doodl?.getDefaultActivationAnimation() ??
      this._defaultActivationAnimation
    );
  }

  // ═══════════════════════════════════════════════════════════════
  // INTERNAL
  // ═══════════════════════════════════════════════════════════════

  /**
   * Sync page shapes to canvas
   *
   * Note: Doodl internally handles scale via MouseDriver/SelectionDriver (divide by scale)
   * and RenderDriver (ctx.scale). So Doodl's "logical" coords are already scale-independent
   * and equivalent to page coordinates. No additional transformation needed.
   *
   * Loading never rewrites geometry: the engine's bounds policy is switched
   * off for this call. The canvas is `Math.round(page * scale)` CSS pixels, so
   * the engine's limit (`round(page * scale) / scale`) can lie up to
   * `0.5 / scale` units inside the page, and a stored shape whose edge sits on
   * the page edge (an A4 page is 595.276 wide) would be moved by the policy
   * and saved that way by the next write-back. The policy still applies to
   * drawing and editing, which is what keeps new marks on the page.
   */
  private _syncShapesToCanvas(): void {
    const doodl = this._doodl;
    if (!doodl) return;

    const policy = doodl.getBoundsPolicy();
    this._isTransforming = true;
    doodl.setBoundsPolicy("allow");
    try {
      // Doodl coords = page coords (no transformation needed)
      doodl.setShapes([...this._pageShapes]);
    } finally {
      doodl.setBoundsPolicy(policy);
      this._isTransforming = false;
    }
  }

  /**
   * Sync canvas shapes to page
   */
  private _syncShapesFromCanvas(): void {
    if (!this._doodl) return;

    // Doodl coords = page coords (no transformation needed)
    this._pageShapes = [...this._doodl.getShapes()];
  }

  /**
   * Handle shapes change from Doodl
   */
  private _handleShapesChange(canvasShapes: DrawShape[]): void {
    if (this._isTransforming) return;

    // Doodl coords = page coords (no transformation needed)
    this._pageShapes = [...canvasShapes];
    this._emit("shapesChange", this._pageShapes);
  }

  // ═══════════════════════════════════════════════════════════════
  // EVENTS
  // ═══════════════════════════════════════════════════════════════

  /**
   * Subscribe to an event
   */
  on<T extends PageAnnotationEventName>(
    event: T,
    callback: PageAnnotationEvents[T]
  ): void {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners
      .get(event)!
      .add(callback as EventCallback<PageAnnotationEventName>);
  }

  /**
   * Unsubscribe from an event
   */
  off<T extends PageAnnotationEventName>(
    event: T,
    callback: PageAnnotationEvents[T]
  ): void {
    this._listeners
      .get(event)
      ?.delete(callback as EventCallback<PageAnnotationEventName>);
  }

  private _emit<T extends PageAnnotationEventName>(
    event: T,
    data: Parameters<PageAnnotationEvents[T]>[0]
  ): void {
    const callbacks = this._listeners.get(event);
    if (callbacks) {
      for (const cb of callbacks) {
        (cb as (arg: Parameters<PageAnnotationEvents[T]>[0]) => void)(data);
      }
    }
  }
}

/**
 * Create a new PageAnnotationController
 */
export function createPageAnnotationController(
  options: PageAnnotationControllerOptions
): PageAnnotationController {
  return new PageAnnotationController(options);
}
