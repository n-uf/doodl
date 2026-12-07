/**
 * The multi-page test adapter (engine stage 0a).
 *
 * The multi-page tests in this folder are written against the shape the council's ruling
 * gives the engine at the end: several pages that are views of ONE document, which owns the
 * selection, the history, the keyboard and the gesture lock. They talk only to `MultiPageHarness`,
 * a DOM-level interface (canvases, text layers, the root element, document-wide getters), so they
 * name no API that does not exist yet.
 *
 * `mountMultiPage` is the TODAY implementation: one `PageAnnotationLayer` per page, each with its
 * own engine, history and keyboard, and a host that keeps the shapes of every page in one map (what
 * a controlled consumer does). Its document-wide getters report what is observable today, never a
 * made-up answer: `selection()` is the union of the pages' own selections, `canUndo()` is "any
 * page can undo". A later stage swaps THIS FILE'S implementation and the tests, whose `it.fails` it
 * turns green, are flipped to `it` in that same stage. What each stage adds to the adapter:
 *
 *   stage 3  no adapter change. The key arbiter (one per window: the most recently pressed instance
 *            acts on a key, none pressed yet: every instance in scope acts) already works with one
 *            engine per page, so A2 (Delete) and A3 (one Ctrl+Z) flip here, on today's adapter;
 *   stage 4  views on one document: two core page views on one `AnnotationDocument` (shared
 *            selection, one gesture lock); no keys yet, so `selection()` and the lock tests flip.
 *            A2 and A3 are plain `it` from stage 3 on, so this adapter must still deliver Delete
 *            and Ctrl+Z to the document (bind stage 3's key driver to the root in the adapter, or
 *            keep key-driven harnesses on `mountPerPageEngines` until stage 5);
 *   stage 5  the key binding: the document root takes the keys (root scope, focus, gap, outside)
 *            and reports `origin` on `HostEvent`; the cross-page undo order, Delete across pages,
 *            the gap click and the key-scope tests flip (with stage 4, whichever merges second);
 *   stage 7  the text driver: the document's text-selection driver over the pages' text layers;
 *   stage 8  React: the layers inside `AnnotationDocumentProvider` replace the core views.
 *
 * `mountMultiPage` is the one dispatch point. A harness with `text: true` stays on today's
 * per-page layers (`mountPerPageEngines`) until stage 7, because the text guards in
 * `text-cross-page` need Ctrl+Z (stage 5) and the text driver (stage 7): a stage 4 or 5 swap
 * that moved them onto the document would turn those plain `it` guards red. Stage 7 moves
 * `text: true` over, in the same change that flips the text `it.fails`.
 *
 * Nothing in here changes `packages/*\/src` outside this test folder.
 */

import type { DrawShape, DrawTool } from "@n-uf/doodl";
import React, { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PageAnnotationController } from "../../page-annotation-controller";
import { PageAnnotationLayer } from "../../page-annotation-layer";

export const PAGE_WIDTH = 300;
export const PAGE_HEIGHT = 200;
export const PAGE_GAP = 40;
/** Padding of the document root: the strip around the pages is "the gap", outside every page. */
export const ROOT_PADDING = 20;

/** Lines of text on each page of a `text: true` harness (line k of page n reads "Page n line k text"). */
export const TEXT_LINES = 9;
/** Height of one text line in page units (the lines start `TEXT_TOP` units below the page top). */
export const TEXT_LINE_HEIGHT = 20;
export const TEXT_TOP = 10;

export type PageNumber = 1 | 2;

/** One notification the host heard about a page's marks. */
export interface HostEvent {
  page: PageNumber;
  shapes: readonly DrawShape[];
  /** Why it changed (`"user" | "undo" | "redo" | ...`). Not reported by the per-page engines today. */
  origin?: string;
  /** The transaction that changed it; the parts of one multi-page step share it. Not reported today. */
  transactionId?: number;
}

/** What a toolbar, a zoom control or a virtualiser changes after the first render. */
export interface HarnessState {
  scale: number;
  tool: DrawTool;
  /** Whether page 1 is mounted (a viewer drops a page that scrolled far off screen). */
  page1: boolean;
  /** Give each page a text layer (plain HTML lines) for the text-highlight tools. */
  text: boolean;
}

export interface MultiPageHarness {
  /** Every notification the host heard, in order. */
  readonly log: HostEvent[];
  /** The marks of a page as the host holds them (also for a page that is not mounted). */
  pageShapes(page: PageNumber): readonly DrawShape[];
  /** The document-wide selection: its ids and the pages they are on. */
  selection(): { ids: string[]; pages: PageNumber[] };
  /** Whether one undo would do something, anywhere in the document. */
  canUndo(): boolean;
  /** The canvas a page's layer draws on. */
  canvas(page: PageNumber): HTMLCanvasElement;
  /** A page's text layer (only with `text: true`). */
  textLayer(page: PageNumber): HTMLElement;
  /** The element that contains all the pages (the document root). */
  root(): HTMLElement;
  /** An input outside the root, like a side panel. */
  outsideInput(): HTMLInputElement;
  /** Plain, unfocusable space outside the root (the side panel's background). */
  outsideArea(): HTMLElement;
  update(next: Partial<HarnessState>): Promise<void>;
  unmount(): void;
}

