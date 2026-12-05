/**
 * The core's keyboard driver never swallows keys aimed at the host page (real
 * Chromium, real key events and real pointer events through CDP).
 *
 * - With a draw session open but no gesture under way, Escape on a site link,
 *   a role=textbox element, an input inside a closed shadow root or a button
 *   in a site `<dialog>` is not prevented, so the site's own dialog closes.
 * - While a gesture is under way (the pointer is down) Escape cancels it and
 *   is prevented wherever focus is, a toolbar button outside the canvas's
 *   container included, unless the focused element is editable.
 * - Delete, Backspace and Ctrl+Z stay with the page for host elements even
 *   mid-gesture.
 *
 * `defaultPrevented` is read by a window listener added after the instance's,
 * so every listener has run by then.
 */

import { cdp, userEvent } from "@vitest/browser/context";
import { createDoodl, registerBuiltinShapes, type DrawShape } from "@n-uf/doodl";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";

registerBuiltinShapes();

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

class ClosedField extends HTMLElement {
  readonly inner: HTMLInputElement;
  constructor() {
    super();
    this.inner = document.createElement("input");
    this.attachShadow({ mode: "closed" }).appendChild(this.inner);
  }
}
if (!customElements.get("closed-field")) customElements.define("closed-field", ClosedField);

let host: HTMLDivElement;
let page: HTMLDivElement;
let root: Root;
let seen: { key: string; target: string; prevented: boolean }[];
let listener: (e: KeyboardEvent) => void;
const doodlRef = React.createRef<DoodlRef>();

beforeEach(async () => {
  host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0;width:400px;height:300px";
  page = document.createElement("div");
  page.style.cssText = "position:absolute;left:0;top:320px";
  document.body.append(host, page);
  root = createRoot(host);
  flushSync(() => root.render(<Doodl ref={doodlRef} width={300} height={200} initialTool="rect" />));
  await nextFrames(4);

  // added after the instance's window listener: reads the final state
  seen = [];
  listener = (e) =>
    void seen.push({
      key: e.key,
      target: (e.composedPath()[0] as Element | undefined)?.tagName ?? "?",
      prevented: e.defaultPrevented,
    });
  window.addEventListener("keydown", listener);
});

afterEach(() => {
  window.removeEventListener("keydown", listener);
  root.unmount();
  host.remove();
  page.remove();
});

const canvas = (): HTMLCanvasElement => host.querySelector("canvas")!;

/** Press a key with real focus on `el`; whether the page's key was prevented. */
async function pressOn(el: HTMLElement, key: string): Promise<boolean> {
  el.focus();
  expect(document.activeElement === el || el.matches(":focus"), `focus on ${el.tagName}`).toBe(true);
  seen.length = 0;
  await userEvent.keyboard(`{${key}}`);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const hit = seen.find((s) => s.key === key);
  expect(hit, `${key} reached the window`).toBeDefined();
  return hit!.prevented;
}

// Real pointer input (Chromium's input pipeline), at canvas coordinates.
const session = cdp();
function toViewport(x: number, y: number): { x: number; y: number } {
  const r = canvas().getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const k = frame ? frame.width / window.innerWidth : 1;
  return { x: (frame?.left ?? 0) + (r.left + x) * k, y: (frame?.top ?? 0) + (r.top + y) * k };
}
async function mouse(type: "mouseMoved" | "mousePressed" | "mouseReleased", x: number, y: number): Promise<void> {
  const p = toViewport(x, y);
  await session.send("Input.dispatchMouseEvent", {
    type,
    x: p.x,
    y: p.y,
    ...(type === "mouseMoved" ? null : { button: "left", clickCount: 1 }),
    buttons: type === "mouseReleased" ? 0 : 1,
  });
}

/** Press the pointer on the canvas and drag a little; leave the button down. */
async function startGesture(): Promise<void> {
  await mouse("mouseMoved", 20, 20);
  await mouse("mousePressed", 20, 20);
  await mouse("mouseMoved", 90, 70);
  await nextFrames(2);
}
async function endGesture(): Promise<void> {
  await mouse("mouseReleased", 90, 70);
  await nextFrames(2);
}

