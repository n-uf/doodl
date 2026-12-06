/**
 * Two-page fixture for browser tests.
 *
 * Two plain divs stacked with a gap (no PDF), each hosting a
 * `PageAnnotationLayer`, wired the way pdf-n-uf wires its page column: one
 * `AnnotationDocumentProvider` around the page column, the document root on the
 * element that contains all pages, a controlled `shapes` map written back from the
 * document-level `onShapesChange` (so pages that are not mounted are heard too),
 * and the tool set on the document. An `<input>` sits outside the root, like a
 * side panel. With `text: true` each page also has a text layer of plain HTML
 * lines under its annotation layer (for the text-highlight tools).
 */

import type {
  AnnotationDocument,
  DrawShape,
  DrawTool,
  ShapesChangeMeta,
} from "@n-uf/doodl";
import React, { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  AnnotationDocumentProvider,
  useAnnotationDocument,
  useAnnotationDocumentRoot,
} from "../document-annotation";
import { PageAnnotationLayer } from "../page-annotation-layer";
import type { PageAnnotationController } from "../page-annotation-controller";

export const PAGE_WIDTH = 300;
export const PAGE_HEIGHT = 200;
export const PAGE_GAP = 40;

export type PageNumber = 1 | 2;

/** One document-level `onShapesChange` notification. */
export interface FixtureEvent {
  page: PageNumber;
  shapes: DrawShape[];
  meta: ShapesChangeMeta;
}

/** Lines of text on each page of a `text: true` fixture (line k of page n reads "Page n line k text"). */
export const TEXT_LINES = 9;
/** Height of one text line in page units (the lines start 10 units below the page top). */
export const TEXT_LINE_HEIGHT = 20;
export const TEXT_TOP = 10;

export interface FixtureState {
  scale: number;
  tool: DrawTool;
  /** Whether page 1 is mounted (virtualisation drops a page that is far off screen). */
  page1: boolean;
  /** Give each page a text layer (plain HTML lines) for the text-highlight tools. */
  text: boolean;
  /**
   * Lay the text out like a PDF.js text layer: a `.textLayer` with one
   * absolutely positioned span per line (the drag bounds and span validation
   * apply), instead of plain flowing lines.
   */
  positioned: boolean;
  /**
   * Put the pages in one scrolling container of this height (CSS px), the way
   * a viewer stacks its pages in one shared scroller; null: no scroller.
   */
  scrollerHeight: number | null;
  /** The document's history at creation: `false` for a host that keeps its own undo (default: a history). */
  history?: false;
}

export interface TwoPageFixtureProps extends FixtureState {
  controllerRefs: [
    React.MutableRefObject<PageAnnotationController | null>,
    React.MutableRefObject<PageAnnotationController | null>,
  ];
  docRef: React.MutableRefObject<AnnotationDocument | null>;
  /** Every document-level `onShapesChange` notification, in order. */
  log: FixtureEvent[];
}

function Page(props: {
  page: PageNumber;
  scale: number;
  text: boolean;
  positioned: boolean;
  controllerRef: React.MutableRefObject<PageAnnotationController | null>;
}): React.ReactElement {
  const { page, scale, text, positioned, controllerRef } = props;
  const [textLayer, setTextLayer] = useState<HTMLElement | null>(null);
  const lineText = (k: number): string => `Page ${page} line ${k + 1} text`;

  return (
    <div
      data-testid={`page-${page}`}
      style={{
        position: "relative",
        width: Math.round(PAGE_WIDTH * scale),
        height: Math.round(PAGE_HEIGHT * scale),
        background: "#fff",
        boxShadow: "0 0 0 1px #888",
      }}
    >
      {text && positioned && (
        <div
          ref={setTextLayer}
          data-testid={`text-${page}`}
          className="textLayer"
          style={{
            position: "absolute",
            inset: 0,
            overflow: "hidden",
            font: `${14 * scale}px/${TEXT_LINE_HEIGHT * scale}px monospace`,
            color: "#222",
          }}
        >
          {Array.from({ length: TEXT_LINES }, (_, k) => (
            <span
              key={k}
              style={{
                position: "absolute",
                left: 10 * scale,
                top: (TEXT_TOP + k * TEXT_LINE_HEIGHT) * scale,
                whiteSpace: "pre",
              }}
            >
              {lineText(k)}
            </span>
          ))}
        </div>
      )}
      {text && !positioned && (
        <div
          ref={setTextLayer}
          data-testid={`text-${page}`}
          style={{
            position: "absolute",
            inset: 0,
            overflow: "hidden",
            paddingTop: TEXT_TOP * scale,
            paddingLeft: 10 * scale,
            boxSizing: "border-box",
            font: `${14 * scale}px/${TEXT_LINE_HEIGHT * scale}px monospace`,
            whiteSpace: "pre",
            color: "#222",
          }}
        >
          {Array.from({ length: TEXT_LINES }, (_, k) => (
            <div key={k}>{lineText(k)}</div>
          ))}
        </div>
      )}
      <PageAnnotationLayer
        pageId={page}
        pageWidth={PAGE_WIDTH}
        pageHeight={PAGE_HEIGHT}
        scale={scale}
        controllerRef={controllerRef}
        textLayerElement={text ? textLayer : undefined}
        style_={{ position: "absolute" }}
      />
    </div>
  );
}

