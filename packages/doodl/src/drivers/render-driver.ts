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

import type { ActivationAnimationType } from "../effects/activation-animation";
import { getActivationAnimationRenderer } from "../effects/activation-animation";
import {
  clearCanvas,
  configureSharpRendering,
  createTextMeasureContext,
  getOptimizedContext,
  getShapeBounds,
  GPU_OPTIMIZED_CONTEXT_OPTIONS,
  renderShapeEditMode,
  renderShapeSelection,
  renderShapesWithBehavior,
  shapeSupportsEditMode,
  type ShapeEditState,
  type TextMeasureContext,
} from "../shapes";
import { HANDLE_SIZE } from "../config";
import { createView, effectiveDpr, toMaxDpr, type View } from "../view";
import { runWithShapeRenderContext } from "../shapes/common/utils/render-context";
import { styleRenderPadding } from "../shapes/common/utils/stroke";
import { resolveMarkerSettings } from "../shapes/text-highlight/render";
import type { Bounds, DrawShape } from "../types";
import type {
  ImageSmoothingMode,
  RenderingQualityConfig,
} from "../types/performance";
import {
  boundsIntersectsRegions,
  DirtyRectManager,
} from "./utils";

// =============================================================================
// TYPES
// =============================================================================

/**
 * Ephemeral visual ping effect rendered over a shape.
 * Managed by Doodl, rendered by RenderDriver.
 */
export interface PingEffect {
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
export interface RenderStateProvider {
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
  /**
   * Paint over the selected shapes' own frames (the page view's frame around several).
   * @internal
   */
  paintSelection?: (ctx: CanvasRenderingContext2D) => void;
}

/**
 * Render driver options
 */
export interface RenderDriverOptions {
  /** Background color (default: "transparent") */
  backgroundColor?: string;
  /** Scale factor (default: 1) */
  scale?: number;
  /** Thinnest a scaled stroke is drawn, in CSS px (default: 0, no floor) */
  minStrokePx?: number;
  /** Enable dirty rectangle optimization (default: true) */
  useDirtyRects?: boolean;
  /** Rendering quality configuration */
  rendering?: RenderingQualityConfig;
  /**
   * The view the driver reads and writes (scale, size, DPR cap, `minStrokePx`).
   * Given: the `scale`, `minStrokePx` and `rendering.maxDevicePixelRatio`
   * options are not read, the view's values stand. Not given: the driver makes
   * its own from them.
   * @internal
   */
  view?: View;
}

// =============================================================================
// RENDER DRIVER
// =============================================================================

/**
 * RenderDriver - Manages canvas rendering
 */
export class RenderDriver {
  private _canvas: HTMLCanvasElement;
  private _ctx: CanvasRenderingContext2D;
  /** Remembers text widths measured on the context (hit tests, bounds) */
  private _measure: TextMeasureContext;
  private _stateProvider: RenderStateProvider;

  // Options
  private _backgroundColor: string;
  /** Scale, logical size (CSS pixels), DPR cap and stroke floor */
  private _view: View;
  private _useDirtyRects: boolean;

  // Rendering quality
  private _enableHighDPI: boolean;
  private _imageSmoothingMode: ImageSmoothingMode;
  private _enablePixelSnapping: boolean;
  private _dpr: number;

  // RAF state
  private _rafId: number | null = null;
  private _needsRender = true;

  // Dirty rectangle tracking
  private _dirtyRectManager: DirtyRectManager;
  /**
   * The driver finds what changed itself, by comparing each frame with the one
   * painted before it (a page view's driver, the one given a `view`). Otherwise
   * the host marks it.
   */
  private _tracks: boolean;
  private _painted: Frame | null = null;
  private _extents = new WeakMap<DrawShape, Bounds>();
  /** The browser took the canvas's pixels away (a lost GPU context) and gives a blank one back */
  private _restored = (): void => this.forceFullRedraw();

