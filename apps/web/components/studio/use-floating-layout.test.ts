import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HANDHELD_QUERY } from "./use-media-query";

// The hook is one layout effect: without React it is run by hand, and what it returns is its end.
let end: (() => void) | undefined;
vi.mock("react", () => ({ useLayoutEffect: (effect: () => () => void) => void (end = effect()) }));

/** An element with a box and attributes; `translate` moves it, as the CSS does with `--dx` and `--dy`. */
class Box extends EventTarget {
  attributes = new Map<string, string>();
  vars = new Map<string, string>();
  offsetParent = {};
  constructor(
    public id: string,
    public home: { x: number; y: number; w: number; h: number },
  ) {
    super();
  }
  style = {
    getPropertyValue: (name: string) => this.vars.get(name) ?? "",
    setProperty: (name: string, value: string) => void this.vars.set(name, value),
    removeProperty: (name: string) => void this.vars.delete(name),
  };
  get translate() {
    return `${this.vars.get("--dx") ?? "0px"} ${this.vars.get("--dy") ?? "0px"}`;
  }
  getBoundingClientRect() {
    const [dx, dy] = this.translate.split(" ").map((v) => parseFloat(v)) as [number, number];
    return { left: this.home.x + dx, right: this.home.x + dx + this.home.w, top: this.home.y + dy, width: this.home.w, height: this.home.h };
  }
  get offsetWidth() {
    return this.home.w;
  }
  get offsetHeight() {
    return this.home.h;
  }
  get clientWidth() {
    return this.home.w;
  }
  get clientHeight() {
    return this.home.h;
  }
  hasAttribute = (name: string) => this.attributes.has(name);
  setAttribute = (name: string, value: string) => void this.attributes.set(name, value);
  removeAttribute = (name: string) => void this.attributes.delete(name);
  toggleAttribute = (name: string, on: boolean) => void (on ? this.setAttribute(name, "") : this.removeAttribute(name));
  captured = false;
  setPointerCapture = () => void (this.captured = true);
  releasePointerCapture = () => void (this.captured = false);
  closest = (selectors: string) => (selectors.split(",").includes(`#${this.id}`) ? this : null);
}

/** The studio with its status chip as the one bar, in a wide window that can become a phone's. */
function studio() {
  const chip = new Box("chip", { x: 1100, y: 600, w: 54, h: 160 });
  const card = new Box("card", { x: 300, y: 10, w: 900, h: 800 });
  const root = Object.assign(new Box("studio", { x: 0, y: 0, w: 1210, h: 820 }), {
    querySelector: (selector: string) => (selector === "#chip" ? chip : null),
    contains: () => true,
  });
  let handheld = false;
  const queries: { query: string; target: EventTarget }[] = [];
  const stored = new Map<string, string>();
  let frames: (() => void)[] = [];
  const win = Object.assign(new EventTarget(), {
    matchMedia: (query: string) => {
      const target = Object.defineProperty(new EventTarget(), "matches", { get: () => (query === HANDHELD_QUERY ? handheld : true) });
      queries.push({ query, target });
      return target;
    },
    localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value), removeItem: (key: string) => void stored.delete(key) },
    frameElement: null,
    name: "",
    location: { search: "" },
  });
  class Observer {
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal("window", win);
  vi.stubGlobal("getComputedStyle", (box: Box) => ({ translate: box.translate }));
  vi.stubGlobal("ResizeObserver", Observer);
  vi.stubGlobal("MutationObserver", Observer);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  const draw = () => {
    const due = frames;
    frames = [];
    for (const run of due) run();
  };
  const pointer = (type: string, clientX: number, clientY: number, buttons: number) =>
    Object.defineProperty(Object.assign(new Event(type, { cancelable: true }), { clientX, clientY, buttons, button: 0, isPrimary: true, pointerId: 1, pointerType: "mouse" }), "target", { value: chip });
  return {
    chip,
    refs: [{ current: root }, { current: card }] as unknown as [{ current: HTMLElement }, { current: HTMLElement }],
    stored: () => ({ places: stored.get("doodl-studio-layout"), turned: stored.get("doodl-studio-rot") }),
    draw,
    press: () => root.dispatchEvent(pointer("pointerdown", 1120, 620, 1)),
    /** By that much from where it was pressed. */
    drag(dx: number, dy: number) {
      win.dispatchEvent(pointer("pointermove", 1120 + dx, 620 + dy, 1));
      draw();
    },
    release: (dx: number, dy: number) => win.dispatchEvent(pointer("pointerup", 1120 + dx, 620 + dy, 0)),
    /** The window is one, but its queries have not told of it yet. */
    becomePhone: () => void (handheld = true),
    turn(into: boolean) {
      handheld = into;
      for (const { query, target } of queries) if (query === HANDHELD_QUERY) target.dispatchEvent(new Event("change"));
      draw();
    },
  };
}

beforeEach(() => vi.resetModules());
afterEach(() => {
  end?.();
  vi.unstubAllGlobals();
});
const start = async (page: ReturnType<typeof studio>) => {
  const { useFloatingLayout: layOut } = await import("./use-floating-layout");
  layOut(...page.refs);
  page.draw();
};

describe("a bar that is dragged", () => {
  it("stays where it is let go, and is remembered there", async () => {
    const page = studio();
    await start(page);
    page.press();
    page.drag(-20, -200);
    page.release(-20, -200);
    expect(JSON.parse(page.stored().places!).anchors.status).toMatchObject({ corner: "br" });
  });

  it("is let go by a window that becomes a phone's: nothing is remembered, and its next drag is a new one", async () => {
    const page = studio();
    await start(page);
    page.press();
    // far from the edge, where it lies down
    page.drag(-400, -200);
    expect(page.chip.hasAttribute("data-dragging")).toBe(true);
    page.turn(true);
    expect(page.chip.hasAttribute("data-dragging")).toBe(false);
    page.drag(-420, -200);
    page.release(-420, -200);
    expect(page.stored()).toEqual({ places: undefined, turned: undefined });
    expect(page.chip.vars.size).toBe(0);

    page.turn(false);
    page.press();
    page.drag(-20, -30);
    page.release(-20, -30);
    expect(page.stored().places).toBeDefined();
    // nor how it lay in the drag that was broken off
    expect(JSON.parse(page.stored().turned!)).toEqual({});
  });

  it("is not remembered either when it is let go before the window has said so; and the pointer is free", async () => {
    const page = studio();
    await start(page);
    page.press();
    page.drag(-20, -200);
    expect(page.chip.captured).toBe(true);
    page.becomePhone();
    page.release(-20, -200);
    expect(page.stored()).toEqual({ places: undefined, turned: undefined });
    expect(page.chip.captured).toBe(false);
  });
});