interface TodayProps extends HarnessState {
  refs: [
    React.MutableRefObject<PageAnnotationController | null>,
    React.MutableRefObject<PageAnnotationController | null>,
  ];
  shapes: Map<PageNumber, DrawShape[]>;
  onChange(page: PageNumber, shapes: DrawShape[]): void;
}

function Page(props: {
  page: PageNumber;
  scale: number;
  tool: DrawTool;
  text: boolean;
  shapes: DrawShape[];
  controllerRef: React.MutableRefObject<PageAnnotationController | null>;
  onChange(shapes: DrawShape[]): void;
}): React.ReactElement {
  const { page, scale, tool, text, shapes, controllerRef, onChange } = props;
  const [textLayer, setTextLayer] = useState<HTMLElement | null>(null);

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
      {text && (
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
            <div key={k}>{`Page ${page} line ${k + 1} text`}</div>
          ))}
        </div>
      )}
      <PageAnnotationLayer
        pageWidth={PAGE_WIDTH}
        pageHeight={PAGE_HEIGHT}
        scale={scale}
        tool={tool}
        shapes={shapes}
        controllerRef={controllerRef}
        textLayerElement={text ? textLayer : undefined}
        style_={{ position: "absolute" }}
        onShapesChange={onChange}
      />
    </div>
  );
}

function TodayHarness(props: TodayProps): React.ReactElement {
  const { scale, tool, page1, text, refs, shapes, onChange } = props;
  const pageProps = (page: PageNumber) => ({
    page,
    scale,
    tool,
    text,
    shapes: shapes.get(page) ?? [],
    controllerRef: refs[page - 1]!,
    onChange: (next: DrawShape[]) => onChange(page, next),
  });
  return (
    <div>
      <input data-testid="outside-input" defaultValue="" />
      <div data-testid="outside-area" style={{ height: 24 }} />
      <div
        data-testid="doc-root"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: PAGE_GAP,
          padding: ROOT_PADDING,
          width: "fit-content",
        }}
      >
        {page1 && <Page {...pageProps(1)} />}
        <Page {...pageProps(2)} />
      </div>
    </div>
  );
}

async function until<T>(read: () => T | null | undefined | false): Promise<T> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("adapter: timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/**
 * Mount two pages in `document.body` and wait until they are live. Today every harness is two
 * separate engines; see the header for which stage moves which harness onto the document.
 */
export function mountMultiPage(initial: Partial<HarnessState> = {}): Promise<MultiPageHarness> {
  // Stage 4: `if (!initial.text) return mountOnDocument(initial)` (two core views, one document).
  // Stage 7: no condition; `text: true` moves over with the text driver.
  return mountPerPageEngines(initial);
}

/** Today's implementation: one `PageAnnotationLayer` (one engine, history and keyboard) per page. */
async function mountPerPageEngines(
  initial: Partial<HarnessState>,
): Promise<MultiPageHarness> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);

  const log: HostEvent[] = [];
  const shapes = new Map<PageNumber, DrawShape[]>();
  const refs: TodayProps["refs"] = [{ current: null }, { current: null }];
  let state: HarnessState = {
    scale: initial.scale ?? 1,
    tool: initial.tool ?? "rect",
    page1: initial.page1 ?? true,
    text: initial.text ?? false,
  };

  const onChange = (page: PageNumber, next: DrawShape[]): void => {
    log.push({ page, shapes: next });
    shapes.set(page, next);
    render();
  };
  const render = (): void => {
    root.render(
      <TodayHarness
        {...state}
        refs={refs}
        shapes={shapes}
        onChange={onChange}
      />,
    );
  };

  const canvasOf = (page: PageNumber): HTMLCanvasElement | null =>
    host.querySelector<HTMLCanvasElement>(`[data-testid="page-${page}"] canvas`);
  const mounted = (): PageNumber[] => (state.page1 ? [1, 2] : [2]);

  /** Whether the mounted layers show the state: tool, scale, and page 1 present or not. */
  const settled = (): boolean => {
    for (const page of mounted()) {
      const c = refs[page - 1]!.current;
      if (!c || c.getScale() !== state.scale || c.getTool() !== state.tool) return false;
      if (!canvasOf(page)) return false;
    }
    if (!state.page1 && canvasOf(1)) return false;
    return true;
  };

  render();
  await until(settled);

  return {
    log,
    pageShapes: (page) => shapes.get(page) ?? [],
    selection: () => {
      const ids: string[] = [];
      const pages: PageNumber[] = [];
      for (const page of mounted()) {
        const own = refs[page - 1]!.current?.getSelectedIds() ?? [];
        if (own.length > 0) pages.push(page);
        ids.push(...own);
      }
      return { ids, pages };
    },
    canUndo: () => mounted().some((page) => refs[page - 1]!.current?.canUndo() ?? false),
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
    outsideInput: () =>
      host.querySelector<HTMLInputElement>('[data-testid="outside-input"]')!,
    outsideArea: () =>
      host.querySelector<HTMLElement>('[data-testid="outside-area"]')!,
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
