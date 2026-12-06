// @vitest-environment jsdom
/**
 * PageAnnotationLayer hands `selectionOptions` to the controller it makes, beside `mergeHighlights`, and hands nothing
 * when it is left out (the engine's defaults, as before). What the engine does with them is
 * page-annotation-controller-selection.test.ts.
 */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageAnnotationControllerOptions } from "../types";

const made: PageAnnotationControllerOptions[] = [];
vi.mock("../page-annotation-controller", async (importOriginal) => {
  const real = await importOriginal<typeof import("../page-annotation-controller")>();
  return {
    ...real,
    createPageAnnotationController: (options: PageAnnotationControllerOptions) => {
      made.push(options);
      return real.createPageAnnotationController(options);
    },
  };
});

const { PageAnnotationLayer } = await import("../page-annotation-layer");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  made.length = 0;
  const ctx = new Proxy({}, { get: (_t, p) => (p === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {}), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext);
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function mount(props: Partial<React.ComponentProps<typeof PageAnnotationLayer>>) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(<PageAnnotationLayer pageWidth={600} pageHeight={800} scale={1} usePool={false} {...props} />));
  act(() => root.unmount());
  return made.at(-1);
}

describe("PageAnnotationLayer: selectionOptions", () => {
  it("are handed to the controller with mergeHighlights", () => {
    const options = mount({ mergeHighlights: false, selectionOptions: { mergeHighlights: true } });
    expect([options?.mergeHighlights, options?.selectionOptions], "the layer hands selectionOptions on").toEqual([false, { mergeHighlights: true }]);
  });

  it("left out, nothing is handed (the engine's defaults, as before)", () => {
    const options = mount({});
    expect([options?.mergeHighlights, options?.selectionOptions], "as before").toEqual([true, undefined]);
  });
});