export function TwoPageFixture(props: TwoPageFixtureProps): React.ReactElement {
  const { scale, tool, page1, text, positioned, scrollerHeight, history, controllerRefs, docRef, log } =
    props;
  const [shapes, setShapes] = useState<Map<string, DrawShape[]>>(() => new Map());
  const doc = useAnnotationDocument({
    tool,
    shapes,
    history,
    onShapesChange: (pageId, next, meta) => {
      log.push({ page: Number(pageId) as PageNumber, shapes: next, meta });
      setShapes((prev) => new Map(prev).set(pageId, next));
    },
  });
  docRef.current = doc;
  const rootRef = useAnnotationDocumentRoot(doc);

  const pages = (
    <div
      ref={rootRef}
      data-testid="doc-root"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: PAGE_GAP,
        padding: 20,
        width: "fit-content",
      }}
    >
      {page1 && (
        <Page
          page={1}
          scale={scale}
          text={text}
          positioned={positioned}
          controllerRef={controllerRefs[0]}
        />
      )}
      <Page
        page={2}
        scale={scale}
        text={text}
        positioned={positioned}
        controllerRef={controllerRefs[1]}
      />
    </div>
  );

  return (
    <div>
      <input data-testid="outside-input" defaultValue="" />
      <AnnotationDocumentProvider document={doc}>
        {scrollerHeight === null ? (
          pages
        ) : (
          <div
            data-testid="scroller"
            style={{ height: scrollerHeight, overflowY: "auto", width: "fit-content" }}
          >
            {pages}
          </div>
        )}
      </AnnotationDocumentProvider>
    </div>
  );
}

export interface MountedFixture {
  /** The shared document behind both pages. */
  doc: AnnotationDocument;
  /** Every document-level `onShapesChange` notification, in order. */
  log: FixtureEvent[];
  /** The controller the layer of that page exposes through `controllerRef`. */
  controller(page: PageNumber): PageAnnotationController;
  /** The canvas element a page's layer currently draws on. */
  canvas(page: PageNumber): HTMLCanvasElement;
  /** A page's text layer (only with `text: true`). */
  textLayer(page: PageNumber): HTMLElement;
  /** The element that contains all pages (the document root). */
  root(): HTMLElement;
  /** The shared scroller around the pages (only with `scrollerHeight`). */
  scroller(): HTMLElement;
  /** The input outside the root (a side panel). */
  outsideInput(): HTMLInputElement;
  /** Re-render with a new tool, scale or page 1 mounted state (what a toolbar, zoom or virtualiser does). */
  update(next: Partial<FixtureState>): Promise<void>;
  unmount(): void;
}

async function until<T>(read: () => T | null | undefined | false): Promise<T> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("fixture: timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Mount the two-page fixture into `document.body` and wait until its layers are live. */
export async function mountTwoPageFixture(
  initial: Partial<FixtureState> = {},
): Promise<MountedFixture> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);

  const log: FixtureEvent[] = [];
  const controllerRefs: TwoPageFixtureProps["controllerRefs"] = [
    { current: null },
    { current: null },
  ];
  const docRef: { current: AnnotationDocument | null } = { current: null };
  let state: FixtureState = {
    scale: initial.scale ?? 1,
    tool: initial.tool ?? "rect",
    page1: initial.page1 ?? true,
    text: initial.text ?? false,
    positioned: initial.positioned ?? false,
    scrollerHeight: initial.scrollerHeight ?? null,
    history: initial.history,
  };

  const render = (): void => {
    root.render(
      <TwoPageFixture
        {...state}
        controllerRefs={controllerRefs}
        docRef={docRef}
        log={log}
      />,
    );
  };

  const canvasOf = (page: PageNumber): HTMLCanvasElement | null =>
    host.querySelector<HTMLCanvasElement>(`[data-testid="page-${page}"] canvas`);

  /** Whether the mounted layers show the state: tool, scale and page 1 present or not. */
  const settled = (): boolean => {
    const pages: PageNumber[] = state.page1 ? [1, 2] : [2];
    for (const page of pages) {
      const c = controllerRefs[page - 1]!.current;
      if (!c || c.getScale() !== state.scale || !canvasOf(page)) return false;
    }
    if (!state.page1 && (controllerRefs[0].current || canvasOf(1))) return false;
    // A text tool makes the document's text-selection driver take each page's text layer.
    if (state.text && (state.tool === "text-highlight" || state.tool === "text-unhighlight")) {
      for (const page of pages) {
        const layer = host.querySelector<HTMLElement>(`[data-testid="text-${page}"]`);
        if (!layer || layer.style.userSelect !== "text") return false;
      }
    }
    // The document's tool is set by an effect after mount.
    return docRef.current?.tool === state.tool;
  };

  render();
  await until(settled);

  return {
    get doc() {
      return docRef.current as AnnotationDocument;
    },
    log,
    controller: (page) => {
      const controller = controllerRefs[page - 1]!.current;
      if (!controller) throw new Error(`no controller for page ${page}`);
      return controller;
    },
    canvas: (page) => {
      const canvas = canvasOf(page);
      if (!canvas) throw new Error(`no canvas for page ${page}`);
      return canvas;
    },
    textLayer: (page) => {
      const layer = host.querySelector<HTMLElement>(`[data-testid="text-${page}"]`);
      if (!layer) throw new Error(`no text layer for page ${page}`);
      return layer;
    },
    root: () => host.querySelector<HTMLElement>('[data-testid="doc-root"]')!,
    scroller: () => {
      const scroller = host.querySelector<HTMLElement>('[data-testid="scroller"]');
      if (!scroller) throw new Error("the fixture has no scroller");
      return scroller;
    },
    outsideInput: () =>
      host.querySelector<HTMLInputElement>('[data-testid="outside-input"]')!,
    update: async (next) => {
      state = { ...state, ...next };
      render();
      await until(settled);
      // Let any resize or remount settle.
      await new Promise((resolve) => setTimeout(resolve, 50));
    },
    unmount: () => {
      root.unmount();
      host.remove();
    },
  };
}
