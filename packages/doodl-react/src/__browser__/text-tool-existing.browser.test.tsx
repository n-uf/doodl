/**
 * With the Text tool active, a click or tap on an existing editable text opens
 * it for editing, on `<Doodl>` and on `PageAnnotationLayer` (real Chromium),
 * instead of adding a second text on top of it (`<Doodl>`) or doing nothing
 * (a PDF page). A click elsewhere still adds new text. The mouse opens it on
 * pointerdown; touch and pen on the click after a tap that moved 8 px or less
 * (CDP touch input, as in text-tap.browser.test.tsx).
 */

/// <reference types="@vitest/browser/providers/playwright" />

import { cdp, userEvent } from "@vitest/browser/context";
import {
  createTextShape,
  DEFAULT_TEXT_STYLE,
  registerBuiltinShapes,
  type DrawShape,
  type TextShape,
} from "@n-uf/doodl";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";
import type { PageAnnotationController } from "../page-annotation-controller";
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
  type: "touchStart" | "touchMove" | "touchEnd",
  at?: { x: number; y: number }
): Promise<unknown> =>
  session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" || !at ? [] : [{ x: at.x, y: at.y, id: 1 }],
  });

/** A finger down at (x, y), then moves by (dx, dy) steps, then up */
async function finger(
  x: number,
  y: number,
  moves: { dx: number; dy: number }[]
): Promise<void> {
  let p = toViewport(x, y);
  await touch("touchStart", p);
  for (const m of moves) {
    p = { x: p.x + m.dx, y: p.y + m.dy };
    await touch("touchMove", p);
  }
  await touch("touchEnd");
  await nextFrames(3);
}

// ---------------------------------------------------------------------------
// The hosts
// ---------------------------------------------------------------------------

/** "old words" in 22 px monospace at (60, 80): about 132 wide, 26 high */
const placed = (behavior?: TextShape["behavior"]): TextShape => ({
  ...createTextShape("old words", 60, 80, {
    fontSize: 22,
    fontFamily: "monospace",
    style: { ...DEFAULT_TEXT_STYLE, fill: "#cc0000" },
  }),
  id: "keep",
  ...(behavior ? { behavior } : null),
});

interface Surface {
  texts: () => TextShape[];
  canUndo: () => boolean;
  undo: () => void;
}

interface HostKind {
  name: string;
  mount: (shapes: DrawShape[]) => Promise<Surface>;
}

const textsOf = (shapes: DrawShape[]): TextShape[] =>
  shapes.filter((s): s is TextShape => s.type === "text");

const layerSeen = { controller: null as PageAnnotationController | null };

function LayerHarness(props: { initial: DrawShape[] }): React.ReactElement {
  const [shapes, setShapes] = useState<DrawShape[]>(props.initial);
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
        controllerRef={{
          get current() {
            return layerSeen.controller;
          },
          set current(c) {
            layerSeen.controller = c;
          },
        }}
      />
    </div>
  );
}

const doodlRef = React.createRef<DoodlRef>();

const hosts: HostKind[] = [
  {
    name: "<Doodl>",
    mount: async (shapes) => {
      flushSync(() =>
        root.render(
          <Doodl
            ref={doodlRef}
            width={W}
            height={H}
            initialTool="text"
            initialShapes={shapes}
            boundsPolicy="allow"
            textStyle={{ fontFamily: "monospace", fontSize: 20 }}
          />
        )
      );
      await nextFrames(4);
      const d = (): NonNullable<DoodlRef["doodl"]> => doodlRef.current!.doodl!;
      return {
        texts: () => textsOf(d().getShapes()),
        canUndo: () => d().canUndo(),
        undo: () => void d().undo(),
      };
    },
  },
  {
    name: "PageAnnotationLayer",
    mount: async (shapes) => {
      layerSeen.controller = null;
      flushSync(() => root.render(<LayerHarness initial={shapes} />));
      await nextFrames(4);
      const c = (): PageAnnotationController => layerSeen.controller!;
      return {
        texts: () => textsOf(c().getShapes()),
        canUndo: () => c().canUndo(),
        undo: () => void c().undo(),
      };
    },
  },
];

const editorWords = (): string => editors()[0]!.innerText.trim();

