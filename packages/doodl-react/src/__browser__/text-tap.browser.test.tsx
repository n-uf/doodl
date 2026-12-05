/**
 * The Text tool's editor opens on a tap, not at the start of a swipe, on
 * `<Doodl>` and on `PageAnnotationLayer` (real Chromium, real touch input).
 *
 * For touch and pen the editor opens on pointerup, at the pointerdown point,
 * when the pointer moved 8 px or less; `pointercancel` (the browser taking a
 * scrolling touch) drops the press; the editor takes focus on that pointerup,
 * so a phone's keyboard opens on a tap and not while the page is scrolled.
 * The mouse opens it on pointerdown, as before.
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
    await nextFrames(2);
    expect(editors()).toHaveLength(0);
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
    await nextFrames(2);
    expect(editors()).toHaveLength(0);

    o.dispatchEvent(ev("pointerdown"));
    o.dispatchEvent(ev("pointerup", 2));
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
