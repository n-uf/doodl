/**
 * Pointers on the page for an add-on (see `addons.ts`): where the person's own one is, and others drawn over the page.
 *
 * A place on the page goes as a short text of numbers: which child of which child it is, counted from `body`, and how far
 * into it (0 to 1, across and down). So it is the same place in a window of another size, and it holds no word of the page
 * and no name or id from its code (an id can say whose record is open). How the page is built does show in it. It comes
 * from another person's browser, so it is read with care, and it never becomes a selector.
 */

import type { AddonPointer, PagePlace } from "./addons";
import { el } from "./dom";

/** The most pointers of one add-on, and the most characters of a name. */
const MAX_POINTERS = 50;
const MAX_LABEL_CHARS = 40;
/** A pointer that does not move loses its name after this long. */
const REST_MS = 3000;
/** How often the add-on hears of the person's own pointer, at most. */
const TELL_MS = 50;

/** What a path leads to is looked up again after this long, and at most this many are kept. */
const FOUND_MS = 1000;
const MAX_FOUND = 100;

const PLACE = /^([01](?:\.\d{1,6})?)\/([01](?:\.\d{1,6})?)\/((?:\d{1,6}(?:\.\d{1,6}){0,99})?)$/;
/** Not counted: what is never seen can be there in one window and not in another (as the overlay can). */
const UNSEEN = new Set(["script", "style", "link", "template", "noscript"]);

export interface Places {
  at(x: number, y: number): PagePlace | undefined;
  find(place: unknown): { x: number; y: number } | undefined;
}

export function createPlaces(doc: Document, host: Element): Places {
  const counts = (each: Element): boolean => each !== host && !UNSEEN.has(each.localName);
  /** The pointer stays on one element for many moves. */
  let last: { element: Element; path: string } | undefined;

  function pathOf(element: Element): string | undefined {
    const steps: number[] = [];
    for (let at: Element | null = element; at; at = at.parentElement) {
      if (at === doc.body) return steps.join(".");
      let step = 0;
      for (let before = at.previousElementSibling; before; before = before.previousElementSibling) if (counts(before)) step++;
      steps.unshift(step);
    }
    return undefined;
  }

  // (A list can have thousands of rows, and one place is asked for many times: for each message, and each frame of a scroll.)
  const found = new Map<string, { element: Element | undefined; until: number }>();
  function elementAt(path: string): Element | undefined {
    const now = Date.now();
    const known = found.get(path);
    if (known && known.until > now && known.element?.isConnected !== false) return known.element;
    let element: Element | undefined = doc.body;
    for (const step of path === "" ? [] : path.split(".")) {
      let left = Number(step);
      let at: Element | null = element.firstElementChild;
      while (at && (!counts(at) || left-- > 0)) at = at.nextElementSibling;
      element = at ?? undefined;
      if (!element) break;
    }
    if (found.size >= MAX_FOUND) found.clear();
    found.set(path, { element, until: now + FOUND_MS });
    return element;
  }
  return {
    at(x, y) {
      try {
        const under = doc.elementsFromPoint(x, y).find((each) => each !== host);
        const element = under === doc.documentElement ? doc.body : under;
        if (!element) return undefined;
        if (last?.element !== element) {
          const path = pathOf(element);
          last = path === undefined ? undefined : { element, path };
        }
        const box = element.getBoundingClientRect();
        if (!last || !box.width || !box.height) return undefined;
        const part = (value: number): string => String(Math.round(Math.min(1, Math.max(0, value)) * 1e4) / 1e4);
        return `${part((x - box.left) / box.width)}/${part((y - box.top) / box.height)}/${last.path}`;
      } catch {
        return undefined;
      }
    },
    find(place) {
      const read = typeof place === "string" ? PLACE.exec(place) : null;
      if (!read) return undefined;
      const [x, y] = [Number(read[1]), Number(read[2])];
      if (x > 1 || y > 1) return undefined;
      const box = elementAt(read[3]!)?.getBoundingClientRect();
      return box && (box.width || box.height) ? { x: box.left + x * box.width, y: box.top + y * box.height } : undefined;
    },
  };
}

