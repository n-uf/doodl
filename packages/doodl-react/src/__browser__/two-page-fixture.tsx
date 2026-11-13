/**
 * Two-page fixture for browser tests.
 *
 * Two plain divs stacked with a gap (no PDF), each hosting a
 * `PageAnnotationLayer`, wired the way pdf-n-uf wires its page column: one
 * `AnnotationDocumentProvider` around the page column, the document root on the
 * element that contains all pages, a controlled `shapes` map written back from the
 * document-level `onShapesChange` (so pages that are not mounted are heard too),
 * and the tool set on the document. An `<input>` sits outside the root, like a
 * side panel.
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

export interface FixtureState {
  scale: number;
  tool: DrawTool;
  /** Whether page 1 is mounted (virtualisation drops a page that is far off screen). */
  page1: boolean;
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
  controllerRef: React.MutableRefObject<PageAnnotationController | null>;
}): React.ReactElement {
  const { page, scale, controllerRef } = props;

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
      <PageAnnotationLayer
        pageId={page}
        pageWidth={PAGE_WIDTH}
        pageHeight={PAGE_HEIGHT}
        scale={scale}
        controllerRef={controllerRef}
        style_={{ position: "absolute" }}
      />
    </div>
  );
}

export function TwoPageFixture(props: TwoPageFixtureProps): React.ReactElement {
  const { scale, tool, page1, controllerRefs, docRef, log } = props;
  const [shapes, setShapes] = useState<Map<string, DrawShape[]>>(() => new Map());
  const doc = useAnnotationDocument({
    tool,
    shapes,
    onShapesChange: (pageId, next, meta) => {
      log.push({ page: Number(pageId) as PageNumber, shapes: next, meta });
      setShapes((prev) => new Map(prev).set(pageId, next));
    },
  });
  docRef.current = doc;
  const rootRef = useAnnotationDocumentRoot(doc);

  return (
    <div>
      <input data-testid="outside-input" defaultValue="" />
      <AnnotationDocumentProvider document={doc}>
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
            <Page page={1} scale={scale} controllerRef={controllerRefs[0]} />
          )}
          <Page page={2} scale={scale} controllerRef={controllerRefs[1]} />
        </div>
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
  /** The element that contains all pages (the document root). */
  root(): HTMLElement;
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
    root: () => host.querySelector<HTMLElement>('[data-testid="doc-root"]')!,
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
