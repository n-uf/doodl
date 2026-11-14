/**
 * Browser fixture: `PdfAnnotationViewer` on a real two-page PDF.
 *
 * The PDF is `fixtures/two-page.pdf` (made by `scripts/make-fixture-pdf.mjs`): two
 * pages of 300 x 200 points, so one page unit is one CSS pixel at scale 1. It is
 * rendered by react-pdf and pdf.js in Chromium, with the viewer's real annotation
 * layers on top.
 *
 * The harness wires the viewer the ways a host does: the viewer owns its document
 * (read back with `getDocument()`), or the host creates it with
 * `useAnnotationDocument` and passes it as `document`; annotations are uncontrolled
 * or controlled (`annotations` + `onAnnotationsChange`). Every document-wide
 * callback is logged.
 */

import type {
  AnnotationDocument,
  DocumentHistoryState,
  DocumentSelectionChangeEvent,
  DrawShape,
  DrawTool,
} from "@n-uf/doodl";
import { useAnnotationDocument } from "@n-uf/doodl-react";
import React, { StrictMode, Suspense, use, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { pdfjs } from "react-pdf";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  PdfAnnotationViewer,
  type PdfAnnotationViewerHandle,
} from "../components/pdf-annotation-viewer";
import pdfUrl from "./fixtures/two-page.pdf?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export const PAGE_WIDTH = 300;
export const PAGE_HEIGHT = 200;

export type PageNumber = 1 | 2;

export interface ViewerState {
  scale: number;
  tool: DrawTool;
  viewMode: "single" | "scroll";
}

export interface ViewerOptions extends Partial<ViewerState> {
  /** The host creates the document and passes it as `document` (default: the viewer owns it). */
  externalDocument?: boolean;
  /** The host keeps the annotations (`annotations` + `onAnnotationsChange`). */
  controlled?: boolean;
  /** The PDF source: default the fixture PDF's URL; a `File` is what a host with an opened file passes. */
  source?: string | File;
  /** Mount under `<StrictMode>`, which replays effects on the loaded tree. */
  strict?: boolean;
  /**
   * Mount the viewer in one scrolling container of this height (CSS px), the
   * way a host stacks the pages in a shared scroller (`scroller()` returns it).
   */
  scrollerHeight?: number;
}

/** The fixture PDF as a `File`, the way a host that let the user open one holds it. */
export async function fixturePdfFile(): Promise<File> {
  const bytes = await (await fetch(pdfUrl)).arrayBuffer();
  return new File([bytes], "two-page.pdf", { type: "application/pdf" });
}

/** What the harness heard from the viewer, in order. */
export interface ViewerLog {
  /** `onAnnotationsChange(page, shapes)` (controlled mode only). */
  annotations: Array<{ page: number; shapes: DrawShape[] }>;
  selection: DocumentSelectionChangeEvent[];
  history: DocumentHistoryState[];
}

interface HarnessProps
  extends ViewerState,
    Pick<ViewerOptions, "externalDocument" | "controlled" | "source"> {
  handleRef: React.MutableRefObject<PdfAnnotationViewerHandle | null>;
  docRef: React.MutableRefObject<AnnotationDocument | null>;
  log: ViewerLog;
}

let suspenseGate: Promise<void> | null = null;
let rerenderSuspenseGate: (() => void) | null = null;

/** Suspends while `suspenseGate` is set; part of the harness's Suspense boundary. */
function SuspenseGate(): null {
  const [, tick] = useState(0);
  rerenderSuspenseGate = () => tick((n) => n + 1);
  if (suspenseGate) use(suspenseGate);
  return null;
}

/**
 * Make the harness's Suspense boundary hide the mounted viewer for `ms` and reveal it
 * again, as a lazy page does in a host. React replays the viewer's effects on the reveal.
 */
export async function hideAndRevealViewer(ms = 100): Promise<void> {
  const gate = new Promise<void>((resolve) =>
    setTimeout(() => {
      suspenseGate = null;
      resolve();
    }, ms)
  );
  suspenseGate = gate;
  rerenderSuspenseGate?.();
  await gate;
  // Let React retry the boundary and the PDF settle.
  await new Promise((resolve) => setTimeout(resolve, 300));
}

