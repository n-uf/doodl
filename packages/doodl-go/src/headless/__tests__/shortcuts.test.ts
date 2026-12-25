// @vitest-environment jsdom
/** Property 4: a key is the studio's only where nobody else has a use for it, and Escape closes what was opened last. */
import { ANNOTATION_TOOL_DEFINITIONS } from "@n-uf/doodl-react";
import { createRect } from "@n-uf/doodl/shapes";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEscapeStack, resolveStudioKey, useStudioShortcuts, type EscapeLayer, type EscapeStack } from "../shortcuts";
import type { StudioPdfSlice } from "../types";
import { createPages, renderHook } from "./harness";
import { forAll } from "./random";

const TOOL_OF = new Map(ANNOTATION_TOOL_DEFINITIONS.flatMap(({ id, shortcut }) => (shortcut ? [[shortcut.toLowerCase(), id]] : [])));
const PAGE_OF: Record<string, number> = { ArrowLeft: 4, PageUp: 4, ArrowRight: 6, PageDown: 6, Home: 1, End: 9 };

/** A page with a studio in it, other things beside it, and in both of them what takes keys itself. */
function createScene(studioCount = 1) {
  document.body.innerHTML = `
    <main id="around"><button id="outside"></button><input id="outside-input">
      ${Array.from({ length: studioCount }, (_, i) => `<div id="studio${i}" tabindex="-1">
        <button id="button${i}"></button><canvas id="canvas${i}"></canvas>
        <input id="input${i}"><textarea id="area${i}"></textarea><div id="editable${i}" contenteditable="true"><b id="bold${i}"></b></div>
        <div role="tree"><div id="tree${i}" tabindex="0"></div></div><div role="toolbar"><button id="toolbar${i}"></button></div>
        <div id="host${i}"></div></div>`).join("")}
    </main>`;
  for (let i = 0; i < studioCount; i++) document.getElementById(`host${i}`)!.attachShadow({ mode: "open" }).innerHTML = `<input><button></button>`;
  return { find: (id: string): Element => (id.startsWith("shadow") ? document.getElementById(id.replace(/shadow-\w+?(\d)$/, "host$1"))!.shadowRoot!.querySelector(id.includes("input") ? "input" : "button")! : document.getElementById(id)!) };
}

function startStudio(at = 0, { pageCount = 9, viewMode = "single" as StudioPdfSlice["viewMode"], escapeStack = undefined as EscapeStack | undefined } = {}) {
  const doc = createPages(["1"]);
  doc.transact("Draw", (tx) => tx.add("1", createRect({ id: "a", x: 1, y: 1, width: 9, height: 9 })));
  const calls = { setTool: vi.fn(), undo: vi.fn(() => true), redo: vi.fn(() => true), goToPage: vi.fn(), setFindOpen: vi.fn() };
  const pdf = { status: "ready", page: 5, pageCount, viewMode, goToPage: calls.goToPage, setFindOpen: calls.setFindOpen } as unknown as StudioPdfSlice;
  const hook = renderHook(() => useStudioShortcuts({ controller: { doc, pdf, ...calls }, getRoot: () => document.getElementById(`studio${at}`), escapeStack }), {});
  const made = (): unknown[] => Object.entries(calls).flatMap(([name, call]) => (call.mock.calls as unknown[][]).map((args) => [name, ...args]));
  return { doc, hook, made, forget: () => Object.values(calls).forEach((call) => call.mockClear()) };
}

const press = (target: Element, init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, ...init });
  act(() => void target.dispatchEvent(event));
  return event;
};
const touch = (target: Element): void => void target.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));

afterEach(() => document.body.replaceChildren());