/** Tell where the person points: at most every 50 ms, and each press at once. `undefined`: the pointer left the page. */
export function watchPointer(win: Window, places: Places, tell: (at: PagePlace | undefined, pressed: boolean) => void): () => void {
  let timer: number | undefined;
  let last: { x: number; y: number } | undefined;
  const send = (pressed: boolean): void => {
    win.clearTimeout(timer);
    timer = undefined;
    const at = last && places.at(last.x, last.y);
    if (at) tell(at, pressed);
  };
  const move = (event: PointerEvent): void => {
    last = { x: event.clientX, y: event.clientY };
    timer ??= win.setTimeout(() => send(false), TELL_MS);
  };
  const press = (event: PointerEvent): void => {
    last = { x: event.clientX, y: event.clientY };
    send(true);
  };
  const out = (): void => {
    win.clearTimeout(timer);
    timer = last = undefined;
    tell(undefined, false);
  };
  const page = win.document.documentElement;
  const passive = { capture: true, passive: true };
  win.addEventListener("pointermove", move, passive);
  win.addEventListener("pointerdown", press, passive);
  page.addEventListener("pointerleave", out);
  return () => {
    win.clearTimeout(timer);
    win.removeEventListener("pointermove", move, passive);
    win.removeEventListener("pointerdown", press, passive);
    page.removeEventListener("pointerleave", out);
  };
}

export interface PagePointers {
  /** These are the pointers now: the ones that are not among them go. Drawn once a frame, however often it is called. */
  show(pointers: readonly AddonPointer[]): void;
  destroy(): void;
}

interface Shown {
  element: HTMLElement;
  tag: HTMLElement;
  at: unknown;
  presses: number;
  /** Has it been drawn? (The first time it does not glide there.) */
  placed: boolean;
  rest: number | undefined;
}

const SVG = "http://www.w3.org/2000/svg";

export function createPointers(win: Window, root: ShadowRoot, places: Places): PagePointers {
  const doc = win.document;
  const shown = new Map<string, Shown>();
  const over = el<HTMLDivElement>(doc, "div", { className: "over" });
  over.setAttribute("aria-hidden", "true");

  const place = (one: Shown, glide: boolean): void => {
    const at = places.find(one.at);
    one.element.hidden = !at;
    one.element.classList.toggle("glide", glide && one.placed);
    if (at) one.element.style.transform = `translate(${at.x.toFixed(1)}px,${at.y.toFixed(1)}px)`;
    one.placed = at !== undefined;
  };

  function make(): Shown {
    const svg = doc.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 18 18");
    const path = doc.createElementNS(SVG, "path");
    path.setAttribute("d", "M2 2l5 13.5 2.3-5.7 6.2-2.3z");
    svg.append(path);
    const tag = el<HTMLSpanElement>(doc, "span", {});
    const element = el<HTMLDivElement>(doc, "div", { className: "pointer" });
    element.append(svg, tag);
    over.append(element);
    return { element, tag, at: undefined, presses: 0, placed: false, rest: undefined };
  }

  let frame = 0;
  let next: readonly AddonPointer[] | undefined;
  function draw(): void {
    frame = 0;
    if (!next) {
      // (The page moved under them.)
      for (const one of shown.values()) place(one, false);
      return;
    }
    const list = next.filter(({ id, color }) => typeof id === "string" && /^#[0-9a-f]{6}$/i.test(color)).slice(0, MAX_POINTERS);
    next = undefined;
    const ids = new Set(list.map(({ id }) => id));
    for (const [id, one] of shown) if (!ids.has(id)) drop(id, one);
    for (const { id, at, label, color, presses = 0 } of list) {
      let one = shown.get(id);
      if (!one) shown.set(id, (one = make()));
      one.tag.textContent = String(label).slice(0, MAX_LABEL_CHARS);
      one.element.style.setProperty("--c", color);
      const pressed = presses > one.presses;
      const moved = at !== one.at;
      [one.at, one.presses] = [at, presses];
      place(one, true);
      if (!moved && !pressed) continue;
      const { element } = one;
      element.classList.remove("rest");
      win.clearTimeout(one.rest);
      one.rest = win.setTimeout(() => element.classList.add("rest"), REST_MS);
      if (pressed) {
        const ring = el<HTMLElement>(doc, "i", {});
        element.append(ring);
        win.setTimeout(() => ring.remove(), 600);
      }
    }
    watch(shown.size > 0);
  }
  const again = (): void => void (frame ||= win.requestAnimationFrame(draw));
  function drop(id: string, one: Shown): void {
    win.clearTimeout(one.rest);
    one.element.remove();
    shown.delete(id);
  }

  let watching = false;
  function watch(on: boolean): void {
    if (on === watching) return;
    watching = on;
    const set = on ? "addEventListener" : "removeEventListener";
    win[set]("scroll", again, { capture: true, passive: true } as AddEventListenerOptions);
    win[set]("resize", again);
    if (on) root.append(over);
    else over.remove();
  }
  return {
    show(pointers) {
      next = pointers;
      again();
    },
    destroy() {
      win.cancelAnimationFrame(frame);
      for (const [id, one] of shown) drop(id, one);
      watch(false);
    },
  };
}
