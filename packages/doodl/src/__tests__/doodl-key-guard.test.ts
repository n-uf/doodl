// @vitest-environment jsdom
/**
 * The instance never swallows keys aimed at the host page: Escape returns
 * "acted" only when it cancelled something, and the keyboard driver ignores
 * keys aimed at the host's own focused elements (links, buttons, text roles,
 * closed shadow roots, a site dialog). defaultPrevented is read after the
 * dispatch, so every listener (the instance's included) has run.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../doodl";
import { registerBuiltinShapes } from "../shapes/register-builtins";

function fakeContext(): CanvasRenderingContext2D {
  const fns = new Map<string, unknown>();
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "getTransform") return () => ({ a: 1, d: 1 });
        if (prop === "measureText") return () => ({ width: 0 });
        if (!fns.has(prop)) fns.set(prop, () => undefined);
        return fns.get(prop);
      },
      set: () => true,
    }
  ) as unknown as CanvasRenderingContext2D;
}

/** A canvas inside a wrapper div (the instance's container) inside the body. */
function createCanvas(): { canvas: HTMLCanvasElement; container: HTMLElement } {
  const container = document.createElement("div");
  const canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 300;
  canvas.getContext = (() => fakeContext()) as unknown as typeof canvas.getContext;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  container.appendChild(canvas);
  document.body.appendChild(container);
  return { canvas, container };
}

/** Dispatch a bubbling, composed, cancelable keydown; true when it was prevented. */
function press(el: EventTarget, key: string, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  return event.defaultPrevented;
}

const instances: Doodl[] = [];

function create(options: ConstructorParameters<typeof Doodl>[1] = {}) {
  const parts = createCanvas();
  const doodl = new Doodl(parts.canvas, options);
  instances.push(doodl);
  return { doodl, ...parts };
}

function rectShape(doodl: Doodl, id = "a") {
  return { id, type: "rect", x: 50, y: 50, width: 50, height: 50, style: doodl.getStyle() } as never;
}

function down(canvas: HTMLCanvasElement, x: number, y: number): void {
  canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: x, clientY: y, bubbles: true }));
}

class ClosedField extends HTMLElement {
  inner: HTMLInputElement;
  constructor() {
    super();
    const root = this.attachShadow({ mode: "closed" });
    this.inner = document.createElement("input");
    root.appendChild(this.inner);
  }
}
if (!customElements.get("closed-field")) customElements.define("closed-field", ClosedField);

/** The closed shadow roots of the `closed-board` elements (a closed root is not reachable otherwise). */
const closedRoots = new WeakMap<Element, ShadowRoot>();
class ClosedBoard extends HTMLElement {
  constructor() {
    super();
    closedRoots.set(this, this.attachShadow({ mode: "closed" }));
  }
}
if (!customElements.get("closed-board")) customElements.define("closed-board", ClosedBoard);

/** The host page's own focusable things, all outside the instance's container. */
function hostElements(): {
  link: HTMLElement;
  button: HTMLElement;
  textbox: HTMLElement;
  combobox: HTMLElement;
  dialogButton: HTMLElement;
  closed: HTMLElement;
  closedInner: HTMLElement;
  plain: HTMLElement;
} {
  const link = document.createElement("a");
  link.href = "#x";
  link.textContent = "link";
  const button = document.createElement("button");
  const textbox = document.createElement("div");
  textbox.setAttribute("role", "textbox");
  textbox.tabIndex = 0;
  const combobox = document.createElement("div");
  combobox.setAttribute("role", "combobox");
  const dialog = document.createElement("dialog");
  const dialogButton = document.createElement("button");
  dialog.appendChild(dialogButton);
  const closed = document.createElement("closed-field") as ClosedField;
  const plain = document.createElement("div");
  plain.setAttribute("contenteditable", "plaintext-only");
  for (const el of [link, button, textbox, combobox, dialog, closed, plain]) document.body.appendChild(el);
  return { link, button, textbox, combobox, dialogButton, closed, closedInner: closed.inner, plain };
}

