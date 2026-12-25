/**
 * The marks of a document as a reader goes through them: in reading order and by type, with their text.
 *
 * `createMarkIndex` is pure and needs no DOM. `useMarkIndex` also reads the page's text under drawn marks, after the
 * paint and once for each place of a mark.
 */
import { getBoxBounds, resolveBehavior, type Bounds, type DocumentSnapshot, type DoodlDocument, type PageId, type ShapeId } from "@n-uf/doodl";
import { ANNOTATION_TYPE_LABELS, annotationSchema, getAnnotationType, type AnnotationShape } from "@n-uf/doodl-react";
import { createTextLayerIndex, extractTextInShape, type TextLayerIndex } from "@n-uf/doodl/text-layer";
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { MarkEntry, MarkIndex, MarkIndexOptions, MarkText, UseMarkIndexOptions } from "./types";

// ---------------------------------------------------------------------------
// The index
// ---------------------------------------------------------------------------

const labelOf = (kind: string): string => (Object.hasOwn(ANNOTATION_TYPE_LABELS, kind) ? ANNOTATION_TYPE_LABELS[kind]! : kind);

/** The branches of the type tree, in display order: text markups, text, freehand, lines, shapes. */
const BRANCH_ORDER: readonly string[] = ["Highlight", "Underline", "Strikeout", "Squiggly", "Text", "Freehand", "Line / Arrow", "Shapes"];

/** The branches of the type tree that hold several kinds, or a kind this package does not know. */
const branchOf = (kind: string): string =>
  kind === "line" || kind === "arrow" ? "Line / Arrow" : /^(text|freehand)/.test(kind) ? labelOf(kind) : "Shapes";

const compareBranches = (a: string, b: string): number => {
  const rank = (label: string): number => BRANCH_ORDER.indexOf(label) + 1 || Infinity;
  const [first, second] = [rank(a), rank(b)];
  return first === second ? (a < b ? -1 : Number(a > b)) : first - second;
};

/**
 * By page, line, then left to right. Each part is a plain comparison of numbers that were made before the sort, so it is
 * a strict total order: "about as high" is never decided between two marks, where it would not be transitive.
 */
export const compareReadingOrder = (a: MarkEntry, b: MarkEntry): number =>
  a.pageOrder - b.pageOrder || a.lineBandId - b.lineBandId || a.left - b.left || a.top - b.top || (a.id < b.id ? -1 : Number(a.id > b.id));

const numberOf = (pageId: PageId): number | null => (/^[1-9]\d*$/.test(pageId) ? Number(pageId) : null);

const readOwnText = ({ text = "" }: AnnotationShape): MarkText => ({ text, textSource: text ? "shape" : "none" });

/** Where the reading of a mark begins: a text markup of several lines begins on its first. */
const startOf = (shape: AnnotationShape, bounds: Bounds): Bounds =>
  shape.type === "text-markup" ? shape.rects.reduce((first, rect) => (rect.y < first.y || (rect.y === first.y && rect.x < first.x) ? rect : first), shape.rects[0] ?? bounds) : bounds;

/** The marks of a document's pages (`doc.getSnapshot()`). Hidden shapes, and those nobody can select, are no marks. */
export function createMarkIndex(
  { pages }: Pick<DocumentSnapshot<AnnotationShape>, "pages">,
  { pageNumberOf = numberOf, readText = readOwnText }: MarkIndexOptions = {}
): MarkIndex {
  const entries: MarkEntry[] = [];
  const order = [...pages.keys()].map((pageId, at) => ({ pageId, at, pageNumber: pageNumberOf(pageId) }));
  // (pages without a number come last)
  order.sort((a, b) => (a.pageNumber === b.pageNumber ? a.at - b.at : (a.pageNumber ?? Infinity) - (b.pageNumber ?? Infinity)));
  order.forEach(({ pageId, pageNumber }, pageOrder) => {
    const marks = pages.get(pageId)!.flatMap((shape) => {
      const def = annotationSchema.getDef(shape.type);
      if (!def || shape.hidden || !resolveBehavior(shape.behavior).selectable) return [];
      // (without the stroke: a mark that is restyled stays in its place)
      const bounds = getBoxBounds(def.getOBB(shape));
      const { x: left, y: top, height } = startOf(shape, bounds);
      return [{ shape, bounds, left, top, height }];
    });
    marks.sort((a, b) => a.top - b.top || a.left - b.left || (a.shape.id < b.shape.id ? -1 : 1));
    let lineBandId = -1;
    let anchor = -Infinity;
    let line = 0;
    for (const { shape, bounds, left, top, height } of marks) {
      // (the lower of the two: a tall box does not make one line of all that is beside it)
      line = Math.min(line, height);
      if (top - anchor > Math.max(6, 0.45 * line)) {
        lineBandId++;
        anchor = top;
        line = height;
      }
      const type = getAnnotationType(shape);
      const { id } = shape;
      entries.push({ id, shape, type, label: labelOf(type), pageId, pageNumber, bounds, pageOrder, lineBandId, left, top, ...readText(shape, pageId) });
    }
  });
  entries.sort(compareReadingOrder);

  const branches = new Map<string, MarkEntry[]>();
  // (entries are already in reading order, so each branch stays in reading order as entries are appended)
  for (const entry of entries) {
    const label = branchOf(entry.type);
    const list = branches.get(label);
    if (list) list.push(entry);
    else branches.set(label, [entry]);
  }
  return {
    entries,
    groups: [...branches].sort(([a], [b]) => compareBranches(a, b)).map(([label, marks]) => ({ label, entries: marks })),
    byId: new Map(entries.map((entry) => [entry.id, entry])),
  };
}

