/**
 * Sizing and mount-time checks for `<Doodl>` / `useDoodl` in real Chromium.
 *
 * - the canvas buffer follows the box it is mounted in (no `setDimensions`),
 *   or the `width` / `height` props, times the device pixel ratio;
 * - a `setDimensions` call by the consumer wins over the auto-sizing;
 * - the buffer is sized before the initial shapes are set, so none is clamped
 *   to the default 300x150 canvas;
 * - `ref.current.doodl` is live in the parent's first `useEffect`;
 * - with no stylesheet at all the canvas, text layer and box sit where they
 *   should (every layout style is inline).
 */

import { userEvent } from "@vitest/browser/context";
import {
  createRectShape,
  registerBuiltinShapes,
  type DrawShape,
  type Doodl as DoodlInstance,
} from "@n-uf/doodl";
import React, { StrictMode, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlProps, type DoodlRef } from "../doodl";
import { useDoodl } from "../use-doodl";

registerBuiltinShapes();

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

async function until<T>(read: () => T | null | undefined | false): Promise<T> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const realDpr = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
function setDpr(dpr: number): void {
  Object.defineProperty(window, "devicePixelRatio", {
    configurable: true,
    get: () => dpr,
  });
}

interface Mounted {
  host: HTMLDivElement;
  root: Root;
}
let mounted: Mounted | null = null;