const shapes = (): DrawShape[] => doodlRef.current!.doodl!.getShapes();

function hostElements() {
  const link = document.createElement("a");
  link.href = "#site";
  link.textContent = "site link";
  const button = document.createElement("button");
  button.textContent = "toolbar tool";
  const textbox = document.createElement("div");
  textbox.setAttribute("role", "textbox");
  textbox.tabIndex = 0;
  const input = document.createElement("input");
  const closed = document.createElement("closed-field") as ClosedField;
  const dialog = document.createElement("dialog");
  const dialogButton = document.createElement("button");
  dialogButton.textContent = "close";
  dialog.appendChild(dialogButton);
  page.append(link, button, textbox, input, closed, dialog);
  dialog.show();
  return { link, button, textbox, input, closed, dialogButton };
}

describe("a draw session with no gesture under way: keys aimed at the host page", () => {
  it("Escape, Delete and Backspace on a link, a role=textbox element, a closed-shadow input, a button and a site dialog's button are not prevented", async () => {
    const h = hostElements();
    const targets: [string, HTMLElement][] = [
      ["link", h.link],
      ["button", h.button],
      ["role=textbox", h.textbox],
      ["closed-shadow input", h.closed.inner],
      ["dialog button", h.dialogButton],
    ];
    for (const [name, el] of targets) {
      for (const key of ["Escape", "Delete", "Backspace"]) {
        expect(await pressOn(el, key), `${key} on ${name}`).toBe(false);
      }
    }
  });

  it("Escape on the page with nothing to cancel is not prevented", async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    seen.length = 0;
    await userEvent.keyboard("{Escape}");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen.find((s) => s.key === "Escape")?.prevented).toBe(false);
  });
});

describe("a gesture under way", () => {
  it("Escape with a button outside the container focused cancels it and is prevented", async () => {
    const h = hostElements();
    await startGesture();
    // a real press on the canvas may move focus; put it back on the toolbar button
    expect(await pressOn(h.button, "Escape")).toBe(true);

    await endGesture();
    expect(shapes()).toHaveLength(0);
    // and the cancel was one-off: with nothing under way Escape is the page's again
    expect(await pressOn(h.button, "Escape")).toBe(false);
  });

  it("Escape with a link or a site dialog's button focused cancels it too", async () => {
    const h = hostElements();
    await startGesture();
    expect(await pressOn(h.link, "Escape")).toBe(true);
    await endGesture();
    expect(shapes()).toHaveLength(0);

    await startGesture();
    expect(await pressOn(h.dialogButton, "Escape")).toBe(true);
    await endGesture();
    expect(shapes()).toHaveLength(0);
  });

  it("Escape with focus on the page (body) cancels it and is prevented", async () => {
    await startGesture();
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);

    seen.length = 0;
    await userEvent.keyboard("{Escape}");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen.find((s) => s.key === "Escape")?.prevented).toBe(true);

    await endGesture();
    expect(shapes()).toHaveLength(0);
  });

  it("Escape on the canvas cancels it and is prevented", async () => {
    canvas().tabIndex = 0;
    await startGesture();
    expect(await pressOn(canvas(), "Escape")).toBe(true);
    await endGesture();
    expect(shapes()).toHaveLength(0);
  });

  it("Escape with an editable element focused is not prevented and does not cancel it", async () => {
    const h = hostElements();
    for (const [name, el] of [
      ["input", h.input],
      ["role=textbox", h.textbox],
      ["closed-shadow input", h.closed.inner],
    ] as [string, HTMLElement][]) {
      await startGesture();
      expect(await pressOn(el, "Escape"), `Escape on ${name}`).toBe(false);
      await endGesture();
      // the gesture went on and ended as a rect
      expect(shapes(), name).toHaveLength(1);
      doodlRef.current!.doodl!.setShapes([]);
    }
  });

  it("Delete and Backspace aimed at a host element stay with the page, gesture or not", async () => {
    const h = hostElements();
    await startGesture();
    expect(await pressOn(h.button, "Delete")).toBe(false);
    expect(await pressOn(h.link, "Backspace")).toBe(false);
    await endGesture();
    expect(shapes()).toHaveLength(1);
  });
});

