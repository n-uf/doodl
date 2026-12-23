/**
 * Span Rects Cache
 *
 * Caches DOMRect objects for text spans in a container element.
 * Used for validating selection rects against actual text positions.
 *
 * PDF text layers render text as positioned span elements. By caching
 * their rects, we can efficiently validate which selection rects
 * correspond to actual text vs phantom blank-zone rects.
 */

// =============================================================================
// TYPES
// =============================================================================

export interface SpanRectsCache {
  /** Get cached span rects (lazy initialization) */
  getRects(): DOMRect[];
  /** Clear the cache (call when container content changes) */
  clear(): void;
}

// =============================================================================
// IMPLEMENTATION
// =============================================================================

/**
 * Create a span rects cache for a text container
 *
 * @param container - The text layer element containing spans
 * @returns Cache interface for getting span DOMRects
 *
 * @example
 * ```ts
 * const cache = createSpanRectsCache(textLayer);
 *
 * // On mousedown, clear cache for fresh rects
 * cache.clear();
 *
 * // During selection, get cached rects
 * const spanRects = cache.getRects();
 *
 * // Validate selection rects against span rects
 * for (const rect of selectionRects) {
 *   const overlapsText = spanRects.some(span => rectsOverlap(rect, span));
 * }
 * ```
 */
export function createSpanRectsCache(container: HTMLElement): SpanRectsCache {
  let cachedRects: DOMRect[] | null = null;

  return {
    getRects(): DOMRect[] {
      return (cachedRects ??= getSpanRects(container));
    },

    clear(): void {
      cachedRects = null;
    },
  };
}

/**
 * Get span rects from a container (non-cached, one-shot)
 *
 * Use this when you don't need caching behavior.
 *
 * A rect is the box of the span's letters, as a selection of them has it, not
 * the span's own: PDF.js sets `line-height: 1`, and the letters of its fallback
 * fonts reach out of that box, by more the larger the type.
 *
 * @param container - The text layer element containing spans
 * @returns Array of DOMRects for text spans
 */
export function getSpanRects(container: HTMLElement): DOMRect[] {
  const rects: DOMRect[] = [];
  const range = document.createRange();

  for (const span of container.querySelectorAll("span")) {
    // Skip empty or whitespace-only spans
    if (!span.textContent?.trim()) continue;

    // Skip spans with no box: PDF.js wraps a tagged paragraph's spans in one
    const { width, height } = span.getBoundingClientRect();
    if (width > 0 && height > 0) {
      range.selectNodeContents(span);
      rects.push(range.getBoundingClientRect());
    }
  }

  return rects;
}
