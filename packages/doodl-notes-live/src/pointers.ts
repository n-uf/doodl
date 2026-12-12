/**
 * The others' pointers on the page: an arrow in the person's colour with their name, and a ring where they press. Each is
 * at a place on the page (an element, and how far into it), so it points at the same thing in a window of another size.
 */

import type { AddonHost, PagePoint } from "@n-uf/doodl-notes";
import { make } from "./dom";

/** A pointer that does not move loses its name after this long. */
const REST_MS = 3000;
/** How often the person's own pointer is sent. */
const SEND_MS = 50;

export interface Pointers {
  show(peer: string, name: string, color: string, point: PagePoint, pressed: boolean): void;
  /** The name or the colour changed. */
  rename(peer: string, name: string, color: string): void;
  hide(peer: string): void;
  /** Where in the window this person points now. */
  find(peer: string): { x: number; y: number } | undefined;
  destroy(): void;
}

const SVG = "http://www.w3.org/2000/svg";

function arrow(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 18 18");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", "M2 2l5 13.5 2.3-5.7 6.2-2.3z");
  svg.append(path);
  return svg;
}

export function createPointers(host: AddonHost): Pointers {
  const shown = new Map<string, { element: HTMLElement; tag: HTMLElement; point: PagePoint; rest: number }>();

  const place = ({ element, point }: { element: HTMLElement; point: PagePoint }, glide: boolean): void => {
    const at = host.findPagePoint(point);
    element.hidden = !at;
    element.classList.toggle("live-glide", glide);
    if (at) element.style.transform = `translate(${at.x.toFixed(1)}px,${at.y.toFixed(1)}px)`;
  };

  // The page moved under them: once a frame, and only while there is a pointer.
  let frame = 0;
  const again = (): void => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      for (const each of shown.values()) place(each, false);
    });
  };
  const watch = (on: boolean): void => {
    const set = on ? "addEventListener" : "removeEventListener";
    window[set]("scroll", again, { capture: true, passive: true } as AddEventListenerOptions);
    window[set]("resize", again);
  };

  const rename = (peer: string, name: string, color: string): void => {
    const found = shown.get(peer);
    if (!found) return;
    found.tag.textContent = name;
    found.element.style.setProperty("--live", color);
  };
  const hide = (peer: string): void => {
    const found = shown.get(peer);
    if (!found) return;
    window.clearTimeout(found.rest);
    found.element.remove();
    shown.delete(peer);
    if (shown.size === 0) watch(false);
  };

  return {
    show(peer, name, color, point, pressed) {
      let found = shown.get(peer);
      const fresh = !found;
      if (!found) {
        const tag = make("span", { className: "live-tag" });
        const element = make("div", { className: "live-pointer" }, arrow(), tag);
        host.layer().append(element);
        found = { element, tag, point, rest: 0 };
        if (shown.size === 0) watch(true);
        shown.set(peer, found);
        rename(peer, name, color);
      }
      found.point = point;
      place(found, !fresh);
      const { element } = found;
      element.classList.remove("live-rest");
      window.clearTimeout(found.rest);
      found.rest = window.setTimeout(() => element.classList.add("live-rest"), REST_MS);
      if (pressed) {
        const ring = make("i", { className: "live-ring" });
        element.append(ring);
        window.setTimeout(() => ring.remove(), 600);
      }
    },
    rename,
    hide,
    find: (peer) => {
      const found = shown.get(peer);
      return found && host.findPagePoint(found.point);
    },
    destroy() {
      for (const peer of [...shown.keys()]) hide(peer);
      cancelAnimationFrame(frame);
    },
  };
}

/** Tell where the person points: at most every 50 ms, and each press at once. `undefined`: the pointer left the page. */
export function watchPointer(host: AddonHost, tell: (point: PagePoint | undefined, pressed: boolean) => void): () => void {
  let timer: number | undefined;
  let last: { x: number; y: number } | undefined;
  const send = (pressed: boolean): void => {
    window.clearTimeout(timer);
    timer = undefined;
    const point = last && host.pagePointAt(last.x, last.y);
    if (point) tell(point, pressed);
  };
  const move = (event: PointerEvent): void => {
    last = { x: event.clientX, y: event.clientY };
    timer ??= window.setTimeout(() => send(false), SEND_MS);
  };
  const press = (event: PointerEvent): void => {
    last = { x: event.clientX, y: event.clientY };
    send(true);
  };
  const out = (): void => {
    window.clearTimeout(timer);
    timer = last = undefined;
    tell(undefined, false);
  };
  const passive = { capture: true, passive: true };
  window.addEventListener("pointermove", move, passive);
  window.addEventListener("pointerdown", press, passive);
  document.documentElement.addEventListener("pointerleave", out);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("pointermove", move, passive);
    window.removeEventListener("pointerdown", press, passive);
    document.documentElement.removeEventListener("pointerleave", out);
  };
}
