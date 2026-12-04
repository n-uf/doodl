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

import { page, userEvent } from "@vitest/browser/context";
import {
  createDoodl,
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

  it("a shape added while the box is hidden is merged with the initial ones when they load", async () => {
    const { host } = mountBox(800, 500);
    host.style.display = "none";
    const initial = [farRect()];
    const added = createRectShape(20, 20, 40, 30) as DrawShape;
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
    const doodl = ref.current!.doodl!;
    doodl.addShape(added);
    expect(doodl.getShapes()).toHaveLength(1);
    expect(seen).toHaveLength(1); // the addShape itself

    host.style.display = "block";
    await until(() => doodl.getShapes().length === 2);
    await nextFrames();
    // the initial shape first, then the added one, both where they were put
    expect(geometry(doodl.getShapes())).toEqual(
      geometry([initial[0]!, added]),
    );
    // the consumer and React state hold the same two shapes as the instance
    expect(seen).toHaveLength(2);
    expect(geometry(seen[1]!)).toEqual(geometry([initial[0]!, added]));
    expect(ref.current!.shapes).toHaveLength(2);
  });

  it("a wholesale setShapes while the box is hidden supersedes the initial shapes", async () => {
    const { host } = mountBox(800, 500);
    host.style.display = "none";
    const ref = React.createRef<DoodlRef>();
    render(<Doodl ref={ref} initialShapes={[farRect()]} />);
    await nextFrames();
    const only = createRectShape(20, 20, 40, 30) as DrawShape;
    ref.current!.setShapes([only]);
    host.style.display = "block";
    await nextFrames();
    expect(geometry(ref.current!.doodl!.getShapes())).toEqual(geometry([only]));
  });

  for (const dpr of [1, 2]) {
    for (const mode of ["explicit size", "auto size"] as const) {
      it(`the buffer already has its real size when the initial shapes are first set (DPR ${dpr}, ${mode})`, async () => {
        setDpr(dpr);
        // Record the size at the moment the instance's setShapes first runs
        const probe = createDoodl(document.createElement("canvas"));
        const proto = Object.getPrototypeOf(probe) as {
          setShapes: (this: DoodlInstance, shapes: DrawShape[]) => void;
        };
        probe.destroy();
        const original = proto.setShapes;
        const calls: Array<{ css: { width: number; height: number }; buffer: number }> = [];
        proto.setShapes = function (this: DoodlInstance, shapes: DrawShape[]) {
          if (shapes.length > 0) {
            calls.push({
              css: this.getDimensions(),
              buffer: (this as unknown as { _canvas: HTMLCanvasElement })._canvas.width,
            });
          }
          return original.call(this, shapes);
        };
        try {
          mountBox(800, 500);
          const props: DoodlProps =
            mode === "explicit size" ? { width: 800, height: 500 } : {};
          render(<Doodl {...props} initialShapes={[farRect()]} />);
          await nextFrames();
        } finally {
          proto.setShapes = original;
        }
        expect(calls).toHaveLength(1);
        expect(calls[0]!.css).toEqual({ width: 800, height: 500 });
        expect(calls[0]!.buffer).toBe(800 * dpr);
      });
    }
  }

  it("a shape outside the real canvas is still handled by the bounds policy", async () => {
    mountBox(800, 500);
    const outside = createRectShape(790, 480, 100, 50) as DrawShape;
    const ref = React.createRef<DoodlRef>();
    render(<Doodl ref={ref} width={800} height={500} initialShapes={[outside]} />);
    await nextFrames();
    const held = ref.current!.doodl!.getShapes();
    // the default "constrain" policy pulls it inside 800x500 (or drops it), as before
    expect(geometry(held)).not.toEqual(geometry([outside]));
    for (const s of held) {
      const r = s as unknown as { x: number; y: number; width: number; height: number };
      expect(r.x + r.width).toBeLessThanOrEqual(800);
      expect(r.y + r.height).toBeLessThanOrEqual(500);
    }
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
    // a parent with no height: the canvas has nothing to follow
    function Unsized(): React.ReactElement {
      const { canvasRef } = useDoodl();
      return (
        <div style={{ height: 0 }}>
          <canvas ref={canvasRef} />
        </div>
      );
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

describe("a bare useDoodl", () => {
  it("keeps a canvas next to a toolbar in a content-height parent stable", async () => {
    const { host } = mountBox(500, 100);
    host.style.height = "auto";
    function WithToolbar(): React.ReactElement {
      const { canvasRef } = useDoodl();
      return (
        <div>
          <div style={{ height: 40 }}>toolbar</div>
          <canvas ref={canvasRef} />
        </div>
      );
    }
    render(<WithToolbar />);
    await nextFrames(3);
    const first = { w: canvasOf().width, h: canvasOf().height };
    await nextFrames(20);
    expect({ w: canvasOf().width, h: canvasOf().height }).toEqual(first);
    // and it is the canvas's own size, not the parent's
    expect(first).toEqual({ w: 300, h: 150 });
  });

  it("respects the canvas's own width and height attributes", async () => {
    mountBox(1000, 700);
    function Attributed(): React.ReactElement {
      const { canvasRef } = useDoodl();
      return <canvas ref={canvasRef} width={800} height={600} />;
    }
    render(<Attributed />);
    await nextFrames();
    expect(canvasOf().width).toBe(800);
    expect(canvasOf().height).toBe(600);
    expect(canvasOf().style.width).toBe("800px");
  });

  it("follows a CSS-sized element when it is given as sizeRef", async () => {
    const { host } = mountBox(640, 480);
    function Followed(): React.ReactElement {
      const boxRef = useRef<HTMLDivElement>(null);
      const { canvasRef } = useDoodl({ sizeRef: boxRef });
      return (
        <div ref={boxRef} style={{ width: "100%", height: "100%" }}>
          <canvas ref={canvasRef} />
        </div>
      );
    }
    render(<Followed />);
    await nextFrames();
    expect(canvasOf().width).toBe(640);
    expect(canvasOf().height).toBe(480);
    host.style.width = "320px";
    host.style.height = "200px";
    await nextFrames();
    expect(canvasOf().width).toBe(320);
    expect(canvasOf().height).toBe(200);
  });
});

describe("importJSON", () => {
  const farRect = (): DrawShape =>
    createRectShape(500, 300, 100, 50) as DrawShape;

  it("returns the core's version and dropped count", async () => {
    mountBox(800, 500);
    const ref = React.createRef<DoodlRef>();
    render(<Doodl ref={ref} />);
    await nextFrames();
    const a = farRect();
    const result = ref.current!.importJSON(JSON.stringify({ shapes: [a] }));
    expect(result).toEqual({ version: 1, dropped: 0 });
    expect(ref.current!.doodl!.getShapes()).toHaveLength(1);
  });

  it("does not load the pending initial shapes twice when the same drawing is imported while hidden", async () => {
    const { host } = mountBox(800, 500);
    host.style.display = "none";
    const a = farRect();
    const ref = React.createRef<DoodlRef>();
    render(<Doodl ref={ref} initialShapes={[a]} />);
    await nextFrames();
    // straight on the instance, so the hook does not know it replaced them
    ref.current!.doodl!.importJSON(JSON.stringify({ shapes: [a] }));
    host.style.display = "block";
    await nextFrames();
    await until(() => canvasOf().width === 800);
    expect(ref.current!.doodl!.getShapes().map((s) => s.id)).toEqual([a.id]);
  });

  it("a refused file leaves the pending initial shapes to load", async () => {
    const { host } = mountBox(800, 500);
    host.style.display = "none";
    const a = farRect();
    const ref = React.createRef<DoodlRef>();
    render(<Doodl ref={ref} initialShapes={[a]} />);
    await nextFrames();
    expect(() =>
      ref.current!.importJSON(JSON.stringify({ version: 99, shapes: [] })),
    ).toThrow(/newer doodl/);
    host.style.display = "block";
    await until(() => ref.current!.doodl!.getShapes().length === 1);
    expect(ref.current!.doodl!.getShapes()[0]!.id).toBe(a.id);
  });

  it("a file that loads while hidden supersedes the pending initial shapes", async () => {
    const { host } = mountBox(800, 500);
    host.style.display = "none";
    const ref = React.createRef<DoodlRef>();
    render(<Doodl ref={ref} initialShapes={[farRect()]} />);
    await nextFrames();
    const other = createRectShape(20, 20, 40, 30) as DrawShape;
    ref.current!.importJSON(JSON.stringify({ shapes: [other] }));
    host.style.display = "block";
    await nextFrames();
    await until(() => canvasOf().width === 800);
    expect(ref.current!.doodl!.getShapes().map((s) => s.id)).toEqual([other.id]);
  });
});

describe("device pixel ratio", () => {
  // Chromium's device emulation moves `devicePixelRatio` without firing the
  // media-query change event a real move to another screen or a page zoom fires,
  // so the event is simulated: `matchMedia` is replaced by a recorder.
  const realMatchMedia = window.matchMedia.bind(window);
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  it("re-sizes the buffer when the ratio changes, at the same CSS size", async () => {
    const queries: Array<{ query: string; listeners: Set<() => void> }> = [];
    window.matchMedia = ((query: string) => {
      const entry = { query, listeners: new Set<() => void>() };
      queries.push(entry);
      return {
        media: query,
        matches: true,
        addEventListener: (_: string, fn: () => void) => entry.listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => entry.listeners.delete(fn),
      } as unknown as MediaQueryList;
    }) as typeof window.matchMedia;

    setDpr(2);
    mountBox(400, 300);
    render(<Doodl />);
    await nextFrames();
    expect(canvasOf().width).toBe(800);
    // it asks to be told when the ratio leaves 2
    const live = (): typeof queries[number] | undefined =>
      queries.filter((q) => q.listeners.size > 0).pop();
    expect(live()?.query).toBe("(resolution: 2dppx)");

    // the page moves to a 3x screen
    setDpr(3);
    for (const fn of [...live()!.listeners]) fn();
    expect(canvasOf().width).toBe(1200);
    expect(canvasOf().height).toBe(900);
    expect(canvasOf().style.width).toBe("400px");
    // and it now watches for a change from 3
    expect(live()?.query).toBe("(resolution: 3dppx)");
    expect(queries.filter((q) => q.listeners.size > 0)).toHaveLength(1);

    // unmounting stops the watching
    mounted!.root.unmount();
    expect(queries.filter((q) => q.listeners.size > 0)).toHaveLength(0);
    mounted!.root = createRoot(mounted!.host);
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
  afterEach(async () => {
    await page.viewport(800, 900);
  });

  for (const viewportWidth of [1440, 390]) {
  it(`the box, canvas and text layer stack at the same origin without any CSS or Tailwind (${viewportWidth} wide)`, async () => {
    await page.viewport(viewportWidth, 900);
    // a box as wide as the page, so it is 1440 or 390 CSS px wide
    const { host } = mountBox(400, 300);
    host.style.width = "100%";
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
    // and the buffer is that wide, not the default 300
    expect(canvas.width).toBe(Math.round(rect(box).width));
  });
  }
});
