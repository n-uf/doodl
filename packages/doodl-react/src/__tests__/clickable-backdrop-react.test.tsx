// @vitest-environment jsdom
/**
 * React forwarding for `shapeClick` / `onShapeClick`:
 * - `Doodl` component and `useDoodl`
 * - `useAnnotationDocument` and `AnnotationDocumentProvider`
 * - `PageAnnotationController` (filtered by `event.pageId === pageId`)
 * - `PageAnnotationLayer` (shared and standalone, plus standalone `readOnly` + `tool="text-highlight"` pointerEvents fix)
 * - `usePageAnnotation`
 */

import {
  createAnnotationDocument,
  extendBehavior,
  type RectShape,
  type ShapeClickEvent,
} from "@n-uf/doodl";
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AnnotationDocumentProvider,
  Doodl,
  PageAnnotationController,
  PageAnnotationLayer,
  useAnnotationDocument,
  usePageAnnotation,
} from "../index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CLICKABLE_BACKDROP = extendBehavior("backdrop", { clickable: true });

function makeBackdrop(id: string, x = 20, y = 20, width = 60, height = 40): RectShape {
  return {
    id,
    type: "rect",
    x,
    y,
    width,
    height,
    style: { stroke: "none", strokeWidth: 0, fill: "none" },
    behavior: CLICKABLE_BACKDROP,
  };
}

function clickCanvas(canvas: HTMLCanvasElement, x: number, y: number): void {
  const mk = (type: string, buttons: number) => {
    const e = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
      buttons,
    });
    Object.defineProperties(e, {
      pointerId: { value: 1 },
      isPrimary: { value: true },
      pointerType: { value: "mouse" },
    });
    return e;
  };
  canvas.dispatchEvent(mk("pointerdown", 1));
  canvas.dispatchEvent(mk("pointerup", 0));
}

const roots: Root[] = [];

function renderEl(el: React.ReactElement): { host: HTMLDivElement; root: Root } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(el));
  return { host, root };
}