describe("Property 4a: whose key it is", () => {
  it("agrees with the table for every kind of key, place and state", () => {
    const seen = new Set<string>();
    const { find } = createScene();
    const studio = startStudio();
    forAll(4000, (random) => {
      const place = random.pick(["button0", "canvas0", "shadow-button0", "tree0", "toolbar0", "input0", "area0", "bold0", "shadow-input0", "outside", "outside-input", "body", "around"]);
      const target = place === "body" ? document.body : find(place);
      const wasPressed = random.chance(0.5);
      touch(find(wasPressed ? "canvas0" : "outside"));
      const hasSelection = random.chance(0.3);
      act(() => void studio.doc.select(hasSelection ? ["a"] : []));
      const key = random.pick([...TOOL_OF.keys(), "x", "z", "y", "f", "q", "1", "Enter", " ", ...Object.keys(PAGE_OF), ...Object.keys(PAGE_OF)]);
      const init = { key: random.chance(0.2) && key.length === 1 ? key.toUpperCase() : key, ctrlKey: random.chance(0.15), metaKey: random.chance(0.15), altKey: random.chance(0.1), shiftKey: random.chance(0.15), repeat: random.chance(0.15), isComposing: random.chance(0.1) };
      const isUsed = random.chance(0.1);
      const use = (event: Event): void => event.preventDefault();
      if (isUsed) target.addEventListener("keydown", use, { once: true });
      studio.forget();
      const event = press(target, init);

      const isField = /input|area|bold/.test(place);
      const isInside = place.endsWith("0");
      const isOurs = isInside || (wasPressed && (place === "body" || place === "around"));
      const isCommand = init.ctrlKey || init.metaKey;
      let expected: unknown[] = [];
      if (isOurs && !isField && !isUsed && !init.isComposing && !init.altKey) {
        if (isCommand) {
          if (key === "z") expected = [[init.shiftKey ? "redo" : "undo"]];
          else if (key === "y" && !init.shiftKey) expected = [["redo"]];
          else if (key === "f" && !init.shiftKey && !init.repeat) expected = [["setFindOpen", true]];
        } else if (TOOL_OF.has(key)) {
          if (!init.repeat && place !== "tree0") expected = [["setTool", TOOL_OF.get(key)]];
        } else if (key in PAGE_OF && !hasSelection && !init.shiftKey && place !== "tree0" && place !== "toolbar0") expected = [["goToPage", PAGE_OF[key]]];
      }
      expect(studio.made(), JSON.stringify({ place, wasPressed, hasSelection, isUsed, ...init })).toEqual(expected);
      if (expected.length) seen.add(String((expected[0] as unknown[])[0]));
      // A key that did nothing is still the page's. (An arrow key that moves the selection is the drawing's.)
      if (!isUsed && !(hasSelection && key.startsWith("Arrow"))) expect(event.defaultPrevented).toBe(expected.length > 0);
    });
    expect([...seen].sort()).toEqual(["goToPage", "redo", "setFindOpen", "setTool", "undo"]);
    studio.hook.unmount();
    press(find("canvas0"), { key: "r" });
  }, 30_000);

  it("is the studio's that was pressed last, of two on a page, and nobody's before that", () => {
    const { find } = createScene(2);
    const [first, second] = [startStudio(0), startStudio(1)];
    press(document.body, { key: "r" });
    expect([first.made(), second.made()]).toEqual([[], []]);
    touch(find("canvas1"));
    press(document.body, { key: "r" });
    expect([first.made(), second.made()]).toEqual([[], [["setTool", "rect"]]]);
    touch(find("outside"));
    press(document.body, { key: "r" });
    expect(second.made()).toHaveLength(1);
    first.hook.unmount();
    second.hook.unmount();
  });

  it("turns no page past the ends, and none where all pages scroll", () => {
    const { find } = createScene();
    const last = startStudio(0, { pageCount: 5 });
    expect(press(find("canvas0"), { key: "ArrowRight" }).defaultPrevented).toBe(false);
    expect(last.made()).toEqual([]);
    last.hook.unmount();
    const scroll = startStudio(0, { viewMode: "scroll" });
    press(find("canvas0"), { key: "End" });
    expect(scroll.made()).toEqual([]);
    scroll.hook.unmount();
  });

  it("knows a tool by the place of its key on another alphabet", () => {
    const { find } = createScene();
    let command = null as unknown;
    find("canvas0").addEventListener("keydown", (event) => (command = resolveStudioKey(event as KeyboardEvent)));
    press(find("canvas0"), { key: "к", code: "KeyR" });
    expect(command).toEqual({ type: "tool", tool: "rect" });
  });
});

describe("Property 4b: Escape", () => {
  const LAYERS: readonly EscapeLayer[] = ["popover", "findBar", "overlayMarginsSheet", "activeGesture", "selection"];

  it("closes by layer, and in a layer what came last, one at a time", () => {
    forAll(300, (random) => {
      const stack = createEscapeStack();
      const closed: number[] = [];
      let open: { readonly id: number; readonly layer: EscapeLayer; readonly isIdle: boolean; readonly end: () => void }[] = [];
      for (let id = 0; id < 40; id++) {
        const turn = random.int(0, 3);
        if (turn < 2) {
          const layer = random.pick(LAYERS);
          const isIdle = random.chance(0.15);
          const end = stack.push(layer, () => {
            if (isIdle) return false;
            closed.push(id);
            end();
          });
          open.push({ id, layer, isIdle, end });
        } else if (turn === 2 && open.length) {
          const gone = random.pick(open);
          gone.end();
          open = open.filter((one) => one !== gone);
        } else {
          const [top] = open.filter(({ isIdle }) => !isIdle).sort((a, b) => LAYERS.indexOf(a.layer) - LAYERS.indexOf(b.layer) || b.id - a.id);
          const count = closed.length;
          expect(stack.run()).toBe(top !== undefined);
          expect(closed.slice(count)).toEqual(top ? [top.id] : []);
          open = open.filter((one) => one !== top);
        }
      }
    });
  });

  it("goes from what lies over the page to the gesture, the selection, and then to the host", () => {
    const { find } = createScene();
    const escapeStack = createEscapeStack();
    const studio = startStudio(0, { escapeStack });
    const log: string[] = [];
    const open = (layer: EscapeLayer): void => {
      const end = escapeStack.push(layer, () => {
        log.push(layer);
        end();
      });
    };
    (["overlayMarginsSheet", "findBar", "popover"] as const).forEach(open);
    studio.doc.beginGesture({ pageId: "1", cancel: () => log.push("gesture") });
    act(() => void studio.doc.select(["a"]));
    const canvas = find("canvas0");
    // In a field it closes what the field is in, and never the drawing's own
    expect(press(find("input0"), { key: "Escape" }).defaultPrevented).toBe(true);
    // Held down, or as a part of what is being typed, it is nothing
    press(canvas, { key: "Escape", repeat: true });
    press(canvas, { key: "Escape", isComposing: true });
    press(find("outside"), { key: "Escape" });
    expect(log).toEqual(["popover"]);
    press(canvas, { key: "Escape" });
    press(canvas, { key: "Escape" });
    expect(press(find("input0"), { key: "Escape" }).defaultPrevented).toBe(false);
    press(canvas, { key: "Escape" });
    expect(log).toEqual(["popover", "findBar", "overlayMarginsSheet", "gesture"]);
    expect(studio.doc.getSelection().ids).toEqual(["a"]);
    expect(press(canvas, { key: "Escape" }).defaultPrevented).toBe(true);
    expect(studio.doc.getSelection().ids).toEqual([]);
    expect(press(canvas, { key: "Escape" }).defaultPrevented).toBe(false);
    studio.hook.unmount();
  });
});
