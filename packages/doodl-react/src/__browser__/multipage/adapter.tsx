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
 *   stage 4  DONE: `mountOnDocument`, two core page views on one `AnnotationDocument` (shared
 *            selection, one gesture lock); `selection()` and the lock tests flipped. A2 (Delete)
 *            stays plain `it`: stage 3's key driver is bound to the root (default scope, calls
 *            `document.command`), nothing more. The harness of `undo-across-pages` (A3 and the
 *            `it.fails` of stages 4 and 5) is kept on `mountPerPageEngines` through
 *            `mountMultiPage(initial, { engine: "pages" })` until stage 5: on the document with
 *            only a bare key driver those tests would flip without the stage 5 focus and scope rules;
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

import { createKeyboardDriver, type DrawShape, type DrawTool } from "@n-uf/doodl";
import React, { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PageAnnotationController } from "../../page-annotation-controller";
import { PageAnnotationLayer } from "../../page-annotation-layer";
import { createAnnotationDocument, createPageView, type PageView } from "./core-internal";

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
export function mountMultiPage(
  initial: Partial<HarnessState> = {},
  options: MountOptions = {},
): Promise<MultiPageHarness> {
  // Stage 4: two core views of one document, but only for the harnesses that are not text and
  // not pinned to the per-page engines (see `MountOptions`).
  // Stage 7: `text: true` moves over with the text driver; stage 5 drops the `engine` option.
  if (!initial.text && options.engine !== "pages") return mountOnDocument(initial);
  return mountPerPageEngines(initial);
}

export interface MountOptions {
  /**
   * `"pages"` keeps the harness on today's one-engine-per-page layers. The key-driven history
   * tests in `undo-across-pages` use it until stage 5: their `it.fails` flip at the later of stages
   * 4 and 5, and stage 4's adapter binds only a bare key driver to the root (no focus rules, no
   * scope rules, which are the stage 5 binder), so on the document they would pass for the wrong
   * reason or fail for another one.
   */
  engine?: "document" | "pages";
}

/**
 * Stage 4: two core page views of ONE `AnnotationDocument`, built by hand in the DOM (no React:
 * stage 8 puts the provider there). The document is the host's store: `pageShapes` reads it, the
 * log is its `shapesChange` events with the origin and the transaction.
 *
 * Keys: stage 3's driver bound to the root, in the default scope (the root, its container, the
 * document), calling `document.command`. That keeps A2 (Delete) and A3 (Ctrl+Z) delivering to the
 * document, nothing more: no focus handling and no gap click (the stage 5 binder).
 */
async function mountOnDocument(initial: Partial<HarnessState>): Promise<MultiPageHarness> {
  const host = document.createElement("div");
  document.body.appendChild(host);

  const outsideInput = document.createElement("input");
  outsideInput.setAttribute("data-testid", "outside-input");
  const outsideArea = document.createElement("div");
  outsideArea.setAttribute("data-testid", "outside-area");
  outsideArea.style.height = "24px";
  const root = document.createElement("div");
  root.setAttribute("data-testid", "doc-root");
  Object.assign(root.style, {
    display: "flex",
    flexDirection: "column",
    gap: `${PAGE_GAP}px`,
    padding: `${ROOT_PADDING}px`,
    width: "fit-content",
  });
  host.append(outsideInput, outsideArea, root);

  let state: HarnessState = {
    scale: initial.scale ?? 1,
    tool: initial.tool ?? "rect",
    page1: initial.page1 ?? true,
    text: false,
  };

  const doc = createAnnotationDocument({ tool: state.tool });
  const log: HostEvent[] = [];
  doc.on("shapesChange", (pageId, shapes, meta) => {
    log.push({
      page: Number(pageId) as PageNumber,
      shapes: shapes as readonly DrawShape[],
      origin: meta.origin,
      ...(meta.transactionId !== null ? { transactionId: meta.transactionId } : {}),
    });
  });
  for (const page of [1, 2] as const) {
    doc.definePage(String(page), { width: PAGE_WIDTH, height: PAGE_HEIGHT });
  }

  const keys = createKeyboardDriver(
    { onCommand: (command) => doc.command(command) },
    { surface: root, pressTarget: root },
  );

  interface Mounted {
    box: HTMLElement;
    canvas: HTMLCanvasElement;
    view: PageView;
  }
  const mounted = new Map<PageNumber, Mounted>();
  const cssSize = (): { width: number; height: number } => ({
    width: Math.round(PAGE_WIDTH * state.scale),
    height: Math.round(PAGE_HEIGHT * state.scale),
  });

  const mountPage = (page: PageNumber): void => {
    if (mounted.has(page)) return;
    const { width, height } = cssSize();
    const box = document.createElement("div");
    box.setAttribute("data-testid", `page-${page}`);
    Object.assign(box.style, {
      position: "relative",
      width: `${width}px`,
      height: `${height}px`,
      background: "#fff",
      boxShadow: "0 0 0 1px #888",
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    Object.assign(canvas.style, { position: "absolute", left: "0", top: "0", display: "block" });
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    box.appendChild(canvas);
    // page 1 goes before page 2, whenever it comes back
    if (page === 1) root.insertBefore(box, root.firstChild);
    else root.appendChild(box);
    const view = createPageView(doc, String(page), canvas, {
      scale: state.scale,
      syncPageSize: false,
    });
    view.setDimensions(width, height);
    mounted.set(page, { box, canvas, view });
  };
  const unmountPage = (page: PageNumber): void => {
    const m = mounted.get(page);
    if (!m) return;
    m.view.destroy();
    m.box.remove();
    mounted.delete(page);
  };

  if (state.page1) mountPage(1);
  mountPage(2);
  await new Promise((resolve) => setTimeout(resolve, 20));

  return {
    log,
    pageShapes: (page) => doc.getPageShapes(String(page)) as readonly DrawShape[],
    selection: () => {
      const sel = doc.getSelection();
      const pages = [...sel.byPage.keys()].map((id) => Number(id) as PageNumber).sort();
      return { ids: [...sel.ids], pages };
    },
    canUndo: () => doc.canUndo(),
    canvas: (page) => {
      const m = mounted.get(page);
      if (!m) throw new Error(`no canvas for page ${page}`);
      return m.canvas;
    },
    textLayer: () => {
      throw new Error("the document harness has no text layers (text: true stays on per-page engines)");
    },
    root: () => root,
    outsideInput: () => outsideInput,
    outsideArea: () => outsideArea,
    update: async (next) => {
      const { scale, tool, page1 } = { ...state, ...next };
      state = { ...state, scale, tool, page1 };
      if (doc.tool !== tool) doc.setTool(tool);
      const { width, height } = cssSize();
      for (const [page, m] of mounted) {
        m.box.style.width = `${width}px`;
        m.box.style.height = `${height}px`;
        m.canvas.style.width = `${width}px`;
        m.canvas.style.height = `${height}px`;
        m.view.setScale(scale);
        m.view.setDimensions(width, height);
        void page;
      }
      if (page1) mountPage(1);
      else unmountPage(1);
      await new Promise((resolve) => setTimeout(resolve, 50));
    },
    unmount: () => {
      keys.destroy();
      for (const page of [...mounted.keys()]) unmountPage(page);
      host.remove();
    },
  };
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
