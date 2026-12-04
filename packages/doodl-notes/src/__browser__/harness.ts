/**
 * Test harness: load a fixture page into an iframe whose size the test controls,
 * so layout, scrolling and reflow (1440 to 390) are real.
 */

import type { NoteBox } from "../notes";

export interface LoadedPage {
  frame: HTMLIFrameElement;
  doc: Document;
  win: Window;
  /** Resize the page's viewport; the page reflows as a browser window would. */
  resize(width: number, height?: number): Promise<void>;
  /** Scroll the page to `y` and wait for it to settle. */
  scrollTo(y: number): Promise<void>;
  /** Pick an element, failing the test when it is missing. */
  get<T extends Element = HTMLElement>(selector: string): T;
  cleanup(): void;
}

const nextFrame = (win: Window) => new Promise<void>((resolve) => win.requestAnimationFrame(() => resolve()));

export async function loadPage(html: string, width = 1440, height = 900): Promise<LoadedPage> {
  const frame = document.createElement("iframe");
  frame.style.cssText = `position:absolute;left:0;top:0;border:0;width:${width}px;height:${height}px`;
  document.body.appendChild(frame);
  await new Promise<void>((resolve) => {
    frame.addEventListener("load", () => resolve(), { once: true });
    frame.srcdoc = html;
  });
  const win = frame.contentWindow as Window;
  const doc = frame.contentDocument as Document;
  await nextFrame(win);

  return {
    frame,
    doc,
    win,
    async resize(w, h = height) {
      frame.style.width = `${w}px`;
      frame.style.height = `${h}px`;
      await nextFrame(win);
      await nextFrame(win);
    },
    async scrollTo(y) {
      win.scrollTo(0, y);
      await nextFrame(win);
    },
    get<T extends Element = HTMLElement>(selector: string): T {
      const found = doc.querySelector(selector);
      if (!found) throw new Error(`fixture has no element for ${selector}`);
      return found as unknown as T;
    },
    cleanup() {
      frame.remove();
    },
  };
}

/** An element's rectangle in document px, grown by `pad` on every side. */
export function boxOf(element: Element, pad = 0): NoteBox {
  const rect = element.getBoundingClientRect();
  const win = element.ownerDocument.defaultView as Window;
  return {
    x: rect.left + win.scrollX - pad,
    y: rect.top + win.scrollY - pad,
    width: rect.width + pad * 2,
    height: rect.height + pad * 2,
  };
}

/** A box covering the middle of an element: a note drawn on it, inside its edges. */
export function insetBoxOf(element: Element, inset = 4): NoteBox {
  return boxOf(element, -inset);
}

/** Put a banner above everything in `main`, the way a cookie notice or promo does. */
export function insertBlockAbove(doc: Document, tag = "div"): HTMLElement {
  const block = doc.createElement(tag);
  block.textContent = "Spring sale: two months free on every plan.";
  block.style.cssText = "padding:24px;background:#fff3cd";
  const first = doc.querySelector("main") ?? doc.body;
  first.insertBefore(block, first.firstChild);
  return block;
}