  constructor(
    canvas: HTMLCanvasElement,
    stateProvider: RenderStateProvider,
    options: RenderDriverOptions = {}
  ) {
    this._canvas = canvas;
    this._stateProvider = stateProvider;

    // Apply options
    this._backgroundColor = options.backgroundColor ?? "transparent";
    // Rendering quality options
    const rendering = options.rendering ?? {};
    this._view =
      options.view ??
      createView({
        scale: options.scale,
        minStrokePx: options.minStrokePx,
        maxDevicePixelRatio: rendering.maxDevicePixelRatio,
      });
    this._useDirtyRects = options.useDirtyRects ?? true;
    this._enableHighDPI = rendering.enableHighDPI ?? true;
    this._imageSmoothingMode = rendering.imageSmoothingMode ?? "disabled";
    this._enablePixelSnapping = rendering.enablePixelSnapping ?? true;

    // Calculate DPR
    this._dpr = this._enableHighDPI ? effectiveDpr(this._view) : 1;

    // Store logical dimensions from current canvas size
    this._view.width = canvas.width;
    this._view.height = canvas.height;

    // Get context with GPU-optimized options
    const useGPUOptimized = rendering.useGPUOptimizedContext ?? true;
    const ctx = useGPUOptimized
      ? getOptimizedContext(canvas, GPU_OPTIMIZED_CONTEXT_OPTIONS)
      : canvas.getContext("2d");

    if (!ctx) {
      throw new Error("Failed to get 2D context from canvas");
    }
    this._ctx = ctx;
    this._measure = createTextMeasureContext(ctx);

    // Configure canvas for high-DPI if enabled
    if (this._enableHighDPI) {
      this._configureHighDPI();
    }

    // Apply sharp rendering configuration
    configureSharpRendering(this._ctx, this._imageSmoothingMode);

    // Initialize dirty rectangle manager
    this._tracks = options.view !== undefined;
    this._dirtyRectManager = new DirtyRectManager(
      // Compared with the frame before, nothing builds up that a full redraw must clean
      this._tracks ? { fullRedrawInterval: Infinity } : {}
    );
    canvas.addEventListener("contextrestored", this._restored);

    // The first frame
    this._want();
  }

  /**
   * Configure canvas for high-DPI rendering
   */
  private _configureHighDPI(): void {
    const { width, height } = this._view;
    this._dpr = effectiveDpr(this._view);

    // Set physical pixel dimensions
    this._canvas.width = Math.round(width * this._dpr);
    this._canvas.height = Math.round(height * this._dpr);

    // Set CSS display dimensions
    this._canvas.style.width = `${width}px`;
    this._canvas.style.height = `${height}px`;
  }

  // ===========================================================================
  // LIFECYCLE
  // ===========================================================================

  /**
   * Destroy and cleanup
   */
  destroy(): void {
    if (this._rafId !== null) cancelAnimationFrame(this._rafId);
    // destroyed: no frame is asked for again
    this._rafId = -1;
    this._canvas.removeEventListener("contextrestored", this._restored);
  }

  /**
   * Something changed: draw at the next frame. Frames come on demand: one is
   * asked for when there is something to draw, never while none is needed, and
   * none after `destroy`.
   */
  private _want(): void {
    this._needsRender = true;
    if (this._rafId === null) {
      this._rafId = requestAnimationFrame(() => {
        this._rafId = null;
        if (this._needsRender) {
          // Reset BEFORE render so _render() can ask for an animation's next frame
          this._needsRender = false;
          this._render();
        }
      });
    }
  }

  // ===========================================================================
  // PUBLIC API
  // ===========================================================================

  /**
   * Request a render on next frame
   */
  requestRender(): void {
    this._want();
  }

  /**
   * Force immediate render
   */
  renderNow(): void {
    this._render();
    this._needsRender = false;
  }

  /**
   * Set scale factor
   */
  setScale(scale: number): void {
    this._view.scale = scale;
    this.forceFullRedraw();
  }

  /**
   * Get current scale
   */
  getScale(): number {
    return this._view.scale;
  }

  /**
   * Set background color
   */
  setBackgroundColor(color: string): void {
    this._backgroundColor = color;
    this.forceFullRedraw();
  }

  /**
   * Set canvas dimensions (logical CSS pixels)
   *
   * The canvas buffer will be sized at physical pixel resolution
   * when high-DPI mode is enabled.
   */
  setDimensions(width: number, height: number): void {
    this._view.width = width;
    this._view.height = height;

    if (this._enableHighDPI) {
      this._configureHighDPI();
    } else {
      this._canvas.width = width;
      this._canvas.height = height;
    }

    // Re-apply sharp rendering after resize (context may reset)
    configureSharpRendering(this._ctx, this._imageSmoothingMode);
    this.forceFullRedraw();
  }