function Harness(props: HarnessProps): React.ReactElement {
  const {
    scale,
    tool,
    viewMode,
    externalDocument,
    controlled,
    source = pdfUrl,
    handleRef,
    docRef,
    log,
  } = props;
  const [annotations, setAnnotations] = useState<Map<number, DrawShape[]>>(
    () => new Map()
  );
  // The host's document: its tool is the host's to set, the viewer must leave it alone.
  const hostDocument = useAnnotationDocument({ tool });

  return (
    <Suspense fallback={null}>
      <SuspenseGate />
      <PdfAnnotationViewer
      ref={(handle) => {
        handleRef.current = handle;
        docRef.current = handle ? handle.getDocument() : null;
      }}
      source={source}
      scale={scale}
      viewMode={viewMode}
      pageGap={40}
      document={externalDocument ? hostDocument : undefined}
      tool={externalDocument ? undefined : tool}
      annotations={controlled ? annotations : undefined}
      onAnnotationsChange={
        controlled
          ? (page, shapes) => {
              log.annotations.push({ page, shapes });
              setAnnotations((prev) => new Map(prev).set(page, shapes));
            }
          : undefined
      }
      onSelectionChange={(event) => log.selection.push(event)}
      onHistoryChange={(state) => log.history.push(state)}
      className="viewer-root"
      />
    </Suspense>
  );
}

export interface MountedViewer {
  /** The document behind both pages (`getDocument()` of the viewer). */
  doc: AnnotationDocument;
  handle: PdfAnnotationViewerHandle;
  log: ViewerLog;
  /** The annotation canvas of a page (in single mode: only the shown page has one). */
  canvas(page: PageNumber): HTMLCanvasElement;
  /** The element that contains all pages (the document root). */
  root(): HTMLElement;
  /** The element the viewer is mounted in (the shared scroller with `scrollerHeight`). */
  scroller(): HTMLElement;
  /** Re-render with a new tool, scale or view mode. */
  update(next: Partial<ViewerState>): Promise<void>;
  /** Wait until the annotation layer of a page is live (after a page change). */
  waitForPage(page: PageNumber): Promise<void>;
  unmount(): void;
}

export async function until<T>(read: () => T | null | undefined | false): Promise<T> {
  const deadline = Date.now() + 15000;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("viewer fixture: timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** Mount the viewer into `document.body` and wait until the PDF is rendered and its layers are live. */
export async function mountViewer(options: ViewerOptions = {}): Promise<MountedViewer> {
  const host = document.createElement("div");
  if (options.scrollerHeight !== undefined) {
    host.style.height = `${options.scrollerHeight}px`;
    host.style.overflowY = "auto";
    host.style.width = "fit-content";
  }
  document.body.appendChild(host);
  const root: Root = createRoot(host);

  const log: ViewerLog = { annotations: [], selection: [], history: [] };
  const handleRef: HarnessProps["handleRef"] = { current: null };
  const docRef: HarnessProps["docRef"] = { current: null };
  let state: ViewerState = {
    scale: options.scale ?? 1,
    tool: options.tool ?? "rect",
    viewMode: options.viewMode ?? "scroll",
  };

  const render = (): void => {
    const harness = (
      <Harness
        {...state}
        externalDocument={options.externalDocument}
        controlled={options.controlled}
        source={options.source}
        handleRef={handleRef}
        docRef={docRef}
        log={log}
      />
    );
    root.render(options.strict ? <StrictMode>{harness}</StrictMode> : harness);
  };

  const canvasOf = (page: PageNumber): HTMLCanvasElement | null => {
    const pdfPage = host.querySelector(`.react-pdf__Page[data-page-number="${page}"]`);
    return (
      pdfPage?.parentElement?.querySelector<HTMLCanvasElement>(
        "canvas:not(.react-pdf__Page__canvas)"
      ) ?? null
    );
  };

  const pagesOf = (viewMode: ViewerState["viewMode"]): PageNumber[] =>
    viewMode === "scroll" ? [1, 2] : [handleRef.current?.getCurrentPage() === 2 ? 2 : 1];

  const settled = (): boolean => {
    const doc = docRef.current;
    if (!doc || !handleRef.current) return false;
    // The tool reaches the document by an effect after mount
    if (doc.tool !== state.tool) return false;
    return pagesOf(state.viewMode).every((page) => canvasOf(page) !== null);
  };

  render();
  await until(settled);

  return {
    get doc() {
      return docRef.current as AnnotationDocument;
    },
    get handle() {
      return handleRef.current as PdfAnnotationViewerHandle;
    },
    log,
    canvas: (page) => {
      const canvas = canvasOf(page);
      if (!canvas) throw new Error(`no annotation canvas for page ${page}`);
      return canvas;
    },
    root: () => host.querySelector<HTMLElement>(".viewer-root")!,
    scroller: () => host,
    update: async (next) => {
      state = { ...state, ...next };
      render();
      await until(settled);
      // Let the PDF re-render and any resize settle.
      await new Promise((resolve) => setTimeout(resolve, 150));
    },
    waitForPage: async (page) => {
      await until(() => canvasOf(page));
      await new Promise((resolve) => setTimeout(resolve, 100));
    },
    unmount: () => {
      root.unmount();
      host.remove();
    },
  };
}
