/**
 * CanvasPool - Shared canvas pool for multi-page annotation
 *
 * Reduces memory allocation overhead by:
 * - Reusing canvas elements across pages
 * - Managing a pool of pre-allocated canvases
 * - Pruning stale canvases after timeout
 *
 * DPR-aware: Canvases are sized at physical pixel resolution
 * for crisp Retina rendering. CSS dimensions handle display sizing.
 *
 * GPU-optimized: Uses desynchronized rendering and optimal context options.
 */

// =============================================================================
// TYPES
// =============================================================================

interface PooledCanvas {
  canvas: HTMLCanvasElement;
  inUse: boolean;
  lastUsed: number;
  /** Logical width (CSS pixels) */
  logicalWidth: number;
  /** Logical height (CSS pixels) */
  logicalHeight: number;
  /** Physical width (device pixels) */
  physicalWidth: number;
  /** Physical height (device pixels) */
  physicalHeight: number;
}

/**
 * Configuration options for canvas pool
 */
export interface CanvasPoolOptions {
  /** Maximum number of canvases to keep in pool (default: 10) */
  maxSize?: number;
  /** Time in ms before unused canvas is pruned (default: 30000) */
  staleTimeout?: number;
  /** Interval in ms for pruning check (default: 10000) */
  pruneInterval?: number;
  /** Enable high-DPI support (default: true) */
  enableHighDPI?: boolean;
  /** Use GPU-optimized context options (default: true) */
  useGPUOptimizedContext?: boolean;
}

/**
 * GPU-optimized canvas context options
 */
const GPU_OPTIMIZED_CONTEXT_OPTIONS: CanvasRenderingContext2DSettings = {
  alpha: true, // Required for transparency in annotation overlays
  desynchronized: true, // Lower latency by bypassing compositor
  willReadFrequently: false, // GPU rendering path
};

// =============================================================================
// UTILITIES
// =============================================================================

/**
 * Get device pixel ratio with fallback
 */
function getDevicePixelRatio(): number {
  return typeof window !== "undefined" ? window.devicePixelRatio ?? 1 : 1;
}

/** The sizes of a canvas: its CSS box and its buffer */
type CanvasSize = Pick<PooledCanvas, "logicalWidth" | "logicalHeight" | "physicalWidth" | "physicalHeight">;

/**
 * Configure canvas for DPR-aware rendering
 */
function configureCanvas(canvas: HTMLCanvasElement, size: CanvasSize): void {
  // Set physical buffer dimensions
  canvas.width = size.physicalWidth;
  canvas.height = size.physicalHeight;

  // Set CSS display dimensions
  canvas.style.width = `${size.logicalWidth}px`;
  canvas.style.height = `${size.logicalHeight}px`;
}

// =============================================================================
// CANVAS POOL
// =============================================================================

/**
 * Pool of reusable canvas elements with DPR and GPU optimization
 */
