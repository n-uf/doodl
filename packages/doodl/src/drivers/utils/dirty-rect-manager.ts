/**
 * DirtyRectManager - Tracks changed regions for partial canvas re-rendering
 *
 * Optimizes canvas rendering by:
 * - Tracking dirty regions that need redrawing
 * - Forcing periodic full redraws to prevent visual artifacts
 */

import { mergeBounds } from "../../shapes/common/utils/geometry";
import type { Bounds } from "../../types";

// =============================================================================
// TYPES
// =============================================================================

/**
 * A region that needs to be redrawn
 */
export interface DirtyRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Configuration options for dirty rectangle management
 */
export interface DirtyRectManagerOptions {
  /** Force full redraw after this many partial updates (default: 60) */
  fullRedrawInterval?: number;
  /** Padding added around dirty regions for stroke width (default: 4) */
  regionPadding?: number;
}

// =============================================================================
// DIRTY RECT MANAGER
// =============================================================================

/**
 * Manages dirty rectangle tracking and merging for partial canvas rendering
 */
export class DirtyRectManager {
  private _dirtyRegions: DirtyRegion[] = [];
  private _forceFullRedraw = true;
  private _partialUpdateCount = 0;
  private _options: Required<DirtyRectManagerOptions>;

  constructor(options: DirtyRectManagerOptions = {}) {
    this._options = {
      fullRedrawInterval: options.fullRedrawInterval ?? 60,
      regionPadding: options.regionPadding ?? 4,
    };
  }

  // ===========================================================================
  // PUBLIC API
  // ===========================================================================

  /**
   * Mark a shape's bounds as dirty
   *
   * @param bounds - Shape bounds to mark dirty
   * @param padding - Extra padding around bounds (for stroke width, shadows, etc.)
   */
  markDirty(bounds: Bounds, padding?: number): void {
    if (this._forceFullRedraw) return;

    const p = padding ?? this._options.regionPadding;
    this._dirtyRegions.push({
      x: bounds.x - p,
      y: bounds.y - p,
      width: bounds.width + p * 2,
      height: bounds.height + p * 2,
    });
  }

  /**
   * Force a full canvas redraw on next frame
   */
  forceFullRedraw(): void {
    this._forceFullRedraw = true;
    this._dirtyRegions = [];
  }

  /**
   * Get what is dirty, as the one box around it all, and reset for next frame.
   * One box, because a canvas clipped to several is not the same picture: on a
   * GPU Chromium smooths the edges of rects and lines another way then.
   *
   * @returns Array of dirty regions to redraw. Empty array means full redraw needed.
   */
  getDirtyRegions(): DirtyRegion[] {
    // If full redraw was forced, clear state and return empty (signals full redraw)
    if (this._forceFullRedraw) {
      this._forceFullRedraw = false;
      this._partialUpdateCount = 0;
      return [];
    }

    // Periodic full redraw to prevent accumulating visual artifacts
    this._partialUpdateCount++;
    if (this._partialUpdateCount >= this._options.fullRedrawInterval) {
      this.forceFullRedraw();
      return [];
    }

    const merged = mergeBounds(this._dirtyRegions);
    this._dirtyRegions = [];
    return merged ? [merged] : [];
  }

  /**
   * Check if any dirty regions exist
   */
  hasDirtyRegions(): boolean {
    return this._forceFullRedraw || this._dirtyRegions.length > 0;
  }

  /**
   * Check if a full redraw is pending
   */
  isFullRedrawPending(): boolean {
    return this._forceFullRedraw;
  }

  /**
   * Get current dirty region count (before merge)
   */
  getDirtyRegionCount(): number {
    return this._dirtyRegions.length;
  }

  /**
   * Reset manager state
   */
  reset(): void {
    this._dirtyRegions = [];
    this._forceFullRedraw = true;
    this._partialUpdateCount = 0;
  }
}

// =============================================================================
// UTILITY FUNCTIONS
// =============================================================================

/**
 * Check if a bounds intersects with any dirty regions
 */
export function boundsIntersectsRegions(
  bounds: Bounds,
  regions: DirtyRegion[]
): boolean {
  for (const region of regions) {
    if (
      !(
        bounds.x + bounds.width < region.x ||
        region.x + region.width < bounds.x ||
        bounds.y + bounds.height < region.y ||
        region.y + region.height < bounds.y
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Create a new DirtyRectManager instance
 */
export function createDirtyRectManager(
  options?: DirtyRectManagerOptions
): DirtyRectManager {
  return new DirtyRectManager(options);
}