/** A fixed-size box at the page's top-left, with a React root inside. */
function mountBox(width: number, height: number): Mounted {
  const host = document.createElement("div");
  host.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px`;
  document.body.appendChild(host);
  mounted = { host, root: createRoot(host) };
  return mounted;
}

function render(node: React.ReactElement): void {
  flushSync(() => mounted?.root.render(node));
}

const canvasOf = (): HTMLCanvasElement => {
  const canvas = mounted?.host.querySelector("canvas");
  if (!canvas) throw new Error("no canvas");
  return canvas;
};

beforeEach(() => {
  setDpr(1);
});

afterEach(() => {
  mounted?.root.unmount();
  mounted?.host.remove();
  mounted = null;
  if (realDpr) Object.defineProperty(window, "devicePixelRatio", realDpr);
});

describe("auto-sizing", () => {
  for (const dpr of [1, 2]) {
    it(`a Doodl in a 640x480 box has a 640x480 x ${dpr} buffer without setDimensions`, async () => {
      setDpr(dpr);
      mountBox(640, 480);
      render(<Doodl />);
      await nextFrames();
      const canvas = canvasOf();
      expect(canvas.width).toBe(640 * dpr);
      expect(canvas.height).toBe(480 * dpr);
      expect(canvas.getBoundingClientRect().width).toBe(640);
      expect(canvas.getBoundingClientRect().height).toBe(480);
    });
  }

  it("follows the box when it is resized", async () => {
    const { host } = mountBox(640, 480);
    render(<Doodl />);
    await nextFrames();
    host.style.width = "420px";
    host.style.height = "260px";
    await nextFrames();
    expect(canvasOf().width).toBe(420);
    expect(canvasOf().height).toBe(260);
  });

  it("stays at setDimensions(500, 300) after a resize", async () => {
    const { host } = mountBox(640, 480);
    const ref = React.createRef<DoodlRef>();
    render(<Doodl ref={ref} />);
    await nextFrames();
    expect(canvasOf().width).toBe(640);

    ref.current?.doodl?.setDimensions(500, 300);
    host.style.width = "700px";
    host.style.height = "500px";
    await nextFrames();
    expect(canvasOf().width).toBe(500);
    expect(canvasOf().height).toBe(300);
    host.style.width = "300px";
    await nextFrames();
    expect(canvasOf().width).toBe(500);
  });

  it("an explicit width and height size the buffer at mount, and follow the props", async () => {
    mountBox(900, 600);
    render(<Doodl width={800} height={500} initialTool="rect" />);
    // sized before any frame: the layout effect did it
    expect(canvasOf().width).toBe(800);
    expect(canvasOf().height).toBe(500);

    // a mark drawn at (700, 450), past the default 300x150, lands there
    const canvas = canvasOf();
    await userEvent.dragAndDrop(canvas, canvas, {
      sourcePosition: { x: 700, y: 450 },
      targetPosition: { x: 740, y: 480 },
    } as Parameters<typeof userEvent.dragAndDrop>[2]);
    await nextFrames();
    const ctx = canvas.getContext("2d")!;
    const data = ctx.getImageData(695, 445, 50, 40).data;
    let painted = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) painted++;
    expect(painted).toBeGreaterThan(0);

    render(<Doodl width={600} height={400} initialTool="rect" />);
    await nextFrames();
    expect(canvasOf().width).toBe(600);
    expect(canvasOf().height).toBe(400);
  });

  it("an explicit width alone fixes the width and the height follows the box", async () => {
    const { host } = mountBox(640, 480);
    render(<Doodl width={300} />);
    await nextFrames();
    expect(canvasOf().width).toBe(300);
    expect(canvasOf().height).toBe(480);
    host.style.height = "200px";
    await nextFrames();
    expect(canvasOf().width).toBe(300);
    expect(canvasOf().height).toBe(200);
  });
});

describe("initial shapes", () => {
  const farRect = (): DrawShape =>
    createRectShape(500, 300, 100, 50) as DrawShape;

  const geometry = (shapes: DrawShape[]): unknown =>
    shapes.map((s) => {
      const r = s as unknown as Record<string, unknown>;
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });

  for (const dpr of [1, 2]) {
    for (const mode of ["explicit size", "auto size"] as const) {
      it(`at DPR ${dpr} (${mode}) shapes past 300x150 stay unchanged after mount and after autosave`, async () => {
        setDpr(dpr);
        mountBox(800, 500);
        const initial = [farRect()];
        const before = geometry(initial);
        const saved: DrawShape[][] = [];
        const ref = React.createRef<DoodlRef>();
        const props: DoodlProps =
          mode === "explicit size" ? { width: 800, height: 500 } : {};
        render(
          <Doodl
            ref={ref}
            {...props}
            initialShapes={initial}
            initialTool="rect"
            onShapesChange={(s) => saved.push(s)}
          />,
        );
        await nextFrames();
        expect(geometry(ref.current!.doodl!.getShapes())).toEqual(before);

        // draw another shape: the autosave callback carries the old one unchanged
        const canvas = canvasOf();
        await userEvent.dragAndDrop(canvas, canvas, {
          sourcePosition: { x: 50, y: 50 },
          targetPosition: { x: 120, y: 100 },
        } as Parameters<typeof userEvent.dragAndDrop>[2]);
        await nextFrames();
        expect(saved.length).toBeGreaterThan(0);
        const last = saved[saved.length - 1]!;
        expect(geometry(last)).toContainEqual((before as unknown[])[0]);
        expect(geometry(ref.current!.doodl!.getShapes())).toContainEqual(
          (before as unknown[])[0],
        );
      });
    }
  }

  it("waits for the first real size when the box is hidden at mount", async () => {
    const { host } = mountBox(800, 500);
    host.style.display = "none";
    const initial = [farRect()];
    const before = geometry(initial);
    const ref = React.createRef<DoodlRef>();
    const seen: DrawShape[][] = [];
    render(
      <Doodl
        ref={ref}
        initialShapes={initial}
        onShapesChange={(s) => seen.push(s)}
      />,
    );
    await nextFrames();
    expect(ref.current!.doodl!.getShapes()).toHaveLength(0);
    host.style.display = "block";
    await until(() => ref.current!.doodl!.getShapes().length === 1);
    expect(geometry(ref.current!.doodl!.getShapes())).toEqual(before);
    expect(canvasOf().width).toBe(800);
    // loading the initial shapes is not a change
    expect(seen).toHaveLength(0);
  });
});

describe("StrictMode", () => {
  it("a bare useDoodl canvas keeps its logical size across the double effect at DPR 2", async () => {
    setDpr(2);
    mountBox(500, 400);
    function Bare(): React.ReactElement {
      const { canvasRef } = useDoodl({ width: 250, height: 150 });
      return <canvas ref={canvasRef} />;
    }
    function Unsized(): React.ReactElement {
      const { canvasRef } = useDoodl();
      return <canvas ref={canvasRef} />;
    }
    render(
      <StrictMode>
        <Bare />
      </StrictMode>,
    );
    await nextFrames();
    expect(canvasOf().width).toBe(500);
    expect(canvasOf().style.width).toBe("250px");

    // no size at all: the canvas default 300x150, not doubled by the second run
    render(
      <StrictMode>
        <Unsized />
      </StrictMode>,
    );
    await nextFrames();
    expect(canvasOf().width).toBe(600);
    expect(canvasOf().height).toBe(300);
    expect(canvasOf().style.width).toBe("300px");
  });
});

describe("the ref is live after mount", () => {
  it("ref.current.doodl is a live instance in the parent's first useEffect", async () => {
    mountBox(300, 200);
    const seen: Array<DoodlInstance | null | undefined> = [];
    function Parent(): React.ReactElement {
      const ref = useRef<DoodlRef>(null);
      useEffect(() => {
        seen.push(ref.current?.doodl);
      }, []);
      return <Doodl ref={ref} width={300} height={200} />;
    }
    render(<Parent />);
    await nextFrames();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBeTruthy();
    expect(typeof seen[0]!.setTool).toBe("function");
  });
});

describe("no stylesheet", () => {
  it("the box, canvas and text layer stack at the same origin without any CSS or Tailwind", async () => {
    mountBox(400, 300);
    render(
      <Doodl
        withTextLayer
        textLayerContent={<p data-testid="text">Selectable</p>}
      />,
    );
    await nextFrames();
    const canvas = canvasOf();
    const box = canvas.parentElement!;
    const textLayer = mounted!.host.querySelector<HTMLElement>(
      "[data-testid='text']",
    )!.parentElement!;
    const rect = (el: Element): DOMRect => el.getBoundingClientRect();
    for (const el of [canvas, textLayer]) {
      expect(Math.abs(rect(el).left - rect(box).left)).toBeLessThan(1);
      expect(Math.abs(rect(el).top - rect(box).top)).toBeLessThan(1);
      expect(Math.abs(rect(el).width - rect(box).width)).toBeLessThan(1);
      expect(Math.abs(rect(el).height - rect(box).height)).toBeLessThan(1);
    }
    expect(getComputedStyle(canvas).position).toBe("absolute");
    expect(getComputedStyle(textLayer).position).toBe("absolute");
  });
});