// ---------------------------------------------------------------------------
// The text of marks
// ---------------------------------------------------------------------------

const prints = new WeakMap<AnnotationShape, string>();

/**
 * All that decides which text is under a mark: its geometry, rounded, and its own text. Not its style, so a colour, an
 * opacity or a zoom reads no text again.
 */
export function getMarkFingerprint(shape: AnnotationShape): string {
  let print = prints.get(shape);
  if (print === undefined) {
    const { style: _style, meta: _meta, behavior: _behavior, groupId: _group, locked: _locked, ...geometry } = shape;
    print = JSON.stringify(geometry, (_key, value: unknown) => (typeof value === "number" ? Math.round(value * 100) / 100 : value));
    prints.set(shape, print);
  }
  return print;
}

export interface MarkTextCache {
  /** What is known of a mark's text. It never reads the DOM. */
  read(shape: AnnotationShape, pageId: PageId): MarkText;
  /** Keeps what was found under a mark, until the mark has another place or the page other words. */
  write(shape: AnnotationShape, pageId: PageId, text: string): void;
  /** Reads the marks whose page has a text layer. `true`: some were read. */
  extract(marks: readonly MarkEntry[], getTextLayer: (pageId: PageId) => HTMLElement | null, scale: number): boolean;
  /** Forgets every text: the pages are those of another file. */
  clear(): void;
  /** Tells of what was written, and of a text layer that changed. */
  notify(): void;
  subscribe(listener: () => void): () => void;
  getVersion(): number;
}

export function createMarkTextCache(): MarkTextCache {
  /** `stale`: the page's words changed since. What was read is shown until it is read again, so no quote blinks. */
  const texts = new Map<PageId, Map<ShapeId, { readonly print: string; readonly text: string; stale?: true }>>();
  /** `pages`: those whose marks were read from the layer. */
  const layers = new WeakMap<HTMLElement, { index: TextLayerIndex | null; scale: number; readonly pages: Set<PageId> }>();
  const listeners = new Set<() => void>();
  let version = 0;
  const notify = (): void => {
    version++;
    listeners.forEach((listener) => listener());
  };
  const write: MarkTextCache["write"] = (shape, pageId, text) => {
    const page = texts.get(pageId) ?? new Map();
    texts.set(pageId, page.set(shape.id, { print: getMarkFingerprint(shape), text }));
  };
  /** One reading of a layer, until its text or its scale is another one. */
  const readLayer = (layer: HTMLElement, pageId: PageId, scale: number): TextLayerIndex => {
    let held = layers.get(layer);
    if (!held) {
      const own = (held = { index: null as TextLayerIndex | null, scale, pages: new Set<PageId>() });
      layers.set(layer, own);
      if (typeof MutationObserver !== "undefined") {
        new MutationObserver(() => {
          own.index = null;
          // (other words may be under its marks now, where these are what they were)
          own.pages.forEach((page) => texts.get(page)?.forEach((found) => void (found.stale = true)));
          notify();
        }).observe(layer, { childList: true, characterData: true, subtree: true });
      }
    }
    held.pages.add(pageId);
    if (held.scale !== scale) held.index = null;
    held.scale = scale;
    return (held.index ??= createTextLayerIndex(layer, { scale, measureGaps: true }));
  };
  return {
    read(shape, pageId) {
      const own = readOwnText(shape);
      const isStale = shape.type === "text-markup" && shape.textStale;
      if (shape.type === "text" || (own.text && !isStale)) return own;
      const found = texts.get(pageId)?.get(shape.id);
      if (found?.print !== getMarkFingerprint(shape) || found.stale) return { text: found?.text || own.text, textSource: "pending" };
      return found.text ? { text: found.text, textSource: "text-layer" } : own;
    },
    write,
    extract(marks, getTextLayer, scale) {
      let isRead = false;
      const open = new Map<PageId, TextLayerIndex | null>();
      for (const { shape, pageId } of marks) {
        if (!open.has(pageId)) {
          const layer = getTextLayer(pageId);
          open.set(pageId, layer && readLayer(layer, pageId, scale));
        }
        const index = open.get(pageId);
        // (a layer without a word is one that is still being filled)
        if (!index?.text.trim()) continue;
        write(shape, pageId, extractTextInShape(index, shape, annotationSchema, { snap: "word" }));
        isRead = true;
      }
      return isRead;
    },
    clear() {
      texts.clear();
      notify();
    },
    notify,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getVersion: () => version,
  };
}

