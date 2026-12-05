/**
 * The Text tool's editor opens on a tap, not at the start of a swipe, on
 * `<Doodl>` and on `PageAnnotationLayer` (real Chromium, real touch input).
 *
 * For touch and pen the editor opens on the click the browser sends after a
 * tap, at the pointerdown point, when the pointer moved 8 px or less;
 * `pointercancel` (the browser taking a scrolling touch) drops the press; the
 * editor takes focus in that click, so a phone's keyboard opens on a tap and
 * not while the page is scrolled. A press the browser sends no click for (a
 * long press, a touch that stops a scrolling page) opens nothing. The mouse
 * opens it on pointerdown, as before.
 *
 * The touches are CDP `Input.dispatchTouchEvent`s with touch emulation on, so
 * the pointer events are the browser's own (`pointerType` "touch").
 */

/// <reference types="@vitest/browser/providers/playwright" />

import { cdp, userEvent } from "@vitest/browser/context";
import {
  registerBuiltinShapes,
  type DrawShape,
  type TextShape,
} from "@n-uf/doodl";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";
import { PageAnnotationLayer } from "../page-annotation-layer";

registerBuiltinShapes();

const W = 600;
const H = 400;

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px`;
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

const editors = (): HTMLElement[] =>
  Array.from(host.querySelectorAll<HTMLElement>("[contenteditable]"));
const overlay = (): HTMLElement => {
  const o = host.querySelector<HTMLElement>("div[style*='z-index: 15']");
  if (!o) throw new Error("no text tool overlay");
  return o;
};

// ---------------------------------------------------------------------------
// Touch input
// ---------------------------------------------------------------------------

type Cdp = ReturnType<typeof cdp>;
let session: Cdp;

beforeAll(async () => {
  session = cdp();
  await session.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 1,
  });
});
afterAll(async () => {
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
});

/** Overlay-relative (x, y) to the main frame's viewport (the test runs in an iframe) */
function toViewport(x: number, y: number): { x: number; y: number } {
  const r = overlay().getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const k = frame ? frame.width / window.innerWidth : 1;
  return {
    x: (frame?.left ?? 0) + (r.left + x) * k,
    y: (frame?.top ?? 0) + (r.top + y) * k,
  };
}

const touch = (
  type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
  at?: { x: number; y: number }
): Promise<unknown> =>
  session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" || type === "touchCancel" || !at
      ? []
      : [{ x: at.x, y: at.y, id: 1 }],
  });

/** The click a browser sends after a tap, at a viewport point */
const clickAt = (clientX: number, clientY: number): MouseEvent =>
  new MouseEvent("click", { bubbles: true, clientX, clientY });

/** A finger down at (x, y), then moves by (dx, dy) steps, then up (or cancelled) */
async function finger(
  x: number,
  y: number,
  moves: { dx: number; dy: number }[],
  end: "touchEnd" | "touchCancel" = "touchEnd"
): Promise<void> {
  let p = toViewport(x, y);
  await touch("touchStart", p);
  for (const m of moves) {
    p = { x: p.x + m.dx, y: p.y + m.dy };
    await touch("touchMove", p);
  }
  await touch(end);
  await nextFrames(3);
}

// ---------------------------------------------------------------------------
// The hosts
// ---------------------------------------------------------------------------

interface Host {
  name: string;
  mount: () => Promise<void>;
  texts: () => TextShape[];
}

const doodlRef = React.createRef<DoodlRef>();
const layerSeen = { shapes: [] as DrawShape[] };

function LayerHarness(): React.ReactElement {
  const [shapes, setShapes] = useState<DrawShape[]>([]);
  layerSeen.shapes = shapes;
  return (
    <div style={{ position: "relative", width: W, height: H }}>
      <PageAnnotationLayer
        pageWidth={W}
        pageHeight={H}
        scale={1}
        tool="text"
        textStyle={{ fontFamily: "monospace", fontSize: 20 }}
        shapes={shapes}
        onShapesChange={setShapes}
      />
    </div>
  );
}

const textsOf = (shapes: DrawShape[]): TextShape[] =>
  shapes.filter((s): s is TextShape => s.type === "text");

const hosts: Host[] = [
  {
    name: "<Doodl>",
    mount: async () => {
      flushSync(() =>
        root.render(
          <Doodl
            ref={doodlRef}
            width={W}
            height={H}
            initialTool="text"
            textStyle={{ fontFamily: "monospace", fontSize: 20 }}
          />
        )
      );
      await nextFrames(4);
    },
    texts: () => textsOf(doodlRef.current?.doodl?.getShapes() ?? []),
  },
  {
    name: "PageAnnotationLayer",
    mount: async () => {
      layerSeen.shapes = [];
      flushSync(() => root.render(<LayerHarness />));
      await nextFrames(4);
    },
    texts: () => textsOf(layerSeen.shapes),
  },
];

describe.each(hosts)("Text tool on touch: $name", (h) => {
  beforeEach(async () => {
    await h.mount();
  });

  it("a swipe (6 moves of 20 px) opens no editor and takes no focus", async () => {
    await finger(
      100,
      100,
      Array.from({ length: 6 }, () => ({ dx: 0, dy: 20 }))
    );
    expect(editors()).toHaveLength(0);
    expect(document.activeElement?.hasAttribute("contenteditable")).toBe(false);
    expect(h.texts()).toHaveLength(0);
  });

  it("a tap opens one editor with focus, at the tap point", async () => {
    await finger(140, 90, []);
    expect(editors()).toHaveLength(1);
    const ed = editors()[0]!;
    expect(document.activeElement).toBe(ed);
    // (the overlay is gone while the editor is open; it fills the host)
    const o = host.getBoundingClientRect();
    const r = ed.getBoundingClientRect();
    // the editor's box starts at the point (a 4 px padding is offset by its margin)
    expect(Math.abs(r.left - (o.left + 140))).toBeLessThanOrEqual(4);
    expect(Math.abs(r.top - (o.top + 90))).toBeLessThanOrEqual(4);

    await userEvent.keyboard("tapped");
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    const [t] = h.texts();
    expect(h.texts()).toHaveLength(1);
    expect(t!.text).toBe("tapped");
    expect(t!.x).toBeCloseTo(140, 0);
    expect(t!.y).toBeCloseTo(90, 0);
  });

  it("a press that moves 5 px still opens the editor, at the pointerdown point", async () => {
    await finger(200, 120, [
      { dx: 3, dy: 0 },
      { dx: 0, dy: 4 },
    ]);
    expect(editors()).toHaveLength(1);
    expect(document.activeElement).toBe(editors()[0]);
    await userEvent.keyboard("small move");
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    const [t] = h.texts();
    expect(t!.x).toBeCloseTo(200, 0);
    expect(t!.y).toBeCloseTo(120, 0);
  });

  it("a real pen (CDP) opens the editor on its click, not on press, and not after a drag", async () => {
    const pen = (
      type: "mouseMoved" | "mousePressed" | "mouseReleased",
      x: number,
      y: number
    ): Promise<unknown> => {
      const p = toViewport(x, y);
      return session.send("Input.dispatchMouseEvent", {
        type,
        x: p.x,
        y: p.y,
        pointerType: "pen",
        ...(type === "mouseMoved" ? null : { button: "left", clickCount: 1 }),
        buttons: type === "mousePressed" ? 1 : 0,
      });
    };
    // a 30 px drag
    await pen("mouseMoved", 50, 50);
    await pen("mousePressed", 50, 50);
    await nextFrames(2);
    expect(editors()).toHaveLength(0);
    await pen("mouseReleased", 80, 50);
    await nextFrames(3);
    expect(editors()).toHaveLength(0);
    // a tap
    await pen("mouseMoved", 140, 120);
    await pen("mousePressed", 140, 120);
    await nextFrames(2);
    expect(editors()).toHaveLength(0);
    await pen("mouseReleased", 140, 120);
    await nextFrames(3);
    expect(editors()).toHaveLength(1);
    expect(document.activeElement).toBe(editors()[0]);
  });

  it("a touch the browser cancels opens nothing", async () => {
    await finger(100, 100, [{ dx: 0, dy: 3 }], "touchCancel");
    expect(editors()).toHaveLength(0);
    // and the next tap is a fresh press
    await finger(110, 110, []);
    expect(editors()).toHaveLength(1);
  });

  it("a pointercancel opens nothing, and the pointerup after it does not either", async () => {
    const o = overlay();
    const ev = (type: string): PointerEvent =>
      new PointerEvent(type, {
        bubbles: true,
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
        clientX: 50,
        clientY: 50,
      });
    o.dispatchEvent(ev("pointerdown"));
    o.dispatchEvent(ev("pointercancel"));
    o.dispatchEvent(ev("pointerup"));
    o.dispatchEvent(clickAt(50, 50));
    await nextFrames(2);
    expect(editors()).toHaveLength(0);
  });

  it("a press that lifted with no click (a touch that stops a scroll) opens nothing, and does not spoil the next tap", async () => {
    const o = overlay();
    const r = o.getBoundingClientRect();
    const ev = (type: string, id: number, x = 60): PointerEvent =>
      new PointerEvent(type, {
        bubbles: true,
        pointerId: id,
        pointerType: "touch",
        isPrimary: true,
        clientX: r.left + x,
        clientY: r.top + 60,
      });
    o.dispatchEvent(ev("pointerdown", 3));
    o.dispatchEvent(ev("pointerup", 3));
    await nextFrames(2);
    expect(editors()).toHaveLength(0);
    // the next press replaces the stale one, and its click opens at its own point
    o.dispatchEvent(ev("pointerdown", 4, 160));
    o.dispatchEvent(ev("pointerup", 4, 160));
    o.dispatchEvent(clickAt(r.left + 160, r.top + 60));
    await nextFrames(2);
    expect(editors()).toHaveLength(1);
    await userEvent.keyboard("second");
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    expect(h.texts().map((t) => [t.text, Math.round(t.x)])).toStrictEqual([
      ["second", 160],
    ]);
  });

  it("a pen is held to the same rule as a touch", async () => {
    const o = overlay();
    const r = o.getBoundingClientRect();
    const ev = (type: string, dx = 0): PointerEvent =>
      new PointerEvent(type, {
        bubbles: true,
        pointerId: 9,
        pointerType: "pen",
        isPrimary: true,
        clientX: r.left + 80 + dx,
        clientY: r.top + 60,
      });
    o.dispatchEvent(ev("pointerdown"));
    await nextFrames(2);
    expect(editors()).toHaveLength(0);
    o.dispatchEvent(ev("pointerup", 30));
    o.dispatchEvent(clickAt(r.left + 110, r.top + 60));
    await nextFrames(2);
    expect(editors()).toHaveLength(0);

    o.dispatchEvent(ev("pointerdown"));
    o.dispatchEvent(ev("pointerup", 2));
    await nextFrames(2);
    // lifted, but the click makes it a tap
    expect(editors()).toHaveLength(0);
    o.dispatchEvent(clickAt(r.left + 82, r.top + 60));
    await nextFrames(2);
    expect(editors()).toHaveLength(1);
  });

  it("a second finger drops the press (a pinch is not a tap)", async () => {
    const o = overlay();
    const r = o.getBoundingClientRect();
    const ev = (type: string, id: number): PointerEvent =>
      new PointerEvent(type, {
        bubbles: true,
        pointerId: id,
        pointerType: "touch",
        isPrimary: id === 1,
        clientX: r.left + 100 + id * 10,
        clientY: r.top + 100,
      });
    o.dispatchEvent(ev("pointerdown", 1));
    o.dispatchEvent(ev("pointerdown", 2));
    o.dispatchEvent(ev("pointerup", 2));
    o.dispatchEvent(ev("pointerup", 1));
    o.dispatchEvent(clickAt(r.left + 110, r.top + 100));
    await nextFrames(2);
    expect(editors()).toHaveLength(0);
  });

  it("the mouse still opens the editor on pointerdown, with focus", async () => {
    const o = overlay();
    const r = o.getBoundingClientRect();
    o.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 1,
        pointerType: "mouse",
        clientX: r.left + 70,
        clientY: r.top + 50,
      })
    );
    // no pointerup yet
    await nextFrames(2);
    expect(editors()).toHaveLength(1);
    expect(document.activeElement).toBe(editors()[0]);
  });

  it("a mouse click opens it, types and commits at the click point", async () => {
    await userEvent.click(overlay(), { position: { x: 120, y: 80 } });
    await nextFrames(2);
    expect(editors()).toHaveLength(1);
    expect(document.activeElement).toBe(editors()[0]);
    await userEvent.keyboard("clicked");
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    const [t] = h.texts();
    expect(h.texts()).toHaveLength(1);
    expect(t!.text).toBe("clicked");
    expect(t!.x).toBeCloseTo(120, 0);
    expect(t!.y).toBeCloseTo(80, 0);
  });
});

// ---------------------------------------------------------------------------
// A swipe over the overlay scrolls the page
// ---------------------------------------------------------------------------

describe.each(hosts)("Text tool on touch, in a scrolling page: $name", (h) => {
  let scroller: HTMLDivElement;
  const cancels: string[] = [];
  const onCancel = (e: Event): void => {
    cancels.push((e as PointerEvent).pointerType);
  };

  beforeEach(async () => {
    // The page scrolls: the component sits in an `overflow: auto` box
    root.unmount();
    scroller = document.createElement("div");
    scroller.style.cssText = `width:${W}px;height:300px;overflow:auto`;
    const inner = document.createElement("div");
    inner.style.cssText = `width:${W}px;height:1600px`;
    scroller.appendChild(inner);
    host.appendChild(scroller);
    root = createRoot(inner);
    cancels.length = 0;
    document.addEventListener("pointercancel", onCancel, true);
    await h.mount();
  });
  afterEach(() => {
    document.removeEventListener("pointercancel", onCancel, true);
  });

  it("a swipe scrolls the page, the browser cancels the pointer, and no editor opens", async () => {
    let p = toViewport(100, 250);
    await touch("touchStart", p);
    for (let i = 0; i < 8; i++) {
      p = { x: p.x, y: p.y - 20 };
      await touch("touchMove", p);
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    await touch("touchEnd");
    await nextFrames(6);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(cancels).toContain("touch");
    expect(editors()).toHaveLength(0);
    expect(document.activeElement?.hasAttribute("contenteditable")).toBe(false);
    expect(h.texts()).toHaveLength(0);
  });

  it("a tap in the same page opens the editor and does not scroll it", async () => {
    await finger(150, 120, []);
    expect(scroller.scrollTop).toBe(0);
    expect(editors()).toHaveLength(1);
    expect(document.activeElement).toBe(editors()[0]);
  });
});