  /**
   * Change the cap on the device pixel ratio (`undefined`, or a value that is
   * not a positive finite number: no cap). The buffer is resized to the new
   * ratio at once and everything is redrawn; the CSS size does not change.
   */
  setMaxDevicePixelRatio(ratio: number | undefined): void {
    this._view.maxDpr = toMaxDpr(ratio);
    if (!this._enableHighDPI || effectiveDpr(this._view) === this._dpr) return;
    this._configureHighDPI();
    // The buffer was resized: its context is reset
    configureSharpRendering(this._ctx, this._imageSmoothingMode);
    this.forceFullRedraw();
  }

  /** Change the thinnest stroke drawn, in CSS pixels (0: no floor) and redraw */
  setMinStrokePx(px: number): void {
    this._view.minStrokePx = px;
    this.forceFullRedraw();
  }

  /**
   * Get logical dimensions (CSS pixels)
   */
  getDimensions(): { width: number; height: number } {
    return { width: this._view.width, height: this._view.height };
  }

  /**
   * Get current device pixel ratio
   */
  getDevicePixelRatio(): number {
    return this._dpr;
  }

  /**
   * Check if high-DPI mode is enabled
   */
  isHighDPIEnabled(): boolean {
    return this._enableHighDPI;
  }

  /**
   * Check if pixel snapping is enabled
   */
  isPixelSnappingEnabled(): boolean {
    return this._enablePixelSnapping;
  }

  // ===========================================================================
  // DIRTY RECTANGLE API
  // ===========================================================================

  /**
   * Mark a shape's bounds as dirty for partial re-rendering
   */
  markShapeDirty(shape: DrawShape): void {
    if (!this._useDirtyRects) {
      this._want();
      return;
    }

    this._dirtyRectManager.markDirty(this._extentOf(shape), 0);
    this._want();
  }

  /**
   * Mark bounds as dirty for partial re-rendering
   */
  markBoundsDirty(bounds: Bounds, padding?: number): void {
    if (!this._useDirtyRects) {
      this._want();
      return;
    }

    this._dirtyRectManager.markDirty(bounds, padding);
    this._want();
  }

  /**
   * Force a full canvas redraw on next frame
   * Use this when scale/tool changes or major state changes occur
   */
  forceFullRedraw(): void {
    // The scale, a font or a shape changed in place may be why
    this._extents = new WeakMap();
    this._dirtyRectManager.forceFullRedraw();
    this._want();
  }

  /**
   * Enable or disable dirty rectangle optimization
   */
  setUseDirtyRects(enabled: boolean): void {
    this._useDirtyRects = enabled;
    if (!enabled) {
      this._dirtyRectManager.reset();
    }
  }

  /**
   * Check if dirty rectangles are enabled
   */
  isUsingDirtyRects(): boolean {
    return this._useDirtyRects;
  }

  /**
   * Get background color
   */
  getBackgroundColor(): string {
    return this._backgroundColor;
  }

  /**
   * Get canvas element
   */
  getCanvas(): HTMLCanvasElement {
    return this._canvas;
  }

  /**
   * Get 2D context
   */
  getContext(): CanvasRenderingContext2D {
    return this._ctx;
  }

  /**
   * The 2D context to pass where text is measured (hit tests, bounds). It is
   * the canvas's own context; widths measured through it are remembered per
   * shape until `clearMeasureCache()`.
   */
  getMeasureContext(): CanvasRenderingContext2D {
    return this._measure.ctx;
  }

  /** Forget cached text widths, and the extents found with them (a font finished loading) */
  clearMeasureCache(): void {
    this._measure.clear();
    this._extents = new WeakMap();
  }

  // ===========================================================================
  // RENDERING
  // ===========================================================================

