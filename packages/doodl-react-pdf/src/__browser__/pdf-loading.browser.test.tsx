/**
 * `PdfAnnotationViewer` keeps its own loading and error behaviour on react-pdf
 * 11, which suspends by default: a PDF that fails to open goes to the
 * `errorComponent` and `onPdfError`, never to the host's Error Boundary, and a
 * page change does not bring the `loadingComponent` back over the document.
 *
 * The same checks hold on react-pdf 10, which has only the component's own
 * behaviour. They fail on react-pdf 11 when the viewer's `suspense: false` goes.
 */

import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { pdfjs } from "react-pdf";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  PdfAnnotationViewer,
  type PdfAnnotationViewerHandle,
} from "../components/pdf-annotation-viewer";
import { makePdf, until } from "./pdf-fixture";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = host = null;
  vi.restoreAllMocks();
});

/** A host app's Error Boundary: what react-pdf 11 reaches when it suspends */
class Boundary extends React.Component<
  { children: React.ReactNode; onCatch: (error: Error) => void },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    this.props.onCatch(error);
  }
  render() {
    return this.state.error ? (
      <div>BOUNDARY {String(this.state.error)}</div>
    ) : (
      this.props.children
    );
  }
}

/** Mount `node` and record every distinct text the host shows, in order */
function mount(node: React.ReactElement) {
  host = document.createElement("div");
  document.body.appendChild(host);
  const shown: string[] = [];
  const record = () => {
    const text = host?.textContent ?? "";
    if (shown[shown.length - 1] !== text) shown.push(text);
  };
  new MutationObserver(record).observe(host, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  root = createRoot(host);
  flushSync(() => root!.render(node));
  record();
  return { host, shown };
}

const brokenFile = () =>
  new File([new TextEncoder().encode("this is not a pdf")], "broken.pdf", {
    type: "application/pdf",
  });
const goodFile = (pages: number) =>
  new File([makePdf(pages) as BlobPart], "good.pdf", {
    type: "application/pdf",
  });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("PdfAnnotationViewer loading and errors", () => {
  for (const viewMode of ["single", "scroll"] as const) {
    it(`a broken file in ${viewMode} view shows errorComponent and calls onPdfError once`, async () => {
      // pdf.js and the viewer log the failure; the Boundary logs what it catches
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const onCatch = vi.fn();
      const onPdfError = vi.fn();

      const { host: el, shown } = mount(
        <Boundary onCatch={onCatch}>
          <PdfAnnotationViewer
            source={brokenFile()}
            scale={1}
            viewMode={viewMode}
            loadingComponent={<b>MYLOAD</b>}
            errorComponent={<b>MYERR</b>}
            onPdfError={onPdfError}
          />
        </Boundary>
      );
      await until(() => /MYERR|BOUNDARY/.test(el.textContent ?? ""));
      // a late failure would reach the Boundary a moment after the first one
      await pause(250);

      expect(el.textContent).toBe("MYERR");
      expect(onPdfError).toHaveBeenCalledTimes(1);
      expect(onCatch).not.toHaveBeenCalled();
      // the loading component showed first, as on react-pdf 10
      expect(shown).toEqual(["MYLOAD", "MYERR"]);
      // `suspense` is a react-pdf option, not a DOM attribute
      expect(el.innerHTML).not.toContain("suspense");
    });
  }

  it("a page change in single view keeps the document up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ref = React.createRef<PdfAnnotationViewerHandle>();
    const onCatch = vi.fn();
    const { host: el, shown } = mount(
      <Boundary onCatch={onCatch}>
        <PdfAnnotationViewer
          ref={ref}
          source={goodFile(3)}
          scale={1}
          viewMode="single"
          loadingComponent={<b>MYLOAD</b>}
          errorComponent={<b>MYERR</b>}
        />
      </Boundary>
    );
    await until(() => el.textContent?.includes("Hello text layer"));
    shown.length = 0;

    ref.current!.nextPage();
    await until(() => el.textContent?.includes("Page number 2"));
    await pause(250);

    expect(shown.some((text) => text.includes("MYLOAD"))).toBe(false);
    expect(shown.some((text) => text.includes("MYERR"))).toBe(false);
    expect(onCatch).not.toHaveBeenCalled();
  });
});
