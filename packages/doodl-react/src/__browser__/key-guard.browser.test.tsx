/**
 * The core's keyboard driver never swallows keys aimed at the host page (real
 * Chromium, real key events). During a draw session Escape on a site link, a
 * role=textbox element, an input inside a closed shadow root or a button in a
 * site `<dialog>` is not prevented, so the site's own dialog still closes. On
 * the canvas mid-gesture, and with focus on the page (body), Escape cancels
 * the gesture and is prevented.
 *
 * `defaultPrevented` is read by a window listener added after the instance's,
 * so every listener has run by then.
 */

import { userEvent } from "@vitest/browser/context";
import { registerBuiltinShapes, type DrawShape } from "@n-uf/doodl";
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
  expect(el.matches(":focus") || document.activeElement === el, `focus on ${el.tagName}`).toBe(true);
  seen.length = 0;
  await userEvent.keyboard(`{${key}}`);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const hit = seen.find((s) => s.key === key);
  expect(hit, `${key} reached the window`).toBeDefined();
  return hit!.prevented;
}

/** Start a rect gesture on the canvas and leave the pointer down. */
function startGesture(): void {
  const rect = canvas().getBoundingClientRect();
  canvas().dispatchEvent(
    new MouseEvent("mousedown", { clientX: rect.left + 20, clientY: rect.top + 20, bubbles: true })
  );
  window.dispatchEvent(new MouseEvent("mousemove", { clientX: rect.left + 90, clientY: rect.top + 70 }));
}

const shapes = (): DrawShape[] => doodlRef.current!.doodl!.getShapes();

describe("keys aimed at the host page during a draw session", () => {
  it("Escape on a link, a role=textbox element, a closed-shadow input and a site dialog's button is not prevented", async () => {
    const link = document.createElement("a");
    link.href = "#site";
    link.textContent = "site link";
    const textbox = document.createElement("div");
    textbox.setAttribute("role", "textbox");
    textbox.tabIndex = 0;
    const closed = document.createElement("closed-field") as ClosedField;
    const dialog = document.createElement("dialog");
    const dialogButton = document.createElement("button");
    dialogButton.textContent = "close";
    dialog.appendChild(dialogButton);
    page.append(link, textbox, closed, dialog);
    dialog.show();

    startGesture(); // a draw session is under way

    expect(await pressOn(link, "Escape")).toBe(false);
    expect(await pressOn(textbox, "Escape")).toBe(false);
    expect(await pressOn(closed.inner, "Escape")).toBe(false);
    expect(await pressOn(dialogButton, "Escape")).toBe(false);

    // and the other keys of the instance stay with the page too
    expect(await pressOn(link, "Delete")).toBe(false);
    expect(await pressOn(dialogButton, "Backspace")).toBe(false);
  });

  it("Escape mid-gesture with focus on the page is prevented and cancels the gesture", async () => {
    startGesture();
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);

    seen.length = 0;
    await userEvent.keyboard("{Escape}");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen.find((s) => s.key === "Escape")?.prevented).toBe(true);

    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 100, clientY: 100 }));
    await nextFrames(2);
    expect(shapes()).toHaveLength(0);
  });

  it("Escape on the canvas mid-gesture is prevented", async () => {
    canvas().tabIndex = 0;
    startGesture();
    expect(await pressOn(canvas(), "Escape")).toBe(true);
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 100, clientY: 100 }));
    await nextFrames(2);
    expect(shapes()).toHaveLength(0);
  });

  it("Escape on the page with nothing to cancel is not prevented", async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    seen.length = 0;
    await userEvent.keyboard("{Escape}");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen.find((s) => s.key === "Escape")?.prevented).toBe(false);
  });
});
