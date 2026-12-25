/**
 * What the overlay costs the page while idle, what a hostile page's CSS can do
 * to it, and the key guard on its fields.
 *
 * `mount` works on the current window's document (the draw session's core
 * instance listens on the global `window`), so these tests put a small page
 * into the test document itself and take it out again. The draw session uses
 * real mouse, wheel and keyboard input: it is covered by `src/__e2e__`, run
 * with `pnpm test:e2e`.
 */

import { cdp } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { guardKeys } from "../comment";
import { mount, unmount } from "../overlay";

const PAGE_CSS = `
  .fx-page{font:16px/1.5 system-ui,sans-serif}
  .fx-page header{padding:14px 24px;border-bottom:1px solid #ddd}
  .fx-page .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:32px 24px}
  .fx-page .plan{border:1px solid #ddd;padding:20px}
  .fx-page button{padding:10px 18px}
  .fx-page p{margin:0 24px 16px}
`;
const PAGE_HTML = `
  <header><b>Lumen</b> <a href="#pricing">Pricing</a></header>
  <p>Lumen keeps long articles readable on every screen.</p>
  <div class="grid">
    <div class="plan"><h3>Free</h3><button>Start reading</button></div>
    <div class="plan"><h3>Pro</h3><button data-testid="pricing-cta">Start free trial</button></div>
    <div class="plan"><h3>Team</h3><button>Talk to us</button></div>
  </div>
  <p>Closing paragraph.</p>
`;

let style: HTMLStyleElement;
let wrapper: HTMLElement;
const restore: Array<() => void> = [];

beforeEach(() => {
  style = document.createElement("style");
  style.textContent = PAGE_CSS;
  document.head.append(style);
  wrapper = document.createElement("div");
  wrapper.className = "fx-page";
  wrapper.innerHTML = PAGE_HTML;
  document.body.append(wrapper);
});

afterEach(() => {
  unmount();
  while (restore.length) restore.pop()!();
  wrapper.remove();
  style.remove();
});

/** Every page element's box and full computed style. */
function snapshot(): string[] {
  const rows: string[] = [];
  for (const element of Array.from(document.querySelectorAll(".fx-page, .fx-page *"))) {
    const rect = element.getBoundingClientRect();
    const computed = getComputedStyle(element);
    let css = "";
    for (let i = 0; i < computed.length; i++) css += `${computed[i]}:${computed.getPropertyValue(computed[i] as string)};`;
    rows.push(`${element.localName}|${rect.x},${rect.y},${rect.width},${rect.height}|${css}`);
  }
  return rows;
}

/** Wrap the window's key-listener calls, so listeners can be counted. Undone after the test. */
function countKeyListeners(): () => Record<string, number> {
  const live = new Set<string>();
  const ids = new WeakMap<object, number>();
  let next = 1;
  const id = (type: string, fn: unknown, capture: unknown): string => {
    if (!ids.has(fn as object)) ids.set(fn as object, next++);
    const cap = typeof capture === "boolean" ? capture : Boolean((capture as { capture?: boolean } | undefined)?.capture);
    return `${type}:${ids.get(fn as object)}:${cap}`;
  };
  const isKey = (type: string) => type === "keydown" || type === "keyup" || type === "keypress";
  const add = window.addEventListener;
  const remove = window.removeEventListener;
  window.addEventListener = ((type: string, fn: EventListener, opts?: unknown) => {
    const signal = typeof opts === "object" && opts !== null ? (opts as AddEventListenerOptions).signal : undefined;
    if (isKey(type) && fn && !signal?.aborted) {
      const k = id(type, fn, opts);
      live.add(k);
      if (signal) signal.addEventListener("abort", () => live.delete(k), { once: true });
    }
    return add.call(window, type, fn, opts as AddEventListenerOptions);
  }) as typeof window.addEventListener;
  window.removeEventListener = ((type: string, fn: EventListener, opts?: unknown) => {
    if (isKey(type) && fn) live.delete(id(type, fn, opts));
    return remove.call(window, type, fn, opts as EventListenerOptions);
  }) as typeof window.removeEventListener;
  restore.push(() => {
    window.addEventListener = add;
    window.removeEventListener = remove;
  });
  return () => {
    const counts: Record<string, number> = {};
    for (const entry of live) {
      const type = entry.split(":")[0] as string;
      counts[type] = (counts[type] ?? 0) + 1;
    }
    return counts;
  };
}

