/**
 * `PdfContent` keeps its own loading and error text on react-pdf 11, which
 * suspends by default: a PDF that fails to open shows "Failed to load PDF" (the
 * toolbar and the rest of the app stay up) instead of reaching the host's Error
 * Boundary, and a page change does not swap the document for "Loading PDF...".
 *
 * The same checks hold on react-pdf 10, which has only the component's own
 * behaviour. They fail on react-pdf 11 when `suspense: false` goes from
 * `PdfContent`'s documents.
 */

import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { pdfjs } from "react-pdf";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { themes } from "../tokens/themes";
import { createAnnotationDocument } from "@n-uf/doodl-react";
import { PdfContent, type PdfViewMode } from "../ui-blocks/pdf-content";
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
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const doc = createAnnotationDocument({ pages: [{ id: "1" }] });

function content(
  file: File,
  viewMode: PdfViewMode,
  currentPage?: number
): React.ReactElement {
  return (
    <PdfContent
      pdfSource={file}
      doc={doc}
      scale={1}
      tokens={themes.light}
      isDark={false}
      viewMode={viewMode}
      currentPage={currentPage}
      onPageChange={() => {}}
    />
  );
}

describe("PdfContent loading and errors", () => {
  for (const viewMode of ["single", "scroll"] as const) {
    it(`a broken file in ${viewMode} mode shows its error text and leaves the app up`, async () => {
      // pdf.js logs the failure; the Boundary logs what it catches
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const onCatch = vi.fn();

      const { host: el } = mount(
        <Boundary onCatch={onCatch}>
          <div>TOOLBAR</div>
          {content(brokenFile(), viewMode)}
        </Boundary>
      );
      await until(() => /Failed to load PDF|BOUNDARY/.test(el.textContent ?? ""));
      // a late failure would reach the Boundary a moment after the first one
      await pause(250);

      expect(el.textContent).toContain("Failed to load PDF");
      expect(el.textContent).toContain("TOOLBAR");
      expect(onCatch).not.toHaveBeenCalled();
      // `suspense` is a react-pdf option, not a DOM attribute
      expect(el.innerHTML).not.toContain("suspense");
    });
  }

  it("a page change in single mode keeps the document up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const file = new File([makePdf(3) as BlobPart], "good.pdf", {
      type: "application/pdf",
    });
    const onCatch = vi.fn();
    const ui = (page: number) => (
      <Boundary onCatch={onCatch}>{content(file, "single", page)}</Boundary>
    );
    const { host: el, shown } = mount(ui(1));
    await until(() => el.textContent?.includes("Hello text layer"));
    await pause(300);
    shown.length = 0;

    flushSync(() => root!.render(ui(2)));
    await until(() => el.textContent?.includes("Page number 2"));
    await pause(250);

    expect(shown.some((text) => text.includes("Loading PDF"))).toBe(false);
    expect(onCatch).not.toHaveBeenCalled();
  });
});