  private _render(): void {
    const { width, height } = this._canvas;
    const ctx = this._ctx;
    const dirty = this._dirtyRectManager;

    // Combined scale factor: DPR * user scale
    const combinedScale = this._dpr * this._view.scale;

    // Get current state
    const shapes = this._stateProvider.getShapes();
    const selectedIds = this._stateProvider.getSelectedIds();
    const previewShape = this._stateProvider.getPreviewShape();
    const editState = this._stateProvider.getEditState?.() ?? null;
    const pings = this._stateProvider.getPingEffects?.() ?? [];

    // A ping may paint anywhere, and leaves the canvas to clean: no region with or after one
    const track = this._tracks && !pings.length;
    const frame: Frame = {
      shapes,
      selected: selectedIds,
      editing: !!editState,
      look: `${Object.values(resolveMarkerSettings(this._view.markerSettings))} ${this._canvas.ownerDocument.fonts?.size}`,
      preview: track && previewShape ? this._extentOf(previewShape) : null,
    };
    if (track && this._painted) {
      this._markChanges(this._painted, frame);
      if (!dirty.hasDirtyRegions()) return;
    }
    // Set when the frame is whole: after a painter that throws, the next one paints everything
    this._painted = null;
    // Without tracking the host marks what changed, and may change a shape in place
    if (!this._tracks) this._extents = new WeakMap();

    const dirtyRegions = this._useDirtyRects ? dirty.getDirtyRegions() : [];
    ctx.save();
    ctx.beginPath();
    let area = 0;
    for (const r of dirtyRegions) {
      // Whole buffer pixels: the pixels an edge runs through would be blended twice
      const x = Math.floor(r.x * combinedScale);
      const y = Math.floor(r.y * combinedScale);
      const w = Math.ceil((r.x + r.width) * combinedScale) - x;
      const h = Math.ceil((r.y + r.height) * combinedScale) - y;
      area += w * h;
      ctx.rect(x, y, w, h);
    }
    // No region, or half the canvas and more (or not a number): all of it
    const isFullRedraw = !(area > 0 && area < (width * height) / 2);

    // CRITICAL: Clip rendering to dirty regions for partial updates
    // Without clipping, overlapping semi-transparent shapes accumulate alpha
    // in the intersection area, causing darker colors during transforms.
    if (!isFullRedraw) ctx.clip();
    clearCanvas(ctx, width, height);
    if (this._backgroundColor !== "transparent") {
      ctx.fillStyle = this._backgroundColor;
      ctx.fillRect(0, 0, width, height);
    }

    // Apply combined transform using setTransform for clean state
    // This is more reliable than accumulating scale() calls
    ctx.setTransform(combinedScale, 0, 0, combinedScale, 0, 0);

    // Filter shapes to only those intersecting dirty regions (for partial render)
    const shapesToRender = isFullRedraw
      ? shapes
      : shapes.filter((shape) => {
          let extent = this._extents.get(shape);
          if (!extent) this._extents.set(shape, (extent = this._extentOf(shape)));
          return boundsIntersectsRegions(extent, dirtyRegions);
        });

    runWithShapeRenderContext(
      {
        enablePixelSnapping: this._enablePixelSnapping,
        // scale, minStrokePx and hideHandles
        ...this._view,
      },
      () => {
        // Render shapes with behavior-aware sorting and styling
        renderShapesWithBehavior(ctx, shapesToRender);

        // Render preview (always uses normal style)
        if (previewShape) renderShapesWithBehavior(ctx, [previewShape]);

        // Check if in edit mode (delegated to shape module)
        if (editState) {
          const editingShape = shapes.find((s) => s.id === editState.shapeId);
          if (editingShape && shapeSupportsEditMode(editingShape)) {
            // Delegated to shape module - render driver is shape-agnostic
            renderShapeEditMode(ctx, editingShape, editState);
          }
        } else if (!this._stateProvider.isReadOnly?.()) {
          // Render selection UI (delegated to shape modules).
          // Skipped in readOnly — consumers style selection via shape props.
          for (const shape of shapesToRender) {
            if (selectedIds.has(shape.id)) renderShapeSelection(ctx, shape);
          }
          this._stateProvider.paintSelection?.(ctx);
        }

        // Render ephemeral ping effects (post-pass, on top of everything)
        if (this._renderPingEffects(ctx, shapes, pings)) {
          this._want();
        }
      }
    );

    ctx.restore();
    if (track) this._painted = frame;
  }