describe("a closed web component with the canvas and an input in the same root", () => {
  it("Backspace, Delete and Ctrl+Z typed in the input edit the input and leave the drawing alone", async () => {
    let root!: ShadowRoot;
    class Board extends HTMLElement {
      constructor() {
        super();
        root = this.attachShadow({ mode: "closed" });
      }
    }
    if (!customElements.get("key-guard-board")) customElements.define("key-guard-board", Board);
    const board = document.createElement("key-guard-board");
    page.appendChild(board);
    const canvas2 = document.createElement("canvas");
    canvas2.tabIndex = 0;
    const input = document.createElement("input");
    input.value = "abc";
    root.append(canvas2, input);
    const d = createDoodl(canvas2);
    // this instance's window listener came after the shared one: read the
    // final state with one added after it
    const late: { key: string; prevented: boolean }[] = [];
    const onLate = (e: KeyboardEvent): void => void late.push({ key: e.key, prevented: e.defaultPrevented });
    window.addEventListener("keydown", onLate);
    try {
      d.addShape({ id: "r", type: "rect", x: 10, y: 10, width: 40, height: 40, style: d.getStyle() } as never);
      d.select(["r"]);

      input.focus();
      input.setSelectionRange(3, 3);
      // the input really has focus (the closed root is reachable here), so the
      // keys below are typed in it
      expect(root.activeElement).toBe(input);
      // the keydowns that reach the input itself, with defaultPrevented read
      // after every listener has run
      const atInput: KeyboardEvent[] = [];
      const onInput = (e: KeyboardEvent): void => void atInput.push(e);
      input.addEventListener("keydown", onInput);
      late.length = 0;

      await userEvent.keyboard("{Backspace}");
      await new Promise((resolve) => setTimeout(resolve, 0));
      // Read right after the Backspace, before Ctrl+Z below: the browser's own
      // undo (CI's Chromium applies it, the cached local one does not) would put
      // "abc" back and make this depend on the build.
      expect(input.value).toBe("ab");

      await userEvent.keyboard("{Delete}");
      await userEvent.keyboard("{Control>}z{/Control}");
      await userEvent.keyboard("{Escape}");
      await new Promise((resolve) => setTimeout(resolve, 0));
      input.removeEventListener("keydown", onInput);
      expect(atInput.map((e) => e.key)).toEqual(["Backspace", "Delete", "Control", "z", "Escape"]);
      expect(atInput.every((e) => !e.defaultPrevented)).toBe(true);
      expect(late.map((s) => s.key)).toEqual(["Backspace", "Delete", "Control", "z", "Escape"]);
      expect(late.every((s) => !s.prevented)).toBe(true);
      expect(d.getShapes()).toHaveLength(1);
      expect(d.getSelectedIds()).toEqual(["r"]);

      // with focus on the canvas the same key is the instance's
      canvas2.focus();
      late.length = 0;
      await userEvent.keyboard("{Delete}");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(late.find((s) => s.key === "Delete")?.prevented).toBe(true);
      expect(d.getShapes()).toHaveLength(0);
    } finally {
      window.removeEventListener("keydown", onLate);
      d.destroy();
    }
  });
});

describe("<Doodl keyboard={false}>", () => {
  it("attaches no key handling: Escape, Delete and Ctrl+Z are never prevented, even on the page", async () => {
    flushSync(() =>
      root.render(<Doodl key="no-keyboard" ref={doodlRef} width={300} height={200} initialTool="rect" keyboard={false} />)
    );
    await nextFrames(4);

    await startGesture();
    (document.activeElement as HTMLElement | null)?.blur();
    seen.length = 0;
    await userEvent.keyboard("{Escape}");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen.find((s) => s.key === "Escape")?.prevented).toBe(false);
    await endGesture();
    // the gesture was not cancelled
    expect(shapes()).toHaveLength(1);

    doodlRef.current!.doodl!.select([shapes()[0]!.id]);
    seen.length = 0;
    await userEvent.keyboard("{Delete}");
    await userEvent.keyboard("{Control>}z{/Control}");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => !s.prevented)).toBe(true);
    expect(shapes()).toHaveLength(1);
  });
});
