/**
 * What the overlay costs the page while idle, and the key guard on its fields.
 *
 * The page is a fixture in an iframe; `mount({ document })` puts the overlay in
 * that document. (The draw session itself uses real mouse, wheel and keyboard
 * input: it is covered by `src/__e2e__`, run with `pnpm test:e2e`.)
 */

import { afterEach, describe, expect, it } from "vitest";
import { guardKeys } from "../comment";
import { mount, unmount } from "../overlay";
import html from "./fixtures/fixture.html?raw";
import { loadPage, type LoadedPage } from "./harness";

let page: LoadedPage | undefined;
afterEach(() => {
  unmount();
  page?.cleanup();
  page = undefined;
});

/** Every element's box and full computed style, except the overlay's own host. */
function snapshot(p: LoadedPage): string[] {
  const rows: string[] = [];
  for (const element of Array.from(p.doc.querySelectorAll("*"))) {
    if (element.localName === "doodl-notes") continue;
    const rect = element.getBoundingClientRect();
    const style = p.win.getComputedStyle(element);
    let css = "";
    for (let i = 0; i < style.length; i++) css += `${style[i]}:${style.getPropertyValue(style[i] as string)};`;
    rows.push(`${element.localName}|${rect.x},${rect.y},${rect.width},${rect.height}|${css}`);
  }
  return rows;
}

/** Wrap the page window's key-listener calls, so listeners can be counted. */
function countKeyListeners(p: LoadedPage): () => number {
  const live = new Set<string>();
  const ids = new WeakMap<object, number>();
  let next = 1;
  const id = (type: string, fn: unknown, capture: unknown): string => {
    if (!ids.has(fn as object)) ids.set(fn as object, next++);
    const cap = typeof capture === "boolean" ? capture : Boolean((capture as { capture?: boolean } | undefined)?.capture);
    return `${type}:${ids.get(fn as object)}:${cap}`;
  };
  const isKey = (type: string) => type === "keydown" || type === "keyup" || type === "keypress";
  const add = p.win.addEventListener.bind(p.win);
  const remove = p.win.removeEventListener.bind(p.win);
  p.win.addEventListener = ((type: string, fn: EventListener, opts?: unknown) => {
    if (isKey(type)) live.add(id(type, fn, opts));
    return add(type, fn, opts as AddEventListenerOptions);
  }) as typeof p.win.addEventListener;
  p.win.removeEventListener = ((type: string, fn: EventListener, opts?: unknown) => {
    if (isKey(type)) live.delete(id(type, fn, opts));
    return remove(type, fn, opts as EventListenerOptions);
  }) as typeof p.win.removeEventListener;
  return () => live.size;
}

describe("the idle overlay", () => {
  it("leaves the page's computed styles and layout as they were", async () => {
    page = await loadPage(html);
    const before = snapshot(page);
    const root = page.doc.documentElement;
    const rootAttributes = root.getAttributeNames().join(",");
    const bodyAttributes = page.doc.body.getAttributeNames().join(",");
    const scroll = [root.scrollWidth, root.scrollHeight];

    const overlay = mount({ document: page.doc });
    expect(overlay.host.shadowRoot).not.toBeNull();
    expect(page.doc.querySelectorAll("doodl-notes")).toHaveLength(1);
    expect(snapshot(page)).toEqual(before);
    expect([root.scrollWidth, root.scrollHeight]).toEqual(scroll);
    expect(root.getAttributeNames().join(",")).toBe(rootAttributes);
    expect(page.doc.body.getAttributeNames().join(",")).toBe(bodyAttributes);
    expect(getComputedStyle(overlay.host).pointerEvents).toBe("none");

    overlay.unmount();
    expect(page.doc.querySelectorAll("doodl-notes")).toHaveLength(0);
    expect(snapshot(page)).toEqual(before);
  });

  it("listens for one key on the window, and for none without a toggle key", async () => {
    page = await loadPage(html);
    const count = countKeyListeners(page);
    const overlay = mount({ document: page.doc });
    expect(count()).toBe(1);
    overlay.unmount();
    expect(count()).toBe(0);

    mount({ document: page.doc, toggleKey: false });
    expect(count()).toBe(0);
  });

  it("starts nothing the page can see: no animation frames, no history change", async () => {
    page = await loadPage(html);
    let frames = 0;
    const raf = page.win.requestAnimationFrame.bind(page.win);
    page.win.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames++;
      return raf(callback);
    }) as typeof page.win.requestAnimationFrame;
    const length = page.win.history.length;
    const pushState = page.win.history.pushState;

    mount({ document: page.doc });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(frames).toBe(0);
    expect(page.win.history.length).toBe(length);
    expect(page.win.history.pushState).toBe(pushState);
  });
});

describe("the key guard", () => {
  function fieldInShadow(p: LoadedPage): HTMLTextAreaElement {
    const host = p.doc.createElement("div");
    p.doc.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const field = p.doc.createElement("textarea");
    guardKeys(field);
    shadow.append(field);
    return field;
  }

  it("keeps keydown, keyup and keypress from reaching the page's own shortcuts", async () => {
    page = await loadPage(html);
    const seen: string[] = [];
    for (const type of ["keydown", "keyup", "keypress"]) {
      page.win.addEventListener(type, (event) => seen.push(`${type}:${(event as KeyboardEvent).key}`));
      page.doc.addEventListener(type, (event) => seen.push(`doc-${type}:${(event as KeyboardEvent).key}`));
    }
    const field = fieldInShadow(page);
    for (const type of ["keydown", "keypress", "keyup"]) {
      field.dispatchEvent(new (page.win as unknown as typeof globalThis).KeyboardEvent(type, { key: "/", bubbles: true, composed: true }));
    }
    expect(seen).toEqual([]);
  });

  it("lets Escape through, for the overlay's own listener", async () => {
    page = await loadPage(html);
    const seen: string[] = [];
    page.win.addEventListener("keydown", (event) => seen.push((event as KeyboardEvent).key));
    const field = fieldInShadow(page);
    field.dispatchEvent(
      new (page.win as unknown as typeof globalThis).KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }),
    );
    expect(seen).toEqual(["Escape"]);
  });
});