export class CanvasPool {
  private _pool: PooledCanvas[] = [];
  private _maxSize: number;
  private _staleTimeout: number;
  private _pruneInterval: number;
  private _enableHighDPI: boolean;
  private _useGPUOptimizedContext: boolean;
  private _pruneTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: CanvasPoolOptions = {}) {
    this._maxSize = options.maxSize ?? 10;
    this._staleTimeout = options.staleTimeout ?? 30000;
    this._pruneInterval = options.pruneInterval ?? 10000;
    this._enableHighDPI = options.enableHighDPI ?? true;
    this._useGPUOptimizedContext = options.useGPUOptimizedContext ?? true;
  }

  // ===========================================================================
  // PUBLIC API
  // ===========================================================================

  /**
   * Acquire a canvas from the pool
   *
   * @param logicalWidth - Desired canvas width in CSS pixels
   * @param logicalHeight - Desired canvas height in CSS pixels
   * @param maxDpr - Cap on the pixel ratio (default: none). The buffer is never
   *   larger than that, also not for a moment: a tall page at a phone's full
   *   ratio can be over what the browser gives a canvas
   * @returns Canvas element configured for DPR-aware rendering
   */
  acquire(logicalWidth: number, logicalHeight: number, maxDpr = Infinity): HTMLCanvasElement {
    const dpr = Math.min(this._enableHighDPI ? getDevicePixelRatio() : 1, maxDpr);
    const size: CanvasSize = {
      logicalWidth,
      logicalHeight,
      physicalWidth: Math.round(logicalWidth * dpr),
      physicalHeight: Math.round(logicalHeight * dpr),
    };

    // Try to find a canvas with the same CSS size and the same buffer
    for (const pooled of this._pool) {
      if (
        !pooled.inUse &&
        pooled.logicalWidth === size.logicalWidth &&
        pooled.logicalHeight === size.logicalHeight &&
        pooled.physicalWidth === size.physicalWidth &&
        pooled.physicalHeight === size.physicalHeight
      ) {
        pooled.inUse = true;
        pooled.lastUsed = Date.now();
        return pooled.canvas;
      }
    }

    // Try to find any unused canvas and reconfigure it
    for (const pooled of this._pool) {
      if (!pooled.inUse) {
        configureCanvas(pooled.canvas, size);
        Object.assign(pooled, size);
        pooled.inUse = true;
        pooled.lastUsed = Date.now();

        return pooled.canvas;
      }
    }

    // Create new canvas if pool not full
    if (this._pool.length < this._maxSize) {
      const canvas = document.createElement("canvas");
      configureCanvas(canvas, size);

      // Pre-initialize context with GPU options
      if (this._useGPUOptimizedContext) {
        canvas.getContext("2d", GPU_OPTIMIZED_CONTEXT_OPTIONS);
      }

      this._pool.push({
        canvas,
        inUse: true,
        lastUsed: Date.now(),
        ...size,
      });
      this._startPruning();

      return canvas;
    }

    // Pool full - create temporary canvas (not pooled)
    const canvas = document.createElement("canvas");
    configureCanvas(canvas, size);

    if (this._useGPUOptimizedContext) {
      canvas.getContext("2d", GPU_OPTIMIZED_CONTEXT_OPTIONS);
    }

    return canvas;
  }

  /**
   * Record that the owner of an acquired canvas resized it in place (the
   * engine's `setDimensions` sizes the buffer and the CSS box itself), so the
   * pool's sizes match the canvas when it is released and acquired again. A
   * canvas the pool does not hold is ignored.
   *
   * @param canvas - The acquired canvas, already resized
   * @param logicalWidth - Its width in CSS pixels now
   * @param logicalHeight - Its height in CSS pixels now
   */
  resized(
    canvas: HTMLCanvasElement,
    logicalWidth: number,
    logicalHeight: number
  ): void {
    const pooled = this._pool.find((p) => p.canvas === canvas);
    if (!pooled) return;
    pooled.logicalWidth = logicalWidth;
    pooled.logicalHeight = logicalHeight;
    pooled.physicalWidth = canvas.width;
    pooled.physicalHeight = canvas.height;
  }

  /**
   * Release a canvas back to the pool
   *
   * @param canvas - Canvas to release
   */
  release(canvas: HTMLCanvasElement): void {
    const pooled = this._pool.find((p) => p.canvas === canvas);
    if (pooled) {
      pooled.inUse = false;
      pooled.lastUsed = Date.now();

      // Clear canvas content for reuse
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    // If not found in pool, it was a temporary canvas - let it be GC'd
  }

  /**
   * Prune stale canvases from the pool
   */
  prune(): void {
    const now = Date.now();

    this._pool = this._pool.filter((pooled) => {
      // Keep in-use canvases
      if (pooled.inUse) return true;

      // Remove stale canvases
      if (now - pooled.lastUsed > this._staleTimeout) {
        // Clear canvas buffer to free GPU memory
        pooled.canvas.width = 0;
        pooled.canvas.height = 0;
        return false;
      }

      return true;
    });

    if (this._pool.length === 0) this._stopPruning();
  }

  /**
   * Get current pool statistics
   */
  getStats(): {
    total: number;
    inUse: number;
    available: number;
    totalPhysicalPixels: number;
  } {
    const inUse = this._pool.filter((p) => p.inUse).length;
    const totalPhysicalPixels = this._pool.reduce(
      (sum, p) => sum + p.physicalWidth * p.physicalHeight,
      0
    );
    return {
      total: this._pool.length,
      inUse,
      available: this._pool.length - inUse,
      totalPhysicalPixels,
    };
  }

  /**
   * Get maximum pool size
   */
  getMaxSize(): number {
    return this._maxSize;
  }

  /**
   * Set maximum pool size
   */
  setMaxSize(size: number): void {
    this._maxSize = size;
    // Prune if over new limit
    while (this._pool.length > this._maxSize) {
      const unused = this._pool.find((p) => !p.inUse);
      if (unused) {
        const index = this._pool.indexOf(unused);
        unused.canvas.width = 0;
        unused.canvas.height = 0;
        this._pool.splice(index, 1);
      } else {
        break; // All canvases in use
      }
    }

    if (this._pool.length === 0) this._stopPruning();
  }

  /**
   * Check if high-DPI mode is enabled
   */
  isHighDPIEnabled(): boolean {
    return this._enableHighDPI;
  }

  /**
   * Clear all canvases from pool
   */
  clear(): void {
    for (const pooled of this._pool) {
      pooled.canvas.width = 0;
      pooled.canvas.height = 0;
    }
    this._pool = [];
    this._stopPruning();
  }

  /**
   * Destroy pool and stop pruning
   */
  destroy(): void {
    this._stopPruning();
    this.clear();
  }

  // ===========================================================================
  // PRIVATE
  // ===========================================================================

  // The timer runs only while the pool holds a canvas: the shared pool below is
  // made on import, and a timer there would keep a Node process from ending.
  private _startPruning(): void {
    if (this._pruneTimer) return;

    this._pruneTimer = setInterval(() => {
      this.prune();
    }, this._pruneInterval);
  }

  private _stopPruning(): void {
    if (this._pruneTimer) {
      clearInterval(this._pruneTimer);
      this._pruneTimer = null;
    }
  }
}

// =============================================================================
// SINGLETON INSTANCE
// =============================================================================

/**
 * Shared global canvas pool for annotation layers
 *
 * Pre-configured with:
 * - DPR-aware sizing for Retina displays
 * - GPU-optimized context options
 * - Auto-pruning of stale canvases
 */
export const annotationCanvasPool = new CanvasPool();

/**
 * Create a new canvas pool instance
 */
export function createCanvasPool(options?: CanvasPoolOptions): CanvasPool {
  return new CanvasPool(options);
}