const caches = new WeakMap<DoodlDocument<AnnotationShape>, MarkTextCache>();

/** The one cache of a document, so all that show its marks read each text once. */
export function getMarkTextCache(doc: DoodlDocument<AnnotationShape>): MarkTextCache {
  let cache = caches.get(doc);
  if (!cache) caches.set(doc, (cache = createMarkTextCache()));
  return cache;
}

/**
 * The marks of a document, kept up to date. The text of a drawn mark comes a frame later (`textSource: "pending"` until
 * then): from the page's text layer, or for a page that is not on screen from `hydrateMarkText`. It then stays while the
 * mark is where it is, also when its page goes.
 */
export function useMarkIndex(doc: DoodlDocument<AnnotationShape>, options: UseMarkIndexOptions = {}): MarkIndex {
  const { pageNumberOf, scale = 1, layerVersion } = options;
  const canRead = !!(options.getTextLayer || options.hydrateMarkText);
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const cache = getMarkTextCache(doc);
  const getPages = (): DocumentSnapshot<AnnotationShape>["pages"] => doc.getSnapshot().pages;
  const pages = useSyncExternalStore(doc.subscribe, getPages, getPages);
  const version = useSyncExternalStore(cache.subscribe, cache.getVersion, cache.getVersion);

  const index = useMemo(() => {
    void version;
    return createMarkIndex({ pages }, { pageNumberOf, readText: canRead ? cache.read : undefined });
  }, [pages, version, cache, pageNumberOf, canRead]);

  useEffect(() => {
    const isPending = (entry: MarkEntry): boolean => cache.read(entry.shape, entry.pageId).textSource === "pending";
    const pending = index.entries.filter(({ textSource }) => textSource === "pending");
    if (!pending.length) return;
    const abort = new AbortController();
    const { signal } = abort;
    const run = async (): Promise<void> => {
      const { getTextLayer, hydrateMarkText } = latest.current;
      // (what was read makes a new index, and with it this effect goes on with what is left)
      if (getTextLayer && cache.extract(pending, getTextLayer, scale)) return cache.notify();
      if (!hydrateMarkText) return;
      let isRead = false;
      try {
        for (const pageId of new Set(pending.map((entry) => entry.pageId))) {
          const shapes = pending.filter((entry) => entry.pageId === pageId && isPending(entry)).map(({ shape }) => shape);
          const texts = shapes.length ? await hydrateMarkText(pageId, shapes, signal) : null;
          if (signal.aborted) break;
          for (const shape of texts ? shapes : []) cache.write(shape, pageId, texts!.get(shape.id) ?? "");
          isRead ||= !!texts;
        }
      } catch {
        // (a page that cannot be read, or a file that was closed: its marks keep waiting)
      }
      // (once for all pages: each time is a new index)
      if (isRead) cache.notify();
    };
    const frame = requestAnimationFrame(() => void run());
    return () => {
      cancelAnimationFrame(frame);
      abort.abort();
    };
  }, [index, cache, scale, layerVersion]);

  return index;
}
