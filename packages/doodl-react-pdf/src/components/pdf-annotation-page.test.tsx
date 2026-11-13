import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// react-pdf renders through a worker and canvas: a stand-in page that "renders" at once.
vi.mock("react-pdf", () => ({
  Page: (props: {
    onRenderSuccess?: (page: {
      width: number;
      height: number;
      originalWidth: number;
      originalHeight: number;
    }) => void;
  }): React.ReactElement => {
    const { onRenderSuccess } = props;
    useEffect(() => {
      onRenderSuccess?.({ width: 300, height: 200, originalWidth: 300, originalHeight: 200 });
    }, [onRenderSuccess]);
    return (
      <div className="react-pdf__Page">
        <div className="react-pdf__Page__textContent" />
      </div>
    );
  },
}));

// The annotation layer is not under test here: record what the page hands it.
const layerProps: Array<Record<string, unknown>> = [];
vi.mock("@n-uf/doodl-react", () => ({
  PageAnnotationLayer: (props: Record<string, unknown>): React.ReactElement => {
    layerProps.push(props);
    return <div data-testid="layer" />;
  },
}));

const { PdfAnnotationPage } = await import("./pdf-annotation-page");

let host: HTMLDivElement;
let root: Root;
const pending = new Map<number, FrameRequestCallback>();
let cancelSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  pending.clear();
  layerProps.length = 0;
  let next = 1;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback): number => {
    const id = next++;
    pending.set(id, cb);
    return id;
  });
  cancelSpy = vi.fn((id: number) => {
    pending.delete(id);
  });
  vi.stubGlobal("cancelAnimationFrame", cancelSpy);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  host.remove();
  vi.unstubAllGlobals();
});

const flushFrames = (): void => {
  const callbacks = [...pending.values()];
  pending.clear();
  for (const cb of callbacks) cb(0);
};

describe("PdfAnnotationPage", () => {
  it("cancels its pending text layer capture when it unmounts", async () => {
    const onTextLayerChange = vi.fn();
    await act(async () =>
      root.render(
        <PdfAnnotationPage pageNumber={1} scale={1} onTextLayerChange={onTextLayerChange} />,
      ),
    );
    // render success and the scale effect both asked for a capture: one frame is pending
    expect(pending.size).toBeGreaterThan(0);
    const ids = [...pending.keys()];
    onTextLayerChange.mockClear();

    await act(async () => root.unmount());

    for (const id of ids) expect(cancelSpy).toHaveBeenCalledWith(id);
    expect(pending.size).toBe(0);
    flushFrames();
    expect(onTextLayerChange).not.toHaveBeenCalled();
  });

  it("captures the text layer when the frame runs while mounted", async () => {
    const onTextLayerChange = vi.fn();
    await act(async () =>
      root.render(
        <PdfAnnotationPage pageNumber={1} scale={1} onTextLayerChange={onTextLayerChange} />,
      ),
    );

    await act(async () => flushFrames());

    const last = onTextLayerChange.mock.calls.at(-1)?.[0] as HTMLElement | null;
    expect(last?.className).toBe("react-pdf__Page__textContent");
  });

  it("joins the document as page `pageNumber`, or as `pageId` when given", async () => {
    await act(async () => root.render(<PdfAnnotationPage pageNumber={3} scale={1} />));
    expect(layerProps.at(-1)?.pageId).toBe(3);

    await act(async () =>
      root.render(<PdfAnnotationPage pageNumber={3} pageId="appendix-1" scale={1} />),
    );
    expect(layerProps.at(-1)?.pageId).toBe("appendix-1");
  });

  it("leaves tool, style and readOnly to the document unless they are given", async () => {
    await act(async () => root.render(<PdfAnnotationPage pageNumber={1} scale={1} />));
    const bare = layerProps.at(-1);
    expect(bare).toBeDefined();
    expect(bare?.tool).toBeUndefined();
    expect(bare?.style).toBeUndefined();
    expect(bare?.readOnly).toBeUndefined();

    await act(async () =>
      root.render(<PdfAnnotationPage pageNumber={1} scale={1} tool="rect" readOnly />),
    );
    expect(layerProps.at(-1)?.tool).toBe("rect");
    expect(layerProps.at(-1)?.readOnly).toBe(true);
  });
});
