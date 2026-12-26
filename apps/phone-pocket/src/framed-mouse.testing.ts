/**
 * A framed page in jsdom, and a mouse that @n-uf/phone-sim's finger takes there for the visitor's. The finger answers only
 * to trusted events, and those a test sends are not. So these go in where jsdom's own trusted events do.
 */
import { afterEach } from "vitest";

const ownAbortController = globalThis.AbortController;
// what framedPage takes over goes back after each test
afterEach(() => {
  globalThis.AbortController = ownAbortController;
});

/* eslint-disable-next-line @typescript-eslint/no-explicit-any -- jsdom's own objects, which have no types */
const inside = (wrapper: object): any => {
  const key = Object.getOwnPropertySymbols(wrapper).find((symbol) => symbol.description === "impl");
  if (!key) throw new Error("jsdom keeps its own objects somewhere else now");
  return (wrapper as Record<symbol, unknown>)[key];
};

export type Framed = Window & typeof globalThis;

/** A page with `html` in a frame. `at`: what lies at every point of it, which jsdom does not know. */
export function framedPage(html: string, at: (doc: Document) => Element | null): Framed {
  const frame = document.body.appendChild(document.createElement("iframe"));
  const win = frame.contentWindow as Framed;
  // Node's own is there in a test, and jsdom's windows refuse it
  globalThis.AbortController = win.AbortController;
  win.document.body.innerHTML = html;
  win.focus = () => {};
  win.document.elementFromPoint = () => at(win.document);
  win.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof win.matchMedia;
  return win;
}

function send(type: string, on: Element, x: number, y: number, buttons: number): void {
  const { PointerEvent } = on.ownerDocument.defaultView as Framed;
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerType: "mouse", pointerId: 1, button: type === "pointermove" ? -1 : 0, buttons, clientX: x, clientY: y });
  inside(event).isTrusted = true;
  inside(on)._dispatch(inside(event));
}

export const mouse = {
  down: (on: Element, x = 100, y = 100) => send("pointerdown", on, x, y, 1),
  move: (on: Element, x: number, y: number) => send("pointermove", on, x, y, 1),
  up: (on: Element, x = 100, y = 100) => send("pointerup", on, x, y, 0),
};
