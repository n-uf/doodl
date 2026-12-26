/** `usePageView`: which calls of the caller's the view that it mounts has. */
import type { DoodlDocument, PageViewOptions } from "@n-uf/doodl";
import React, { act, useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { createAnnotationDocument, type AnnotationShape } from "../annotation-document";
import { usePageView } from "../use-page-view";
import { canvasIn, send, setUpPage } from "./harness";

const { host, render } = setUpPage();

type OnEditText = PageViewOptions["onEditText"];

function Page({ doc, onEditText }: { readonly doc: DoodlDocument<AnnotationShape>; readonly onEditText?: OnEditText }): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  usePageView(doc, ref, { width: 300, height: 200, onEditText });
  return <canvas ref={ref} />;
}

/** A tap of a finger on the canvas. Whether its `touchend` was cancelled, which holds the focus for an editor. */
function tap(x: number, y: number): boolean {
  const canvas = canvasIn(host());
  for (const type of ["pointerdown", "pointerup"]) send(canvas, type, x, y, { pointerType: "touch", pointerId: 5 });
  const end = new Event("touchend", { bubbles: true, cancelable: true });
  act(() => void canvas.dispatchEvent(end));
  return end.defaultPrevented;
}

const textDocument = (): DoodlDocument<AnnotationShape> => {
  const doc = createAnnotationDocument();
  doc.setTool("text");
  return doc;
};

describe("usePageView's onEditText", () => {
  it("is not the view's when the caller has none, so a tap's touchend is left alone", () => {
    render(<Page doc={textDocument()} />);
    expect(tap(40, 50)).toBe(false);
  });

  it("is called for a tap with the text tool, and the touchend is cancelled", () => {
    const onEditText = vi.fn();
    render(<Page doc={textDocument()} onEditText={onEditText} />);
    expect(tap(40, 50)).toBe(true);
    expect(onEditText).toHaveBeenCalledExactlyOnceWith({ point: { x: 40, y: 50 } });
  });

  it("comes and goes with the caller's, on the same view, and is always the latest", () => {
    const doc = textDocument();
    const first = vi.fn();
    const second = vi.fn();
    const third = vi.fn();

    render(<Page doc={doc} />);
    expect(tap(40, 50)).toBe(false);

    render(<Page doc={doc} onEditText={first} />);
    expect(tap(40, 50)).toBe(true);
    // Another function, and no other setting.
    render(<Page doc={doc} onEditText={second} />);
    expect(tap(60, 70)).toBe(true);

    render(<Page doc={doc} />);
    expect(tap(40, 50)).toBe(false);

    render(<Page doc={doc} onEditText={third} />);
    expect(tap(80, 90)).toBe(true);

    expect(first).toHaveBeenCalledExactlyOnceWith({ point: { x: 40, y: 50 } });
    expect(second).toHaveBeenCalledExactlyOnceWith({ point: { x: 60, y: 70 } });
    expect(third).toHaveBeenCalledExactlyOnceWith({ point: { x: 80, y: 90 } });
  });
});