beforeEach(() => {
  registerBuiltinShapes();
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

afterEach(() => {
  for (const d of instances.splice(0)) d.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("Escape is the instance's only when it cancelled something", () => {
  test("with nothing to cancel it is left alone (body, canvas)", () => {
    const { canvas } = create();
    expect(press(document.body, "Escape")).toBe(false);
    expect(press(canvas, "Escape")).toBe(false);
    expect(press(document.documentElement, "Escape")).toBe(false);
    expect(press(window, "Escape")).toBe(false);
  });

  test("mid-gesture on the canvas it is prevented and the gesture is cancelled", () => {
    const { doodl, canvas } = create({ initialTool: "rect" });
    down(canvas, 50, 50);
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 120, clientY: 100 }));

    expect(press(canvas, "Escape")).toBe(true);
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 120, clientY: 100 }));
    expect(doodl.getShapes()).toHaveLength(0);
    // and the next one has nothing left to cancel
    expect(press(canvas, "Escape")).toBe(false);
  });

  test("with focus on the body mid-gesture it is prevented", () => {
    const { canvas } = create({ initialTool: "rect" });
    down(canvas, 50, 50);
    expect(press(document.body, "Escape")).toBe(true);
  });

  test("a polygon under way (a preview) is cancelled", () => {
    const { doodl, canvas } = create({ initialTool: "polygon" });
    down(canvas, 50, 50);
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 50, clientY: 50 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 90, clientY: 60 }));

    expect(press(document.body, "Escape")).toBe(true);
    expect(doodl.getShapes()).toHaveLength(0);
    expect(press(document.body, "Escape")).toBe(false);
  });

  test("a selection alone is not cleared by Escape, and Escape is left alone", () => {
    const { doodl } = create();
    doodl.addShape(rectShape(doodl));
    doodl.select(["a"]);

    expect(press(document.body, "Escape")).toBe(false);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
  });

  test("a gesture's cancel keeps the selection", () => {
    const { doodl, canvas } = create({ initialTool: "rect" });
    doodl.addShape(rectShape(doodl));
    doodl.select(["a"]);
    down(canvas, 200, 200);
    expect(press(document.body, "Escape")).toBe(true);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
  });
});

