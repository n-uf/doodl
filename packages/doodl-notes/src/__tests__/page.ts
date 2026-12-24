/**
 * A page in jsdom for the unit tests, with a layout by hand: jsdom lays nothing out, so an element says where it is with
 * `data-box="x y width height"` (document px). Everything that asks for a place (rects, ranges, `elementsFromPoint`) is
 * answered from that. A closed section keeps the boxes of what is in it, on purpose: a browser may give one too, and the notes
 * have to know by other signs that it cannot be seen.
 *
 * What a real browser does with all this is in `__browser__` and `__e2e__`; here is the logic, in a second.
 */
import { createRequire } from "node:module";
import { vi } from "vitest";

// (jsdom is a development dependency of the core, whose tests use it: this package borrows it.)
const { JSDOM } = createRequire(new URL("../../../doodl/package.json", import.meta.url))("jsdom") as {
  JSDOM: new (html: string, options: object) => { window: Window & typeof globalThis };
};

export interface Page {
  win: Window & typeof globalThis;
  doc: Document;
  get<T extends HTMLElement>(selector: string): T;
  /** Give an element another box ("x y width height"). */
  box(selector: string, box: string): void;
  scrollTo(x: number, y: number): void;
  /** Let the frames and the timers that wait run (real time). */
  settle(ms?: number): Promise<void>;
  /** A pointer event and the mouse event that a browser sends after it, on this element. */
  pointer(target: EventTarget, type: "down" | "move" | "up", x: number, y: number, init?: PointerEventInit): void;
  /** Press at the first point, move over the others, and release at the last. */
  drag(target: EventTarget | (() => EventTarget), points: readonly (readonly [number, number])[], init?: PointerEventInit): void;
  close(): void;
}

const GLOBALS = ["window", "document", "Node", "Element", "HTMLElement", "Event", "MouseEvent", "PointerEvent", "AbortController", "CSS", "location"] as const;
const CHAR = 10;
const LINE = 20;

