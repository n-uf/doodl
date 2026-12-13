/**
 * The options of the core's `DoodlOptions` that the bindings accept reach the
 * engine instance, in real Chromium: `selectionAdjustingTools`, `history` and
 * `onBeforePress` of `useDoodl` / `<Doodl>`, and `selectionAdjustingTools` of
 * `PageAnnotationLayer`. The jsdom test (`use-doodl-options.test.tsx`) checks
 * what is handed to `createDoodl`; here the real instance is asked.
 */

import { userEvent } from "@vitest/browser/context";
import {
  Doodl as DoodlEngine,
  registerBuiltinShapes,
  type DrawShape,
} from "@n-uf/doodl";
import React, { useEffect } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";
import type { PageAnnotationController } from "../page-annotation-controller";
import { PageAnnotationLayer } from "../page-annotation-layer";
import { useDoodl, type UseDoodlOptions } from "../use-doodl";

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
  host.style.cssText = "position:absolute;left:0;top:0;width:600px;height:300px";
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

const RECT = {
  id: "r1",
  type: "rect",
  x: 50,
  y: 50,
  width: 100,
  height: 60,
  style: { fill: "#00f", fillOpacity: 0.4, stroke: "#00f", strokeWidth: 2, strokeOpacity: 1 },
} as unknown as DrawShape;

/** `useDoodl` on a canvas, the instance handed out through `doodlRef` */
function HookHost({
  doodlOut,
  ...options
}: UseDoodlOptions & {
  doodlOut: React.MutableRefObject<DoodlRef["doodl"]>;
}): React.ReactElement {
  const d = useDoodl(options);
  const { doodl } = d;
  useEffect(() => {
    doodlOut.current = doodl;
  }, [doodl, doodlOut]);
  return <canvas ref={d.canvasRef} />;
}

type Entry = (
  props: UseDoodlOptions,
  out: React.MutableRefObject<DoodlRef["doodl"]>,
) => React.ReactElement;

const entries: [string, Entry][] = [
  ["useDoodl", (props, out) => <HookHost {...props} doodlOut={out} />],
  [
    "<Doodl>",
    (props, out) => (
      <Doodl
        {...props}
        ref={(r) => {
          out.current = r?.doodl ?? null;
        }}
      />
    ),
  ],
];

