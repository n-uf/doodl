/**
 * A text that sits past the page edge is not moved by clicking it with the
 * Select tool (a second click on the selected text used to move it by its
 * overflow), nor by a real double-click that opens its editor and a cancel or
 * an unchanged commit (real Chromium; `<Doodl>` and `PageAnnotationLayer`).
 */

import { userEvent } from "@vitest/browser/context";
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
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";
import type { PageAnnotationController } from "../page-annotation-controller";
import { PageAnnotationLayer } from "../page-annotation-layer";

registerBuiltinShapes();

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
  host.style.cssText = "position:absolute;left:0;top:0;width:600px;height:400px";
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

const canvas = (): HTMLCanvasElement => host.querySelector("canvas")!;

/** 12 monospace letters at 20 px are about 144 wide: from x = 250 on a 300 wide page they run past the edge */
const wide = (): TextShape => ({
  ...createTextShape("abcdefghijkl", 250, 80, {
    fontSize: 20,
    fontFamily: "monospace",
    style: { ...DEFAULT_TEXT_STYLE, fill: "#000000" },
  }),
  id: "edge",
});

interface Surface {
  texts: () => TextShape[];
  canUndo: () => boolean;
}
interface HostKind {
  name: string;
  mount: (shape: TextShape) => Promise<Surface>;
}

const textsOf = (shapes: DrawShape[]): TextShape[] =>
  shapes.filter((s): s is TextShape => s.type === "text");

const layerSeen = { controller: null as PageAnnotationController | null };

function LayerHarness(props: { initial: DrawShape[] }): React.ReactElement {
  const [shapes, setShapes] = useState<DrawShape[]>(props.initial);
  return (
    <div style={{ position: "relative", width: 600, height: 400 }}>
      <PageAnnotationLayer
        pageWidth={300}
        pageHeight={200}
        scale={1}
        tool="select"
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
    mount: async (shape) => {
      flushSync(() =>
        root.render(
          <Doodl ref={doodlRef} width={300} height={200} initialTool="select" />
        )
      );
      await nextFrames(4);
      const d = doodlRef.current!.doodl!;
      // a stored shape may sit past the edge: loading it applies no policy
      d.setBoundsPolicy("allow");
      d.setShapes([shape]);
      d.setBoundsPolicy("constrain");
      await nextFrames(2);
      return { texts: () => textsOf(d.getShapes()), canUndo: () => d.canUndo() };
    },
  },
  {
    name: "PageAnnotationLayer",
    mount: async (shape) => {
      layerSeen.controller = null;
      flushSync(() => root.render(<LayerHarness initial={[shape]} />));
      await nextFrames(4);
      const c = layerSeen.controller!;
      return { texts: () => textsOf(c.getShapes()), canUndo: () => c.canUndo() };
    },
  },
];

describe.each(hosts)("a text past the page edge, Select tool: $name", (h) => {
  it("a click, a second click on the selected text and a third move nothing and make no step", async () => {
    const shape = wide();
    const s = await h.mount(shape);
    for (let i = 0; i < 3; i++) {
      await userEvent.click(canvas(), { position: { x: 262, y: 90 } });
      await nextFrames(2);
    }
    expect(s.texts()).toStrictEqual([shape]);
    expect(s.canUndo()).toBe(false);
  });

  it("a real double-click then Escape, and another then Enter, leave it where it is", async () => {
    const shape = wide();
    const s = await h.mount(shape);

    await userEvent.dblClick(canvas(), { position: { x: 262, y: 90 } });
    await nextFrames(2);
    expect(host.querySelector("[contenteditable]")).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await nextFrames(3);
    expect(s.texts()).toStrictEqual([shape]);

    await userEvent.dblClick(canvas(), { position: { x: 262, y: 90 } });
    await nextFrames(2);
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    expect(s.texts()).toStrictEqual([shape]);
    expect(s.canUndo()).toBe(false);
  });
});