export function openPage(body: string, { width = 1000, height = 800, pageHeight = 3000 } = {}): Page {
  const { window: win } = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, { url: "https://example.com/pricing", pretendToBeVisual: true });
  const doc = win.document;
  const scroll = { x: 0, y: 0 };
  const rect = (x: number, y: number, w: number, h: number): DOMRect =>
    ({ x, y, width: w, height: h, left: x, top: y, right: x + w, bottom: y + h, toJSON: () => ({ x, y, width: w, height: h }) }) as DOMRect;
  const px = (text: string | undefined): number => parseFloat(text ?? "") || 0;

  /** Not rendered at all (`display: none`), so without a box. */
  const isGone = (element: Element): boolean => {
    for (let at: Element | null = element; at; at = at.parentElement) if ((at as HTMLElement).style?.display === "none" || at.hasAttribute("hidden")) return true;
    return false;
  };
  const isSeen = (element: Element): boolean => {
    if (isGone(element)) return false;
    for (let at: Element | null = element; at; at = at.parentElement) {
      const { opacity, visibility } = (at as HTMLElement).style;
      if (opacity === "0" || visibility === "hidden") return false;
      const up: Element | null = at.parentElement;
      if (up?.localName === "details" && !up.hasAttribute("open") && at.localName !== "summary") return false;
    }
    return true;
  };
  /** A part of the overlay: where its inline styles put it. */
  const overlayRect = (element: HTMLElement): DOMRect => {
    if (isGone(element)) return rect(0, 0, 0, 0);
    let [x, y, isFixed] = [0, 0, false];
    for (let at: HTMLElement | null = element; at; at = at.parentElement) {
      const [tx, ty] = (at.style.translate || "").split(" ");
      x += px(at.style.left) + px(tx);
      y += px(at.style.top) + px(ty);
      isFixed ||= /\b(draw|fix|peers|card|comment|dock|bar|stack)\b/.test(at.className);
    }
    const isBox = /\b(badge|inside|card|comment|list|dock)\b/.test(element.className);
    const w = px(element.style.width) || (element as HTMLCanvasElement).width || (isBox ? 90 : 0);
    const h = px(element.style.height) || (element as HTMLCanvasElement).height || (isBox ? 20 : 0);
    return isFixed ? rect(x, y, w, h) : rect(x - scroll.x, y - scroll.y, w, h);
  };
  const pageRect = (element: Element): DOMRect => {
    if (element === doc.documentElement || element === doc.body) return rect(-scroll.x, -scroll.y, width, pageHeight);
    if (element.localName === "doodl-notes") return rect(-scroll.x, -scroll.y, 0, 0);
    const box = (element as HTMLElement).dataset?.box?.split(" ").map(Number);
    if (!box || isGone(element)) return rect(0, 0, 0, 0);
    return rect(box[0]! - scroll.x, box[1]! - scroll.y, box[2]!, box[3]!);
  };
  const rectOf = (element: Element): DOMRect => (element.getRootNode() === doc ? pageRect(element) : overlayRect(element as HTMLElement));

  const define = (target: object, props: Record<string, unknown>): void => {
    for (const [name, value] of Object.entries(props)) Object.defineProperty(target, name, { configurable: true, writable: true, value });
  };
  const getters = (target: object, props: Record<string, (this: never) => unknown>): void => {
    for (const [name, get] of Object.entries(props)) Object.defineProperty(target, name, { configurable: true, get });
  };

  define(win.Element.prototype, {
    getBoundingClientRect(this: Element) {
      return rectOf(this);
    },
    checkVisibility(this: Element) {
      return this.isConnected && (this.getRootNode() === doc ? isSeen(this) : !isGone(this));
    },
    scrollIntoView: vi.fn(),
    scrollBy: vi.fn(),
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
  });
  getters(win.HTMLElement.prototype, {
    offsetWidth(this: HTMLElement) {
      return rectOf(this).width;
    },
    offsetHeight(this: HTMLElement) {
      return rectOf(this).height;
    },
  });
  getters(win.Element.prototype, {
    clientWidth(this: Element) {
      return this === doc.documentElement ? width : rectOf(this).width;
    },
    clientHeight(this: Element) {
      return this === doc.documentElement ? height : rectOf(this).height;
    },
    scrollWidth(this: Element) {
      return this === doc.documentElement ? width : rectOf(this).width;
    },
    scrollHeight(this: Element) {
      return this === doc.documentElement ? pageHeight : rectOf(this).height;
    },
  });

  // Text: one line of characters, each 10 by 20 px, from the top left corner of the nearest element with a box.
  const textRects = (range: Range): DOMRect[] => {
    const rects: DOMRect[] = [];
    const walker = doc.createTreeWalker(range.commonAncestorContainer, 4);
    const first = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer : walker.nextNode();
    for (let node = first as Text | null; node; node = walker.nextNode() as Text | null) {
      if (!range.intersectsNode(node)) continue;
      const from = node === range.startContainer ? range.startOffset : 0;
      const to = node === range.endContainer ? range.endOffset : node.length;
      const holder = node.parentElement!.closest("[data-box]");
      if (to <= from || !holder || isGone(node.parentElement!)) continue;
      const at = pageRect(holder);
      rects.push(rect(at.left + from * CHAR, at.top, (to - from) * CHAR, LINE));
    }
    return rects;
  };
  define(win.Range.prototype, {
    getClientRects(this: Range) {
      return textRects(this);
    },
    getBoundingClientRect(this: Range) {
      const all = textRects(this);
      if (all.length === 0) return rect(0, 0, 0, 0);
      const [left, top] = [Math.min(...all.map((r) => r.left)), Math.min(...all.map((r) => r.top))];
      return rect(left, top, Math.max(...all.map((r) => r.right)) - left, Math.max(...all.map((r) => r.bottom)) - top);
    },
  });
  define(doc, {
    elementsFromPoint(x: number, y: number) {
      const under = [...doc.body.querySelectorAll("[data-box]")].filter((element) => {
        const r = pageRect(element);
        return isSeen(element) && x >= r.left && x < r.right && y >= r.top && y < r.bottom;
      });
      return [...under.reverse(), doc.body, doc.documentElement];
    },
  });

  // (jsdom does not take `overflow` apart, and does not know `clip-path`: they are read from the element's own `style`.)
  const computed = win.getComputedStyle.bind(win);
  define(win, {
    getComputedStyle(element: Element) {
      const own = (name: string): string | undefined => new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`).exec(element.getAttribute("style") ?? "")?.[1]?.trim();
      const overflow = own("overflow") ?? "visible";
      const more: Record<string, string> = { overflowX: own("overflow-x") ?? overflow, overflowY: own("overflow-y") ?? overflow, clipPath: own("clip-path") ?? "none" };
      const style = computed(element);
      return new Proxy(style, { get: (target, name) => (typeof name === "string" && name in more ? more[name] : Reflect.get(target, name, target)) });
    },
  });

  // Paint goes nowhere.
  const paper = new Proxy({} as Record<string | symbol, unknown>, {
    get: (known, name) => (name in known ? known[name] : (known[name] = name === "measureText" ? () => ({ width: 0 }) : () => undefined)),
  });
  define(win.HTMLCanvasElement.prototype, { getContext: () => paper });
  class NoObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  define(win, {
    innerWidth: width,
    innerHeight: height,
    ResizeObserver: NoObserver,
    CSS: { escape: (text: string) => text.replace(/[^\w-]/g, (c) => `\\${c}`) },
    // (No motion: nothing waits for a slide to end.)
    matchMedia: (query: string) => ({ matches: query.includes("reduced-motion: reduce"), addEventListener() {}, removeEventListener() {} }),
    scrollBy: ({ left = 0, top = 0 }: ScrollToOptions) => scrollTo(scroll.x + left, scroll.y + top),
  });
  getters(win, { scrollX: () => scroll.x, scrollY: () => scroll.y });

  const before = GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const name of GLOBALS) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: name === "window" ? win : (win as unknown as Record<string, unknown>)[name] });

  function scrollTo(x: number, y: number): void {
    Object.assign(scroll, { x, y });
    win.dispatchEvent(new win.Event("scroll"));
  }
  const get = <T extends HTMLElement>(selector: string): T => {
    const found = doc.querySelector<T>(selector);
    if (!found) throw new Error(`nothing matches ${selector}`);
    return found;
  };
  const pointer: Page["pointer"] = (target, type, x, y, init = {}) => {
    const common = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: type === "move" ? -1 : 0, buttons: type === "up" ? 0 : 1, ...init };
    target.dispatchEvent(new win.PointerEvent(`pointer${type}`, { pointerId: 1, pointerType: "mouse", isPrimary: true, ...common }));
    target.dispatchEvent(new win.MouseEvent(`mouse${type}`, common));
  };
  return {
    win,
    doc,
    get,
    box: (selector, box) => void (get(selector).dataset.box = box),
    scrollTo,
    settle: (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms)),
    pointer,
    drag(target, points, init) {
      const on = (): EventTarget => (typeof target === "function" ? target() : target);
      const [first, ...rest] = points as [readonly [number, number], ...(readonly [number, number])[]];
      pointer(on(), "down", ...first, init);
      for (const point of rest) pointer(on(), "move", ...point, init);
      pointer(on(), "up", ...points.at(-1)!, init);
    },
    close() {
      win.close();
      for (const [name, old] of before) {
        if (old) Object.defineProperty(globalThis, name, old);
        else delete (globalThis as Record<string, unknown>)[name];
      }
    },
  };
}