describe.each(entries)("%s: the instance has the options", (_name, render) => {
  const mount = (
    props: UseDoodlOptions,
  ): React.MutableRefObject<DoodlRef["doodl"]> => {
    const out: React.MutableRefObject<DoodlRef["doodl"]> = { current: null };
    flushSync(() => root.render(render({ width: 600, height: 300, ...props }, out)));
    return out;
  };
  const rerender = (
    out: React.MutableRefObject<DoodlRef["doodl"]>,
    props: UseDoodlOptions,
  ): void => {
    flushSync(() => root.render(render({ width: 600, height: 300, ...props }, out)));
  };

  it("selectionAdjustingTools: set at creation, and a later change goes to the live instance", async () => {
    const out = mount({ selectionAdjustingTools: ["rect"] });
    await nextFrames();
    const doodl = out.current!;
    expect(doodl.getSelectionAdjustingTools()).toStrictEqual(["rect"]);

    rerender(out, { selectionAdjustingTools: ["ellipse", "text"] });
    await nextFrames();
    // The same instance: nothing was re-created
    expect(out.current).toBe(doodl);
    expect(doodl.getSelectionAdjustingTools()).toStrictEqual(["ellipse", "text"]);

    rerender(out, { selectionAdjustingTools: [] });
    await nextFrames();
    expect(doodl.getSelectionAdjustingTools()).toStrictEqual([]);
  });

  it("selectionAdjustingTools left out: the core's default list", async () => {
    const out = mount({});
    await nextFrames();
    expect(out.current!.getSelectionAdjustingTools()).toStrictEqual([
      "rect",
      "ellipse",
      "polygon",
      "text",
    ]);
  });

  it("selectionAdjustingTools decides what a press on the selected mark does", async () => {
    const out = mount({
      initialTool: "rect",
      initialShapes: [RECT],
      selectionAdjustingTools: [],
    });
    await nextFrames();
    const doodl = out.current!;
    doodl.select(["r1"]);
    const canvas = host.querySelector("canvas")!;
    const drag = async (): Promise<void> => {
      await userEvent.dragAndDrop(canvas, canvas, {
        sourcePosition: { x: 150, y: 110 },
        targetPosition: { x: 200, y: 160 },
      } as Parameters<typeof userEvent.dragAndDrop>[2]);
      await nextFrames();
    };
    // [] : the press on the selection's corner draws
    await drag();
    expect(doodl.getShapes()).toHaveLength(2);

    // Rect adjusts: the same press on the first mark resizes it, adds none
    doodl.select(["r1"]);
    rerender(out, { initialTool: "rect", selectionAdjustingTools: ["rect"] });
    await nextFrames();
    await drag();
    expect(doodl.getShapes()).toHaveLength(2);
    const first = doodl.getShapes().find((s) => s.id === "r1") as unknown as {
      width: number;
    };
    expect(first.width).toBeGreaterThan(100);
  });

  it("history={false}: the instance keeps no undo history", async () => {
    const out = mount({ history: false });
    await nextFrames();
    const doodl = out.current!;
    doodl.addShape(RECT);
    expect(doodl.getShapes()).toHaveLength(1);
    expect(doodl.undo()).toBe(false);
    expect(doodl.getShapes()).toHaveLength(1);
  });

  it("history left out: the instance keeps a history", async () => {
    const out = mount({});
    await nextFrames();
    const doodl = out.current!;
    doodl.addShape(RECT);
    expect(doodl.undo()).toBe(true);
    expect(doodl.getShapes()).toHaveLength(0);
  });

  it("onBeforePress: called at a press with the event and the point, and the latest function is the one called", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const out = mount({ onBeforePress: first });
    await nextFrames();
    const canvas = host.querySelector("canvas")!;
    await userEvent.click(canvas, { position: { x: 70, y: 40 } } as Parameters<
      typeof userEvent.click
    >[1]);
    await nextFrames();
    expect(first).toHaveBeenCalledTimes(1);
    const [event, point] = first.mock.calls[0]!;
    expect(event).toBeInstanceOf(MouseEvent);
    expect(point.x).toBeCloseTo(70, 0);
    expect(point.y).toBeCloseTo(40, 0);

    // A new function on a re-render replaces the old one; the instance stays
    const doodl = out.current;
    rerender(out, { onBeforePress: second });
    await nextFrames();
    await userEvent.click(canvas, { position: { x: 90, y: 60 } } as Parameters<
      typeof userEvent.click
    >[1]);
    await nextFrames();
    expect(out.current).toBe(doodl);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("onBeforePress can change what that very press does (a switch to a drawing tool)", async () => {
    let doodl: DoodlRef["doodl"] = null;
    const out = mount({
      onBeforePress: () => doodl?.setTool("rect"),
    });
    await nextFrames();
    doodl = out.current;
    expect(doodl!.getTool()).toBe("select");
    const canvas = host.querySelector("canvas")!;
    await userEvent.dragAndDrop(canvas, canvas, {
      sourcePosition: { x: 20, y: 20 },
      targetPosition: { x: 120, y: 90 },
    } as Parameters<typeof userEvent.dragAndDrop>[2]);
    await nextFrames();
    // Under Select that drag would have drawn nothing
    expect(doodl!.getShapes()).toHaveLength(1);
  });
});

describe("PageAnnotationLayer: selectionAdjustingTools", () => {
  const PAGE_W = 300;
  const PAGE_H = 200;

  /** The layer with the shapes in state (a host that keeps what the layer reports) */
  function LayerHost(
    props: Partial<React.ComponentProps<typeof PageAnnotationLayer>>,
  ): React.ReactElement {
    const [shapes, setShapes] = React.useState<DrawShape[]>([RECT]);
    return (
      <div style={{ position: "relative", width: PAGE_W, height: PAGE_H }}>
        <PageAnnotationLayer
          pageWidth={PAGE_W}
          pageHeight={PAGE_H}
          scale={1}
          tool="rect"
          usePool={false}
          {...props}
          shapes={shapes}
          onShapesChange={setShapes}
        />
      </div>
    );
  }

  function renderLayer(
    controllerRef: React.MutableRefObject<PageAnnotationController | null>,
    extra: Partial<React.ComponentProps<typeof PageAnnotationLayer>>,
  ): void {
    flushSync(() =>
      root.render(<LayerHost controllerRef={controllerRef} {...extra} />),
    );
  }

  async function dragCorner(): Promise<void> {
    const canvas = host.querySelector("canvas")!;
    await userEvent.dragAndDrop(canvas, canvas, {
      sourcePosition: { x: 150, y: 110 },
      targetPosition: { x: 200, y: 160 },
    } as Parameters<typeof userEvent.dragAndDrop>[2]);
    await nextFrames();
  }

  it("[] makes a press on the selected mark's corner draw; a later list makes it resize in place", async () => {
    const controllerRef: React.MutableRefObject<PageAnnotationController | null> = {
      current: null,
    };
    renderLayer(controllerRef, { selectionAdjustingTools: [] });
    await nextFrames();
    const controller = controllerRef.current!;
    controller.select(["r1"]);
    await dragCorner();
    expect(controller.getShapes()).toHaveLength(2);

    // The same list as a new array: nothing changes. A new list: applied in place.
    renderLayer(controllerRef, { selectionAdjustingTools: ["rect"] });
    await nextFrames();
    expect(controllerRef.current).toBe(controller);
    controller.select(["r1"]);
    await dragCorner();
    expect(controller.getShapes()).toHaveLength(2);
    const first = controller.getShapes().find((s) => s.id === "r1") as unknown as {
      width: number;
    };
    expect(first.width).toBeGreaterThan(100);
  });

  it("the list is sent to the engine once at creation (as an option) and then only when it changes", async () => {
    const setter = vi.spyOn(DoodlEngine.prototype, "setSelectionAdjustingTools");
    try {
      const controllerRef: React.MutableRefObject<PageAnnotationController | null> = {
        current: null,
      };
      renderLayer(controllerRef, { selectionAdjustingTools: ["rect"] });
      await nextFrames();
      // The mount sent nothing: the engine was made with the list
      expect(setter).not.toHaveBeenCalled();
      const controller = controllerRef.current!;
      expect(controller).not.toBeNull();

      // A new array with the same tools: nothing
      renderLayer(controllerRef, { selectionAdjustingTools: ["rect"] });
      await nextFrames();
      expect(setter).not.toHaveBeenCalled();

      renderLayer(controllerRef, { selectionAdjustingTools: ["rect", "text"] });
      await nextFrames();
      expect(setter).toHaveBeenCalledTimes(1);
      expect(setter).toHaveBeenLastCalledWith(["rect", "text"]);

      renderLayer(controllerRef, { selectionAdjustingTools: ["rect", "text"] });
      await nextFrames();
      expect(setter).toHaveBeenCalledTimes(1);
      expect(controllerRef.current).toBe(controller);
    } finally {
      setter.mockRestore();
    }
  });

  it("a layer made anew (a page size change) takes the list at creation and sends nothing", async () => {
    const setter = vi.spyOn(DoodlEngine.prototype, "setSelectionAdjustingTools");
    try {
      const controllerRef: React.MutableRefObject<PageAnnotationController | null> = {
        current: null,
      };
      renderLayer(controllerRef, { selectionAdjustingTools: ["ellipse"] });
      await nextFrames();
      const first = controllerRef.current!;
      renderLayer(controllerRef, { selectionAdjustingTools: ["ellipse"], pageWidth: PAGE_W + 20 });
      await nextFrames();
      expect(controllerRef.current).not.toBe(first);
      expect(setter).not.toHaveBeenCalled();
    } finally {
      setter.mockRestore();
    }
  });

  it("left out: the core's default list adjusts with the Rect tool", async () => {
    const controllerRef: React.MutableRefObject<PageAnnotationController | null> = {
      current: null,
    };
    renderLayer(controllerRef, {});
    await nextFrames();
    const controller = controllerRef.current!;
    controller.select(["r1"]);
    await dragCorner();
    expect(controller.getShapes()).toHaveLength(1);
  });
});