  /**
   * Render active activation-frame effects (`ping` / `locateFlash` / …).
   * Returns true if any effects are still animating.
   */
  private _renderPingEffects(
    ctx: CanvasRenderingContext2D,
    shapes: DrawShape[],
    effects: PingEffect[]
  ): boolean {
    const now = performance.now();
    const sc = this._view.scale;
    let hasActive = false;

    for (const effect of effects) {
      const t = (now - effect.startTime) / effect.duration;
      if (t >= 1) continue;
      hasActive = true;

      const shape = shapes.find((s) => s.id === effect.shapeId);
      if (!shape) continue;

      const b = getShapeBounds(shape, this._measure.ctx);
      const [r, g, bb] = effect.color;
      const type = effect.type;

      // Specialized multi-pass path for the default border-trace comet.
      if (type === "ping") {
        const pad = 3 / sc;
        const bx = b.x - pad;
        const by = b.y - pad;
        const bw = b.width + pad * 2;
        const bh = b.height + pad * 2;
        const per = 2 * (bw + bh);
        this._renderBorderTrace(ctx, t, bx, by, bw, bh, per, r, g, bb, sc);
        continue;
      }

      const renderer = getActivationAnimationRenderer(type);
      renderer(ctx, {
        t,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        color: effect.color,
        scale: sc,
      });
    }

    return hasActive;
  }

  /**
   * Draw a single border-trace comet for one shape.
   * 1.5 laps, gradient comet trail, bright head dot, smooth collapse to vanishing point.
   */
  private _renderBorderTrace(
    ctx: CanvasRenderingContext2D,
    t: number,
    bx: number,
    by: number,
    bw: number,
    bh: number,
    per: number,
    r: number,
    g: number,
    b: number,
    sc: number,
  ): void {
    const laps = 1.5;
    const totalDist = per * laps;
    const segments = 120;

    // Ease head speed: ease-in-out quadratic
    const headEase =
      t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const head = headEase * totalDist;

    // Tail collapses cubically toward head
    const maxGap = per * 0.4;
    const gap = maxGap * (1 - t * t * t);
    const tail = Math.max(0, head - gap);

    // Fade in/out envelope
    const fadeIn = Math.min(1, t / 0.06);
    const fadeOut = Math.min(1, gap / (maxGap * 0.08));
    const envelope = fadeIn * fadeOut;
    if (envelope < 0.005) return;

    // Perimeter → point lookup
    const pt = (d: number): [number, number] => {
      d = ((d % per) + per) % per;
      if (d < bw) return [bx + d, by];
      d -= bw;
      if (d < bh) return [bx + bw, by + d];
      d -= bh;
      if (d < bw) return [bx + bw - d, by + bh];
      d -= bw;
      return [bx, by + bh - d];
    };

    // Pre-compute path points
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= segments; i++) {
      pts.push(pt(tail + (head - tail) * (i / segments)));
    }