beforeEach(() => {
  const ctx = new Proxy(
    {},
    {
      get: (_t, p) =>
        p === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {},
      set: () => true,
    }
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    (() => ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext
  );
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  while (roots.length > 0) {
    const r = roots.pop();
    act(() => r?.unmount());
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("doodl-react onShapeClick forwarding", () => {
  it("forwards onShapeClick from Doodl / useDoodl", () => {
    const onShapeClick = vi.fn<(event: ShapeClickEvent) => void>();
    const { host } = renderEl(
      <Doodl
        width={200}
        height={120}
        initialShapes={[makeBackdrop("doodl-bg")]}
        onShapeClick={onShapeClick}
      />
    );
    const canvas = host.querySelector("canvas")!;
    clickCanvas(canvas, 40, 35);

    expect(onShapeClick).toHaveBeenCalledTimes(1);
    expect(onShapeClick.mock.calls[0]![0]).toMatchObject({
      id: "doodl-bg",
      pageId: "main",
      bounds: { x: 20, y: 20, width: 60, height: 40 },
    });
  });

  it("filters PageAnnotationController shapeClick events by pageId", () => {
    const doc = createAnnotationDocument();
    const p1Canvas = document.createElement("canvas");
    const p2Canvas = document.createElement("canvas");
    document.body.append(p1Canvas, p2Canvas);

    const c1 = new PageAnnotationController({
      document: doc,
      pageId: 1,
      pageWidth: 200,
      pageHeight: 120,
    });
    const c2 = new PageAnnotationController({
      document: doc,
      pageId: 2,
      pageWidth: 200,
      pageHeight: 120,
    });

    const p1Clicks: ShapeClickEvent[] = [];
    const p2Clicks: ShapeClickEvent[] = [];
    c1.on("shapeClick", (e) => p1Clicks.push(e));
    c2.on("shapeClick", (e) => p2Clicks.push(e));

    doc.setPageShapes(1, [makeBackdrop("dup", 10, 10, 40, 30)]);
    doc.setPageShapes(2, [makeBackdrop("dup", 80, 50, 40, 30)]);

    c1.attach(p1Canvas);
    c2.attach(p2Canvas);

    clickCanvas(p1Canvas, 25, 25);
    expect(p1Clicks).toHaveLength(1);
    expect(p1Clicks[0]).toMatchObject({
      id: "dup",
      pageId: "1",
      bounds: { x: 10, y: 10, width: 40, height: 30 },
    });
    expect(p2Clicks).toHaveLength(0);

    clickCanvas(p2Canvas, 95, 65);
    expect(p2Clicks).toHaveLength(1);
    expect(p2Clicks[0]).toMatchObject({
      id: "dup",
      pageId: "2",
      bounds: { x: 80, y: 50, width: 40, height: 30 },
    });
    expect(p1Clicks).toHaveLength(1);

    c1.destroy();
    c2.destroy();
  });

  it("forwards onShapeClick through useAnnotationDocument, AnnotationDocumentProvider, and PageAnnotationLayer", () => {
    const docClicks: ShapeClickEvent[] = [];
    const page1Clicks: ShapeClickEvent[] = [];
    const page2Clicks: ShapeClickEvent[] = [];

    function Harness() {
      const doc = useAnnotationDocument({
        onShapeClick: (e) => docClicks.push(e),
      });
      return (
        <AnnotationDocumentProvider document={doc}>
          <PageAnnotationLayer
            pageId={1}
            pageWidth={200}
            pageHeight={120}
            scale={1}
            usePool={false}
            shapes={[makeBackdrop("p1-bg", 10, 10, 40, 30)]}
            onShapeClick={(e) => page1Clicks.push(e)}
          />
          <PageAnnotationLayer
            pageId={2}
            pageWidth={200}
            pageHeight={120}
            scale={1}
            usePool={false}
            shapes={[makeBackdrop("p2-bg", 50, 50, 40, 30)]}
            onShapeClick={(e) => page2Clicks.push(e)}
          />
        </AnnotationDocumentProvider>
      );
    }

    const { host } = renderEl(<Harness />);
    const canvases = host.querySelectorAll("canvas");
    expect(canvases).toHaveLength(2);

    clickCanvas(canvases[0]!, 25, 25);
    clickCanvas(canvases[1]!, 65, 65);

    expect(docClicks.map((e) => `${e.pageId}:${e.id}`)).toEqual(["1:p1-bg", "2:p2-bg"]);
    expect(page1Clicks.map((e) => e.id)).toEqual(["p1-bg"]);
    expect(page2Clicks.map((e) => e.id)).toEqual(["p2-bg"]);
  });

  it("forces pointerEvents: 'auto' and fires onShapeClick on standalone PageAnnotationLayer when readOnly={true} with tool='text-highlight'", () => {
    const onShapeClick = vi.fn<(event: ShapeClickEvent) => void>();
    const { host } = renderEl(
      <PageAnnotationLayer
        pageWidth={200}
        pageHeight={120}
        scale={1}
        usePool={false}
        tool="text-highlight"
        readOnly={true}
        shapes={[makeBackdrop("ro-bg", 20, 20, 60, 40)]}
        onShapeClick={onShapeClick}
      />
    );

    const canvas = host.querySelector("canvas")!;
    expect(canvas.style.pointerEvents).toBe("auto");

    clickCanvas(canvas, 45, 35);
    expect(onShapeClick).toHaveBeenCalledTimes(1);
    expect(onShapeClick.mock.calls[0]![0]).toMatchObject({
      id: "ro-bg",
      pageId: "main",
    });
  });

  it("restores tool='text-highlight' and pointerEvents: 'none' on standalone PageAnnotationLayer when readOnly toggles true -> false", () => {
    const onShapeClick = vi.fn<(event: ShapeClickEvent) => void>();
    const controllerRef: React.MutableRefObject<PageAnnotationController | null> = {
      current: null,
    };
    const shapes = [makeBackdrop("ro-toggle-bg", 20, 20, 60, 40)];

    const { host, root } = renderEl(
      <PageAnnotationLayer
        pageWidth={200}
        pageHeight={120}
        scale={1}
        usePool={false}
        tool="text-highlight"
        readOnly={true}
        shapes={shapes}
        controllerRef={controllerRef}
        onShapeClick={onShapeClick}
      />
    );

    const canvas = host.querySelector("canvas")!;
    expect(canvas.style.pointerEvents).toBe("auto");
    expect(controllerRef.current?.isReadOnly()).toBe(true);
    expect(controllerRef.current?.getTool()).toBe("select");

    clickCanvas(canvas, 45, 35);
    expect(onShapeClick).toHaveBeenCalledTimes(1);

    // Toggle readOnly true -> false: standalone controller must restore tool="text-highlight"
    act(() =>
      root.render(
        <PageAnnotationLayer
          pageWidth={200}
          pageHeight={120}
          scale={1}
          usePool={false}
          tool="text-highlight"
          readOnly={false}
          shapes={shapes}
          controllerRef={controllerRef}
          onShapeClick={onShapeClick}
        />
      )
    );

    expect(canvas.style.pointerEvents).toBe("none");
    expect(controllerRef.current?.isReadOnly()).toBe(false);
    expect(controllerRef.current?.getTool()).toBe("text-highlight");

    // In text-highlight tool (non-readOnly), backdrop clicks must not fire
    clickCanvas(canvas, 45, 35);
    expect(onShapeClick).toHaveBeenCalledTimes(1);

    // Toggle back false -> true: pointerEvents returns to "auto" and backdrop clicks resume
    act(() =>
      root.render(
        <PageAnnotationLayer
          pageWidth={200}
          pageHeight={120}
          scale={1}
          usePool={false}
          tool="text-highlight"
          readOnly={true}
          shapes={shapes}
          controllerRef={controllerRef}
          onShapeClick={onShapeClick}
        />
      )
    );

    expect(canvas.style.pointerEvents).toBe("auto");
    expect(controllerRef.current?.isReadOnly()).toBe(true);
    expect(controllerRef.current?.getTool()).toBe("select");

    clickCanvas(canvas, 45, 35);
    expect(onShapeClick).toHaveBeenCalledTimes(2);
  });

  it("forces pointerEvents: 'auto' on shared-document PageAnnotationLayer with tool='text-highlight' and readOnly=true, and reacts to live readOnlyChange", () => {
    const doc = createAnnotationDocument({
      tool: "text-highlight",
      readOnly: true,
    });
    doc.setPageShapes(1, [makeBackdrop("shared-ro-bg", 20, 20, 60, 40)]);
    const onShapeClick = vi.fn<(event: ShapeClickEvent) => void>();

    const { host } = renderEl(
      <AnnotationDocumentProvider document={doc}>
        <PageAnnotationLayer
          pageId={1}
          pageWidth={200}
          pageHeight={120}
          scale={1}
          usePool={false}
          onShapeClick={onShapeClick}
        />
      </AnnotationDocumentProvider>
    );

    const canvas = host.querySelector("canvas")!;
    expect(canvas.style.pointerEvents).toBe("auto");

    clickCanvas(canvas, 45, 35);
    expect(onShapeClick).toHaveBeenCalledTimes(1);
    expect(onShapeClick.mock.calls[0]![0]).toMatchObject({
      id: "shared-ro-bg",
      pageId: "1",
    });

    // Live readOnlyChange: true -> false reverts pointerEvents to "none" for text-highlight
    act(() => doc.setReadOnly(false));
    expect(canvas.style.pointerEvents).toBe("none");
    expect(doc.tool).toBe("text-highlight");

    clickCanvas(canvas, 45, 35);
    expect(onShapeClick).toHaveBeenCalledTimes(1);

    // Live readOnlyChange: false -> true restores pointerEvents "auto" and clickable backdrops
    act(() => doc.setReadOnly(true));
    expect(canvas.style.pointerEvents).toBe("auto");

    clickCanvas(canvas, 45, 35);
    expect(onShapeClick).toHaveBeenCalledTimes(2);
  });

  it("forwards onShapeClick from usePageAnnotation", () => {
    const onShapeClick = vi.fn<(event: ShapeClickEvent) => void>();
    const canvasRef = React.createRef<HTMLCanvasElement>();

    function HookHost() {
      const { attach, detach } = usePageAnnotation({
        pageWidth: 200,
        pageHeight: 120,
        initialShapes: [makeBackdrop("hook-bg", 20, 20, 60, 40)],
        onShapeClick,
      });

      useEffect(() => {
        if (canvasRef.current) attach(canvasRef.current);
        return () => detach();
      }, [attach, detach]);

      return <canvas ref={canvasRef} width={200} height={120} />;
    }

    renderEl(<HookHost />);
    clickCanvas(canvasRef.current!, 40, 35);

    expect(onShapeClick).toHaveBeenCalledTimes(1);
    expect(onShapeClick.mock.calls[0]![0]).toMatchObject({
      id: "hook-bg",
      pageId: "main",
    });
  });
});