describe("keys aimed at the host page's own elements are left completely alone", () => {
  test("Escape, Delete, Backspace and Ctrl+Z on host elements: no handling, no preventDefault", () => {
    const { doodl, canvas } = create({ initialTool: "rect" });
    doodl.addShape(rectShape(doodl));
    doodl.select(["a"]);
    const host = hostElements();
    const targets = {
      link: host.link,
      button: host.button,
      textbox: host.textbox,
      combobox: host.combobox,
      "button in a site dialog": host.dialogButton,
      "closed shadow input": host.closedInner,
      "closed shadow host": host.closed,
      "plaintext-only": host.plain,
    };

    for (const [name, el] of Object.entries(targets)) {
      for (const [key, init] of [
        ["Escape", {}],
        ["Delete", {}],
        ["Backspace", {}],
        ["z", { ctrlKey: true }],
      ] as const) {
        expect(press(el, key, init), `${key} on ${name}`).toBe(false);
      }
    }
    // nothing was acted on: the selection and the shape are intact
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(doodl.getShapes()).toHaveLength(1);

    // Delete, Backspace and Ctrl+Z stay with the page mid-gesture too
    down(canvas, 200, 200);
    expect(press(host.link, "Delete")).toBe(false);
    expect(press(host.button, "Backspace")).toBe(false);
    expect(press(host.link, "z", { ctrlKey: true })).toBe(false);
    expect(doodl.getShapes()).toHaveLength(1);
  });

  test("Escape mid-gesture is the instance's wherever focus is, unless the target is editable", () => {
    const { doodl, canvas } = create({ initialTool: "rect" });
    const host = hostElements();

    for (const name of ["link", "button", "dialogButton"] as const) {
      down(canvas, 50, 50);
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 120, clientY: 100 }));
      expect(press(host[name], "Escape"), `Escape on ${name}`).toBe(true);
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: 120, clientY: 100 }));
      expect(doodl.getShapes(), name).toHaveLength(0);
    }

    // an editable target keeps its Escape and the gesture goes on
    for (const name of ["textbox", "combobox", "closedInner", "closed", "plain"] as const) {
      down(canvas, 50, 50);
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 120, clientY: 100 }));
      expect(press(host[name], "Escape"), `Escape on ${name}`).toBe(false);
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: 120, clientY: 100 }));
      expect(doodl.getShapes(), name).toHaveLength(1);
      doodl.setShapes([]);
    }

    // nothing under way: Escape on a host link is untouched again
    expect(press(host.link, "Escape")).toBe(false);
  });

  test("a polygon under way: Escape on a host button cancels it", () => {
    const { doodl, canvas } = create({ initialTool: "polygon" });
    const host = hostElements();
    down(canvas, 50, 50);
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 50, clientY: 50 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 90, clientY: 60 }));

    expect(press(host.button, "Escape")).toBe(true);
    expect(doodl.getShapes()).toHaveLength(0);
    expect(press(host.button, "Escape")).toBe(false);
  });

  test("Escape with only a selection stays with a host element, and with the page", () => {
    const { doodl } = create();
    doodl.addShape(rectShape(doodl));
    doodl.select(["a"]);
    const host = hostElements();

    expect(press(host.button, "Escape")).toBe(false);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
  });

  test("a key aimed at the canvas, the body or an element in the container still works", () => {
    const { doodl, canvas, container } = create();
    doodl.addShape(rectShape(doodl));
    const inside = document.createElement("button");
    container.appendChild(inside);

    doodl.select(["a"]);
    expect(press(canvas, "Delete")).toBe(true);
    expect(doodl.getShapes()).toHaveLength(0);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(true);
    expect(doodl.getShapes()).toHaveLength(1);

    doodl.select(["a"]);
    expect(press(inside, "Backspace")).toBe(true);
    expect(doodl.getShapes()).toHaveLength(0);
  });

  describe("a focusable container of the canvas keeps its Delete, Ctrl+Z and Escape", () => {
    function setup(wrapper: HTMLElement, mountCanvas: (c: HTMLCanvasElement) => void) {
      const canvas = document.createElement("canvas");
      canvas.getContext = (() => fakeContext()) as unknown as typeof canvas.getContext;
      canvas.getBoundingClientRect = () =>
        ({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
      document.body.appendChild(wrapper);
      mountCanvas(canvas);
      const doodl = new Doodl(canvas, { initialTool: "rect" });
      instances.push(doodl);
      doodl.addShape(rectShape(doodl));
      return { doodl, canvas };
    }

    function check(target: HTMLElement, doodl: Doodl, canvas: HTMLCanvasElement) {
      doodl.select(["a"]);
      expect(press(target, "Delete")).toBe(true);
      expect(doodl.getShapes()).toHaveLength(0);
      expect(press(target, "z", { ctrlKey: true })).toBe(true);
      expect(doodl.getShapes()).toHaveLength(1);
      down(canvas, 200, 200);
      expect(press(target, "Escape")).toBe(true);
    }

    test("a plain focusable div (control)", () => {
      const wrapper = document.createElement("div");
      wrapper.tabIndex = 0;
      const { doodl, canvas } = setup(wrapper, (c) => wrapper.appendChild(c));
      check(wrapper, doodl, canvas);
    });

    test("a focusable light-DOM custom element", () => {
      const wrapper = document.createElement("my-board");
      wrapper.tabIndex = 0;
      const { doodl, canvas } = setup(wrapper, (c) => wrapper.appendChild(c));
      check(wrapper, doodl, canvas);
    });

    test("a custom element with the canvas in its closed shadow root", () => {
      const wrapper = document.createElement("closed-board");
      wrapper.tabIndex = 0;
      const { doodl, canvas } = setup(wrapper, (c) => {
        // the target a window listener sees is the host
        (closedRoots.get(wrapper) as ShadowRoot).appendChild(c);
      });
      check(wrapper, doodl, canvas);
    });

    test("a closed root with the canvas and an input side by side: keys typed in the input stay with it", () => {
      const wrapper = document.createElement("closed-board");
      wrapper.tabIndex = 0;
      let input!: HTMLInputElement;
      const { doodl, canvas } = setup(wrapper, (c) => {
        const root = closedRoots.get(wrapper) as ShadowRoot;
        input = document.createElement("input");
        root.append(c, input);
      });
      canvas.tabIndex = 0;
      const rest = () => doodl.getShapes();

      // focus in the input: the key reaches the window retargeted to the host
      input.focus();
      expect((closedRoots.get(wrapper) as ShadowRoot).activeElement).toBe(input);
      doodl.select(["a"]);
      for (const [key, init] of [
        ["Backspace", {}],
        ["Delete", {}],
        ["z", { ctrlKey: true }],
        ["Escape", {}],
      ] as const) {
        expect(press(input, key, init), `${key} in the input`).toBe(false);
      }
      expect(rest()).toHaveLength(1);
      expect(doodl.getSelectedIds()).toEqual(["a"]);

      // a gesture under way: Escape typed in the input is not the instance's
      down(canvas, 200, 200);
      expect(press(input, "Escape")).toBe(false);
      canvas.focus(); // still going: with focus on the canvas Escape cancels it
      expect(press(canvas, "Escape")).toBe(true);
      expect(rest()).toHaveLength(1);

      // focus on the canvas, then on the host itself: the keys work as before
      canvas.focus();
      expect(press(canvas, "Delete")).toBe(true);
      expect(rest()).toHaveLength(0);
      expect(press(canvas, "z", { ctrlKey: true })).toBe(true);
      expect(rest()).toHaveLength(1);

      (document.activeElement as HTMLElement | null)?.blur();
      input.blur();
      wrapper.focus();
      doodl.select(["a"]);
      expect(press(wrapper, "Delete")).toBe(true);
      expect(rest()).toHaveLength(0);
      expect(press(wrapper, "z", { ctrlKey: true })).toBe(true);
      down(canvas, 200, 200);
      expect(press(wrapper, "Escape")).toBe(true);
    });

    test("a custom element with the canvas in an open shadow root", () => {
      const wrapper = document.createElement("open-board");
      wrapper.tabIndex = 0;
      const { doodl, canvas } = setup(wrapper, (c) => wrapper.attachShadow({ mode: "open" }).appendChild(c));
      check(wrapper, doodl, canvas);
    });

    test("a custom element beside the canvas, not around it, is still the page's", () => {
      const { doodl } = create();
      doodl.addShape(rectShape(doodl));
      doodl.select(["a"]);
      const other = document.createElement("closed-board");
      other.tabIndex = 0;
      document.body.appendChild(other);
      expect(press(other, "Delete")).toBe(false);
      expect(doodl.getShapes()).toHaveLength(1);
    });
  });

  test("a canvas placed straight in the body: the rest of the page is not its container", () => {
    const canvas = document.createElement("canvas");
    canvas.getContext = (() => fakeContext()) as unknown as typeof canvas.getContext;
    document.body.appendChild(canvas);
    const doodl = new Doodl(canvas);
    instances.push(doodl);
    doodl.addShape(rectShape(doodl));
    doodl.select(["a"]);
    const link = document.createElement("a");
    link.href = "#y";
    document.body.appendChild(link);

    expect(press(link, "Delete")).toBe(false);
    expect(doodl.getShapes()).toHaveLength(1);
    expect(press(document.body, "Delete")).toBe(true);
    expect(doodl.getShapes()).toHaveLength(0);
  });

  test("an element in an open shadow root inside the container counts as inside it", () => {
    const { doodl, container } = create();
    doodl.addShape(rectShape(doodl));
    doodl.select(["a"]);
    const host = document.createElement("div");
    container.appendChild(host);
    const root = host.attachShadow({ mode: "open" });
    const btn = document.createElement("button");
    root.appendChild(btn);

    expect(press(btn, "Delete")).toBe(true);
    expect(doodl.getShapes()).toHaveLength(0);
  });
});

describe("keyboard: false", () => {
  test("attaches no keydown or keyup listener", () => {
    const add = vi.spyOn(window, "addEventListener");
    const { doodl } = create({ keyboard: false });
    const keyListeners = add.mock.calls.filter(([type]) => type === "keydown" || type === "keyup");
    add.mockRestore();
    expect(keyListeners).toHaveLength(0);

    doodl.addShape(rectShape(doodl));
    doodl.select(["a"]);
    expect(press(document.body, "Delete")).toBe(false);
    expect(press(document.body, "Escape")).toBe(false);
    expect(doodl.getShapes()).toHaveLength(1);
    // setReadOnly and destroy work without a driver
    doodl.setReadOnly(true);
    doodl.destroy();
  });

  test("the default attaches the listeners", () => {
    const add = vi.spyOn(window, "addEventListener");
    create();
    const keyListeners = add.mock.calls.filter(([type]) => type === "keydown" || type === "keyup");
    add.mockRestore();
    expect(keyListeners.length).toBe(2);
  });
});