    // --- Outer glow pass ---
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 5 / sc;
    ctx.shadowColor = `rgba(${r},${g},${b},${envelope * 0.3})`;
    ctx.shadowBlur = 12 / sc;
    ctx.strokeStyle = `rgba(${r},${g},${b},${envelope * 0.15})`;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) {
        ctx.moveTo(pts[i]![0], pts[i]![1]);
      } else {
        ctx.lineTo(pts[i]![0], pts[i]![1]);
      }
    }
    ctx.stroke();
    ctx.restore();

    // --- Main trail: gradient comet segments ---
    const chunkSize = 4;
    for (let i = 0; i < pts.length - 1; i += chunkSize) {
      const end = Math.min(i + chunkSize + 1, pts.length);
      const segT = i / (pts.length - 1);
      const intensity = segT * segT * segT; // cubic: bright at head
      const segAlpha = envelope * (0.12 + intensity * 0.88);

      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = `rgba(${r},${g},${b},${segAlpha})`;
      ctx.lineWidth = (1.2 + intensity * 1.3) / sc;
      ctx.shadowColor = `rgba(${r},${g},${b},${segAlpha * 0.6})`;
      ctx.shadowBlur = (2 + intensity * 6) / sc;
      ctx.beginPath();
      for (let j = i; j < end; j++) {
        if (j === i) {
          ctx.moveTo(pts[j]![0], pts[j]![1]);
        } else {
          ctx.lineTo(pts[j]![0], pts[j]![1]);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // --- Bright head dot ---
    const last = pts[pts.length - 1];
    if (last) {
      ctx.save();
      ctx.fillStyle = `rgba(${Math.min(255, r + 80)},${Math.min(255, g + 60)},${Math.min(255, b + 40)},${envelope})`;
      ctx.shadowColor = `rgba(${r},${g},${b},${envelope * 0.8})`;
      ctx.shadowBlur = 8 / sc;
      ctx.beginPath();
      ctx.arc(last[0], last[1], 2.2 / sc, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * Everything a shape may paint (page units): its bounds, and past them its
   * stroke, shadow and glow, a glyph's overhang, the marker's edge, and the
   * handles and vertex dots on it. Too large only costs a little painting; too
   * small leaves stale pixels behind.
   */
  private _extentOf(shape: DrawShape): Bounds {
    const { scale, minStrokePx } = this._view;
    const { x, y, width, height } = getShapeBounds(shape, this._measure.ctx);
    const { type, pathMode, rotation, fontSize } = shape as DrawShape & {
      pathMode?: string;
      rotation?: number;
      fontSize?: number;
    };
    const { glowExpand, waveAmplitude, endTaper } = resolveMarkerSettings(this._view.markerSettings);
    // Right angles and the smooth pen have no long mitres
    const round =
      type === "rect" || type === "ellipse" || (type === "freehand" && pathMode !== "linear");
    const pad =
      styleRenderPadding(
        round ? { strokeLineJoin: "round", ...shape.style } : shape.style,
        // blurs are in buffer pixels, which are larger than CSS pixels below a ratio of 1
        scale * Math.min(1, this._dpr),
        minStrokePx
      ) +
      // A handle (`HANDLE_SIZE`) centred on a corner, a snapped edge; a polygon's dots while it is drawn
      HANDLE_SIZE / (scale || 1) +
      9 +
      (fontSize ?? 0) +
      (type === "text-highlight"
        ? Math.max(0, glowExpand) + waveAmplitude + height * endTaper
        : 0) +
      // Bounds do not follow a rotation, and a negative size grows the other way
      (rotation ? Math.abs(width) + Math.abs(height) : Math.max(0, -width, -height));
    return { x: x - pad, y: y - pad, width: width + pad * 2, height: height + pad * 2 };
  }

  /**
   * Mark what differs between two frames. Shapes are replaced when they change,
   * so the same object is the same picture.
   */
  private _markChanges(was: Frame, now: Frame): void {
    const dirty = this._dirtyRectManager;
    if (was.look !== now.look) {
      this.clearMeasureCache();
      return dirty.forceFullRedraw();
    }
    const a = was.shapes;
    const b = now.shapes;
    const changed: DrawShape[] = [];
    // Past the shapes both lists begin and end with, place by place (a place holds its stacking order too)
    let from = 0;
    let endA = a.length;
    let endB = b.length;
    while (from < endA && a[from] === b[from]) from++;
    while (endA > from && endB > from && a[endA - 1] === b[endB - 1]) {
      endA--;
      endB--;
    }
    for (; from < endA || from < endB; from++) {
      if (from < endA && from < endB && a[from] === b[from]) continue;
      if (from < endA) changed.push(a[from]!);
      if (from < endB) changed.push(b[from]!);
    }

    // So many that finding where they are takes as long as painting them
    if (changed.length > 200) return dirty.forceFullRedraw();

    // Selected shapes show a frame, handles or vertices, and several a common frame around them all
    const frames = [was, now];
    const chrome =
      was.selected !== now.selected ||
      was.editing ||
      now.editing ||
      changed.some((s) => frames.some((f) => f.selected.has(s.id)));
    for (const { preview, shapes, selected } of frames) {
      if (preview) dirty.markDirty(preview, 0);
      for (const s of shapes) if (chrome && selected.has(s.id)) changed.push(s);
    }
    for (const shape of changed) dirty.markDirty(this._extentOf(shape), 0);
  }
}

/** What a frame showed, to find what the next one changes */
interface Frame {
  shapes: DrawShape[];
  selected: Set<string>;
  /** A selected polygon's vertices are edited */
  editing: boolean;
  /**
   * What the whole page shares and no shape shows: the marker's settings, and how
   * many fonts there are (one added already loaded fires no event)
   */
  look: string;
  /** The extent of the preview: a preview may be changed in place */
  preview: Bounds | null;
}

/**
 * Create a new RenderDriver instance
 */
export function createRenderDriver(
  canvas: HTMLCanvasElement,
  stateProvider: RenderStateProvider,
  options?: RenderDriverOptions
): RenderDriver {
  return new RenderDriver(canvas, stateProvider, options);
}
