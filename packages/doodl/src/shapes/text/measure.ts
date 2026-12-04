/**
 * Cached text measurement for one canvas.
 *
 * Hit tests, selection chrome and dirty rects all ask for a text shape's
 * width. Measuring on a canvas is cheap but not free, so one instance wraps
 * its context in a proxy whose `measureText` remembers the answer per font
 * and text. Everything else goes straight to the real context, so the proxy
 * can be passed wherever a `CanvasRenderingContext2D` is taken. `clear()`
 * forgets the answers (a web font finished loading).
 */

/** Entries kept before the cache starts over */
const MAX_ENTRIES = 500;

export interface TextMeasureContext {
  /** Pass this where a canvas context is taken for measuring */
  ctx: CanvasRenderingContext2D;
  /** Forget every remembered width */
  clear(): void;
}

export function createTextMeasureContext(
  target: CanvasRenderingContext2D
): TextMeasureContext {
  const widths = new Map<string, TextMetrics>();

  const measureText = (text: string): TextMetrics => {
    const key = `${target.font}\u0000${text}`;
    const hit = widths.get(key);
    if (hit) return hit;
    const metrics = target.measureText(text);
    if (widths.size >= MAX_ENTRIES) widths.clear();
    widths.set(key, metrics);
    return metrics;
  };

  const ctx = new Proxy(target, {
    get(obj, prop) {
      if (prop === "measureText") return measureText;
      const value = Reflect.get(obj, prop, obj);
      return typeof value === "function" ? value.bind(obj) : value;
    },
    set(obj, prop, value) {
      return Reflect.set(obj, prop, value, obj);
    },
  });

  return { ctx, clear: () => widths.clear() };
}
