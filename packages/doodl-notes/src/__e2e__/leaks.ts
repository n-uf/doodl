/**
 * Leak counters for the mount/unmount checks. `INSTALL_LEAK_COUNTERS` runs in the page before any script (as a
 * Playwright init script) and keeps a live count of what a mounted overlay could leave behind; `readLeaks` reads it
 * with the number of elements in the document.
 *
 * Counted: listeners on the window and the document (the targets that outlive the overlay's own elements),
 * `setInterval` timers not cleared, `setTimeout` timers not fired or cleared, animation frames not run or cancelled,
 * and observers (`MutationObserver`, `ResizeObserver`) that are observing.
 */
import type { Page } from "playwright";

export interface Leaks {
  listeners: string[];
  intervals: number;
  timeouts: number;
  frames: number;
  observers: number;
  elements: number;
  hosts: number;
}

declare global {
  interface Window {
    __leaks?: () => Omit<Leaks, "elements" | "hosts">;
  }
}

export const INSTALL_LEAK_COUNTERS = () => {
  const listeners = new Map<string, number>();
  const ids = new WeakMap<object, number>();
  let next = 1;
  const id = (value: object) => {
    if (!ids.has(value)) ids.set(value, next++);
    return ids.get(value)!;
  };
  const name = (target: unknown, type: string, fn: unknown, capture: unknown) => {
    const where = target === window ? "window" : target === document ? "document" : undefined;
    if (!where || !fn) return undefined;
    const useCapture = typeof capture === "boolean" ? capture : Boolean((capture as { capture?: boolean } | undefined)?.capture);
    return `${where}:${type}:${id(fn as object)}:${useCapture}`;
  };
  const proto = EventTarget.prototype;
  const add = proto.addEventListener;
  const remove = proto.removeEventListener;
  proto.addEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) {
    const key = name(this, type, fn, opts);
    // (A listener with a signal goes when that is aborted, without a call of `removeEventListener`: the core's view ends its own so.)
    const signal = typeof opts === "object" ? opts?.signal : undefined;
    if (key && !signal?.aborted) {
      listeners.set(key, 1);
      if (signal) add.call(signal, "abort", () => listeners.delete(key), { once: true });
    }
    return add.call(this, type, fn, opts);
  };
  proto.removeEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | EventListenerOptions) {
    const key = name(this, type, fn, opts);
    if (key) listeners.delete(key);
    return remove.call(this, type, fn, opts);
  };

  const intervals = new Set<number>();
  const timeouts = new Set<number>();
  const setInterval0 = window.setInterval.bind(window);
  const clearInterval0 = window.clearInterval.bind(window);
  const setTimeout0 = window.setTimeout.bind(window);
  const clearTimeout0 = window.clearTimeout.bind(window);
  window.setInterval = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
    const handle = setInterval0(fn, ms, ...args);
    intervals.add(handle);
    return handle;
  }) as typeof window.setInterval;
  window.clearInterval = ((handle?: number) => {
    if (handle !== undefined) intervals.delete(handle);
    return clearInterval0(handle);
  }) as typeof window.clearInterval;
  window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
    const handle: number = setTimeout0(() => {
      timeouts.delete(handle);
      if (typeof fn === "function") fn(...args);
    }, ms);
    timeouts.add(handle);
    return handle;
  }) as typeof window.setTimeout;
  window.clearTimeout = ((handle?: number) => {
    if (handle !== undefined) timeouts.delete(handle);
    return clearTimeout0(handle);
  }) as typeof window.clearTimeout;

  const frames = new Set<number>();
  const raf = window.requestAnimationFrame.bind(window);
  const caf = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback: FrameRequestCallback) => {
    const handle: number = raf((time) => {
      frames.delete(handle);
      callback(time);
    });
    frames.add(handle);
    return handle;
  };
  window.cancelAnimationFrame = (handle: number) => {
    frames.delete(handle);
    caf(handle);
  };

  const observing = new Set<object>();
  for (const Name of ["MutationObserver", "ResizeObserver"] as const) {
    const Native = window[Name] as unknown as new (cb: never) => { observe(...args: unknown[]): void; disconnect(): void };
    class Counted extends Native {
      override observe(...args: unknown[]) {
        observing.add(this);
        super.observe(...args);
      }
      override disconnect() {
        observing.delete(this);
        super.disconnect();
      }
    }
    (window as unknown as Record<string, unknown>)[Name] = Counted;
  }

  window.__leaks = () => ({
    listeners: [...listeners.keys()].sort(),
    intervals: intervals.size,
    timeouts: timeouts.size,
    frames: frames.size,
    observers: observing.size,
  });
};

export async function readLeaks(page: Page): Promise<Leaks> {
  // A moment for timers that are due and frames that were asked for before an unmount.
  await page.waitForTimeout(120);
  return page.evaluate(() => ({
    ...window.__leaks!(),
    elements: document.getElementsByTagName("*").length,
    hosts: document.getElementsByTagName("doodl-notes").length,
  }));
}