describe.each(hosts)("Text tool on an existing text, mouse: $name", (h) => {
  it("a click on it opens that text for editing, and adds no second text", async () => {
    const original = placed();
    const s = await h.mount([original]);
    await userEvent.click(overlay(), { position: { x: 80, y: 92 } });
    await nextFrames(2);

    expect(editors()).toHaveLength(1);
    expect(editorWords()).toBe("old words");
    expect(document.activeElement).toBe(editors()[0]);
    // taken off the canvas while it is edited; nothing was added
    expect(s.texts()).toHaveLength(0);

    await userEvent.keyboard("new words");
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    expect(s.texts()).toStrictEqual([{ ...original, text: "new words" }]);
  });

  it("the edit is one undo step, and one undo puts the old words back", async () => {
    const original = placed();
    const s = await h.mount([original]);
    await userEvent.click(overlay(), { position: { x: 80, y: 92 } });
    await nextFrames(2);
    await userEvent.keyboard("new words");
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    expect(s.canUndo()).toBe(true);
    s.undo();
    expect(s.texts()).toStrictEqual([original]);
    expect(s.canUndo()).toBe(false);
  });

  it("Escape puts it back as it was, with no undo step", async () => {
    const original = placed();
    const s = await h.mount([original]);
    await userEvent.click(overlay(), { position: { x: 80, y: 92 } });
    await nextFrames(2);
    await userEvent.keyboard("{Escape}");
    await nextFrames(3);
    expect(s.texts()).toStrictEqual([original]);
    expect(s.canUndo()).toBe(false);
  });

  it("a click elsewhere still adds new text, next to the old one", async () => {
    const original = placed();
    const s = await h.mount([original]);
    await userEvent.click(overlay(), { position: { x: 300, y: 250 } });
    await nextFrames(2);
    expect(editors()).toHaveLength(1);
    expect(editorWords()).toBe("");
    await userEvent.keyboard("brand new");
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    expect(s.texts().map((t) => t.text)).toStrictEqual(["old words", "brand new"]);
  });

  it("a text that is not editable is not opened: the click makes new text", async () => {
    const s = await h.mount([placed("anchored")]);
    await userEvent.click(overlay(), { position: { x: 80, y: 92 } });
    await nextFrames(2);
    expect(editors()).toHaveLength(1);
    expect(editorWords()).toBe("");
    await userEvent.keyboard("{Escape}");
    await nextFrames(2);
    expect(s.texts()).toHaveLength(1);
  });

  it("of two overlapping texts the topmost opens", async () => {
    const under = { ...placed(), id: "under", text: "under" };
    const over = { ...placed(), id: "over", text: "over", x: 70 };
    await h.mount([under, over]);
    await userEvent.click(overlay(), { position: { x: 80, y: 92 } });
    await nextFrames(2);
    expect(editorWords()).toBe("over");
  });
});

describe.each(hosts)("Text tool on an existing text, touch: $name", (h) => {
  it("a tap on it opens that text for editing, with focus, and adds no second text", async () => {
    const original = placed();
    const s = await h.mount([original]);
    await finger(80, 92, []);
    expect(editors()).toHaveLength(1);
    expect(editorWords()).toBe("old words");
    expect(document.activeElement).toBe(editors()[0]);
    expect(s.texts()).toHaveLength(0);

    await userEvent.keyboard("tapped words");
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    expect(s.texts()).toStrictEqual([{ ...original, text: "tapped words" }]);
    // one undo step
    s.undo();
    expect(s.texts()).toStrictEqual([original]);
    expect(s.canUndo()).toBe(false);
  });

  it("a tap that drifts 5 px still opens it, by where the finger went down", async () => {
    const s = await h.mount([placed()]);
    await finger(80, 92, [
      { dx: 3, dy: 0 },
      { dx: 0, dy: 4 },
    ]);
    expect(editors()).toHaveLength(1);
    expect(editorWords()).toBe("old words");
    expect(s.texts()).toHaveLength(0);
  });

  it("a swipe that starts on it opens nothing and leaves it alone", async () => {
    const original = placed();
    const s = await h.mount([original]);
    await finger(
      80,
      92,
      Array.from({ length: 6 }, () => ({ dx: 0, dy: 20 }))
    );
    expect(editors()).toHaveLength(0);
    expect(s.texts()).toStrictEqual([original]);
    expect(s.canUndo()).toBe(false);
  });

  it("a tap elsewhere adds new text", async () => {
    const s = await h.mount([placed()]);
    await finger(300, 250, []);
    expect(editors()).toHaveLength(1);
    expect(editorWords()).toBe("");
    await userEvent.keyboard("fresh");
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    expect(s.texts().map((t) => t.text)).toStrictEqual(["old words", "fresh"]);
  });
});