describe("the idle overlay", () => {
  it("leaves the page's computed styles and layout as they were", () => {
    const before = snapshot();
    const root = document.documentElement;
    const rootAttributes = root.getAttributeNames().join(",");
    const bodyAttributes = document.body.getAttributeNames().join(",");
    const scroll = [root.scrollWidth, root.scrollHeight];

    const overlay = mount();
    expect(overlay.host.shadowRoot).not.toBeNull();
    expect(document.querySelectorAll("doodl-notes")).toHaveLength(1);
    expect(snapshot()).toEqual(before);
    expect([root.scrollWidth, root.scrollHeight]).toEqual(scroll);
    expect(root.getAttributeNames().join(",")).toBe(rootAttributes);
    expect(document.body.getAttributeNames().join(",")).toBe(bodyAttributes);
    expect(getComputedStyle(overlay.host).pointerEvents).toBe("none");

    overlay.unmount();
    expect(document.querySelectorAll("doodl-notes")).toHaveLength(0);
    expect(snapshot()).toEqual(before);
  });

  it("listens for one key on the window, and for none without a toggle key", () => {
    const count = countKeyListeners();
    const overlay = mount();
    expect(count()).toEqual({ keydown: 1 });
    overlay.unmount();
    expect(count()).toEqual({});

    mount({ toggleKey: false });
    expect(count()).toEqual({});
  });

  it("starts nothing the page can see: no animation frames, no history change", async () => {
    let frames = 0;
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames++;
      return raf.call(window, callback);
    }) as typeof window.requestAnimationFrame;
    restore.push(() => {
      window.requestAnimationFrame = raf;
    });
    const length = history.length;
    const pushState = history.pushState;

    mount();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(frames).toBe(0);
    expect(history.length).toBe(length);
    expect(history.pushState).toBe(pushState);
  });

  it("does nothing after unmount: no session, no listener, nothing added back", () => {
    const count = countKeyListeners();
    const overlay = mount();
    overlay.startDrawing();
    expect(overlay.state).toBe("drawing");
    overlay.unmount();
    expect(count()).toEqual({});
    expect(document.querySelectorAll("doodl-notes")).toHaveLength(0);

    overlay.toggle();
    overlay.startDrawing();
    overlay.stopDrawing();
    overlay.unmount();
    expect(overlay.state).toBe("idle");
    expect(count()).toEqual({});
    expect(document.querySelectorAll("doodl-notes")).toHaveLength(0);

    // And a new overlay can be mounted after.
    const again = mount();
    expect(document.querySelectorAll("doodl-notes")).toHaveLength(1);
    again.unmount();
  });

  it("refuses a document of another window, with a clear error", () => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    try {
      expect(() => mount({ document: frame.contentDocument as Document })).toThrow(/current window/);
      expect(document.querySelectorAll("doodl-notes")).toHaveLength(0);
    } finally {
      frame.remove();
    }
  });
});

describe("a page's own CSS cannot hide the overlay", () => {
  it("keeps the host and the launcher visible and reachable under hostile rules", () => {
    const hostile = document.createElement("style");
    hostile.textContent = `
      :not(:defined){visibility:hidden}
      doodl-notes{display:none;position:static;z-index:-1;margin:40px;padding:40px;overflow:hidden;
        transform:scale(.2);filter:blur(4px);contain:strict;width:50px;height:50px}
      *{opacity:.5}
    `;
    document.head.append(hostile);
    restore.push(() => hostile.remove());

    const overlay = mount();
    const style = getComputedStyle(overlay.host);
    expect(style.display).toBe("block");
    expect(style.visibility).toBe("visible");
    expect(style.opacity).toBe("1");
    expect(style.position).toBe("absolute");
    expect(style.transform).toBe("none");
    expect(style.filter).toBe("none");
    expect(style.zIndex).toBe("2147483000");
    expect(style.marginTop).toBe("0px");
    expect(style.width).toBe("0px");

    const launcher = overlay.host.shadowRoot!.querySelector(".launcher") as HTMLElement;
    const rect = launcher.getBoundingClientRect();
    expect(rect.width).toBeGreaterThan(20);
    expect(getComputedStyle(launcher).visibility).toBe("visible");
    // The launcher is the element at its own centre (its icon, now that it has no text: part of it), so a click reaches it.
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    expect(document.elementFromPoint(x, y)).toBe(overlay.host);
    expect(launcher.contains(overlay.host.shadowRoot!.elementFromPoint(x, y))).toBe(true);
  });
});

describe("printing", () => {
  it("hides the overlay on paper, even under a page's own !important display rule", async () => {
    const hostile = document.createElement("style");
    hostile.textContent = "doodl-notes{display:block !important}";
    document.head.append(hostile);
    restore.push(() => hostile.remove());
    const overlay = mount();
    expect(getComputedStyle(overlay.host).display).toBe("block");

    const session = cdp();
    await session.send("Emulation.setEmulatedMedia", { media: "print" });
    restore.push(() => void session.send("Emulation.setEmulatedMedia", { media: "" }));
    expect(matchMedia("print").matches).toBe(true);
    expect(getComputedStyle(overlay.host).display).toBe("none");

    await session.send("Emulation.setEmulatedMedia", { media: "" });
    expect(getComputedStyle(overlay.host).display).toBe("block");
  });
});

describe("the key guard", () => {
  function fieldInShadow(): HTMLTextAreaElement {
    const host = document.createElement("div");
    wrapper.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const field = document.createElement("textarea");
    guardKeys(field);
    shadow.append(field);
    return field;
  }

  it("keeps keydown, keyup and keypress from reaching the page's own shortcuts", () => {
    const seen: string[] = [];
    const listeners: Array<[EventTarget, string, EventListener]> = [];
    for (const type of ["keydown", "keyup", "keypress"]) {
      for (const [target, name] of [
        [window, "window"],
        [document, "doc"],
      ] as const) {
        const fn = (event: Event) => seen.push(`${name}-${type}:${(event as KeyboardEvent).key}`);
        target.addEventListener(type, fn);
        listeners.push([target, type, fn]);
      }
    }
    restore.push(() => listeners.forEach(([target, type, fn]) => target.removeEventListener(type, fn)));
    const field = fieldInShadow();
    for (const type of ["keydown", "keypress", "keyup"]) {
      field.dispatchEvent(new KeyboardEvent(type, { key: "/", bubbles: true, composed: true }));
    }
    expect(seen).toEqual([]);
  });

  it("lets Escape through, for the overlay's own listener", () => {
    const seen: string[] = [];
    const fn = (event: Event) => seen.push((event as KeyboardEvent).key);
    window.addEventListener("keydown", fn);
    restore.push(() => window.removeEventListener("keydown", fn));
    fieldInShadow().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    expect(seen).toEqual(["Escape"]);
  });
});
