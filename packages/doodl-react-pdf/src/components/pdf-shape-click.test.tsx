import type { ShapeClickEvent } from "../index";
import React, { act, useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-pdf", () => ({
  Document: (props: {
    children?: React.ReactNode;
    onLoadSuccess?: (info: { numPages: number }) => void;
  }): React.ReactElement => {
    const onLoadRef = useRef(props.onLoadSuccess);
    useEffect(() => {
      onLoadRef.current?.({ numPages: 1 });
    }, []);
    return <div data-testid="pdf-doc">{props.children}</div>;
  },
  Page: (props: {
    onRenderSuccess?: (page: {
      width: number;
      height: number;
      originalWidth: number;
      originalHeight: number;
    }) => void;
  }): React.ReactElement => {
    const onRenderRef = useRef(props.onRenderSuccess);
    useEffect(() => {
      onRenderRef.current?.({
        width: 300,
        height: 200,
        originalWidth: 300,
        originalHeight: 200,
      });
    }, []);
    return (
      <div className="react-pdf__Page">
        <div className="react-pdf__Page__textContent" />
      </div>
    );
  },
}));

const layerProps: Array<Record<string, unknown>> = [];
const docHookOptions: Array<Record<string, unknown>> = [];

vi.mock("@n-uf/doodl-react", async (importOriginal) => {
  const real = await importOriginal<typeof import("@n-uf/doodl-react")>();
  return {
    ...real,
    PageAnnotationLayer: (props: Record<string, unknown>): React.ReactElement => {
      layerProps.push(props);
      return <div data-testid="layer" />;
    },
    useAnnotationDocument: (options: Record<string, unknown>) => {
      docHookOptions.push(options);
      return real.useAnnotationDocument(options);
    },
  };
});

const { PdfAnnotationPage } = await import("./pdf-annotation-page");
const { PdfAnnotationViewer } = await import("./pdf-annotation-viewer");

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  layerProps.length = 0;
  docHookOptions.length = 0;
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("doodl-react-pdf onShapeClick forwarding", () => {
  it("forwards onShapeClick from PdfAnnotationPage to PageAnnotationLayer", async () => {
    const onShapeClick = vi.fn<(event: ShapeClickEvent) => void>();
    await act(async () =>
      root.render(
        <PdfAnnotationPage pageNumber={1} scale={1} onShapeClick={onShapeClick} />
      )
    );
    expect(layerProps.at(-1)?.onShapeClick).toBe(onShapeClick);
  });

  it("forwards onShapeClick from PdfAnnotationViewer to useAnnotationDocument", async () => {
    const onShapeClick = vi.fn<(event: ShapeClickEvent) => void>();
    await act(async () =>
      root.render(
        <PdfAnnotationViewer
          source="/sample.pdf"
          scale={1}
          onShapeClick={onShapeClick}
        />
      )
    );
    expect(docHookOptions.at(-1)?.onShapeClick).toBe(onShapeClick);
  });
});
