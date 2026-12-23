"use client";

/**
 * The studio's controller: owns every piece of state, wires the Doodl memo canvas and the per-page PDF
 * annotation layers, and hands the chrome one `StudioApi` (see types.ts). The surfaces (memo-doc.tsx,
 * pdf-doc.tsx) get the `internal` bundle.
 */

import {
  createFromShapes,
  DEFAULT_MARKER_SETTINGS,
  DEFAULT_SHAPE_STYLE,
  DEFAULT_TEXT_HIGHLIGHT_STYLE,
  getShapeBounds,
  isEditableKeyboardTarget,
  resolveBehavior,
  setMarkerSettings,
  type DrawShape,
  type DrawTool,
  type MarkerSettings,
  type ShapeStyle,
} from "@n-uf/doodl";
import type { DoodlRef, PageAnnotationController } from "@n-uf/doodl-react";
import {
  getAnnotationTextLayersByPage,
  PDF_TEXT_LAYER_SELECTOR,
  useCyclingFitMode,
  usePdfAnnotations,
  usePdfFind,
  usePdfViewportScale,
  type PdfSource,
} from "@n-uf/doodl-react-pdf";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { flushSync } from "react-dom";
import { useStudio } from "@/components/providers";
import { documentKey, fileFingerprint, whyNot, type DrawingDocument, type PlacedShape } from "@/lib/drawings";
import { followDesktopLook, studioStorage } from "@/lib/preview-frame";
import { RESET_LAYOUT_EVENT } from "./use-floating-layout";
import { DEFAULT_SAMPLE, SAMPLE_PDFS } from "./samples";
import { leastScroll } from "./mark-nav";
import { mergePrefs, readShowText } from "./mark-text";
import { fadeIn } from "./motion";
import { NARROW_QUERY, PHONE_QUERY, SIDEWAYS_QUERY, useMediaQuery } from "./use-media-query";
import { isWriting } from "./use-escape";
import { useSavedDrawings } from "./use-saved-drawings";
import {
  type DocKind,
  FONT_FAMILIES,
  type FlashRect,
  type ImportResult,
  type PanelTab,
  type PdfView,
  type ShapeEntry,
  type SpaceId,
  type StudioApi,
  type TextStyleChoice,
  type ThemeMode,
} from "./types";

const SAMPLE_PDF = DEFAULT_SAMPLE.path;
const SAMPLE_PDF_NAME = DEFAULT_SAMPLE.name;
/** How many of the visitor's own PDFs can be open at once, besides the samples (the list in the sidebar scrolls, but does not grow without end). */
const MAX_PDFS = 8;

interface PdfDocEntry {
  id: string;
  name: string;
  source: PdfSource;
  /** what a drawing saved from it remembers */
  document: DrawingDocument;
  /** opened by the user (can be closed); the sample cannot */
  own: boolean;
  /** the marks while another PDF is shown */
  marks: Map<number, DrawShape[]> | null;
  page: number;
  /** last time it was shown (ms) */
  used: number;
  /** size label of a sample (tooltip) */
  label?: string;
}
const WEB: DrawingDocument = { kind: "web" };
const PREFS_KEY = "doodl-studio-prefs";
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const MEMO_SELECTOR = "[data-text-layer]";
const PDF_SELECTOR = ".react-pdf__Page__textContent";

/** The Space default look: blue ink with a light fill. */
const BASE_STYLE: ShapeStyle = { ...DEFAULT_SHAPE_STYLE, stroke: "#2f6df6", fill: "#2f6df6", fillOpacity: 0.18, strokeWidth: 2 };

const SHAPE_LABELS: Record<string, string> = {
  "text-highlight": "Highlight",
  rect: "Rectangle",
  ellipse: "Ellipse",
  polygon: "Polygon",
  freehand: "Freehand",
  text: "Text",
};

const TOOL_KEYS: Record<string, DrawTool> = {
  v: "select",
  r: "rect",
  o: "ellipse",
  p: "polygon",
  f: "freehand",
  t: "text",
  m: "text-highlight",
  u: "text-unhighlight",
};

/** Everything the document surfaces need beyond the chrome API. */
export interface StudioInternal {
  doodlRef: MutableRefObject<DoodlRef | null>;
  deskRef: MutableRefObject<HTMLDivElement | null>;
  cardRef: MutableRefObject<HTMLDivElement | null>;
  fileInputRef: MutableRefObject<HTMLInputElement | null>;
  onFile: (file: File | undefined) => void;
  isNarrow: boolean;
  /** A phone held upright. */
  isPhone: boolean;
  /** A phone held sideways. */
  isSideways: boolean;
  // memo
  onMemoShapes: (shapes: DrawShape[]) => void;
  onMemoSelection: (ids: string[]) => void;
  onMemoHistory: (h: { canUndo: boolean; canRedo: boolean }) => void;
  onMemoStyle: (s: ShapeStyle) => void;
  onMemoTool: (t: DrawTool) => void;
  // pdf
  pdfMounted: boolean;
  pdfSource: PdfSource;
  pdfFileKey: number;
  /** changes when the marks are replaced and the pages must forget their undo history */
  pdfMarksKey: number;
  pdfScale: number;
  pdfDims: { width: number; height: number } | null;
  onPdfDims: (d: { width: number; height: number }) => void;
  onPdfLoad: (n: number) => void;
  annotations: Map<number, DrawShape[]>;
  onPageShapes: (page: number, shapes: DrawShape[]) => void;
  onPageHistory: (page: number, h: { canUndo: boolean; canRedo: boolean }) => void;
  getPageRef: (page: number) => MutableRefObject<PageAnnotationController | null>;
  getOverlayShapes: (page: number) => DrawShape[];
  onTextLayer: () => void;
  mergeHighlights: boolean;
  refreshSelection: () => void;
}

/** The desk's height that nothing floats over at the bottom (studio.css: its scroll padding says how much does). */
function clearHeight(desk: HTMLElement): number {
  return desk.getBoundingClientRect().height - (parseFloat(getComputedStyle(desk).scrollPaddingBottom) || 0);
}

/** Drops a polygon under way (the library does that when the tool changes) and the selection. */
function stopWork(canvas: Pick<PageAnnotationController, "getTool" | "setTool" | "select">): void {
  const tool = canvas.getTool();
  canvas.setTool(tool === "select" ? "rect" : "select");
  canvas.setTool(tool);
  canvas.select([]);
}

function clampScale(s: number): number {
  return Math.max(0.25, Math.min(3, s));
}

/** `covered`: the phone view is over the document, so the keys that act on it (tools, pages, undo, delete) do nothing. */
export function useStudioController({ covered = false }: { covered?: boolean } = {}): { api: StudioApi; internal: StudioInternal } {
  // ── refs ────────────────────────────────────────────────────────────────
  const doodlRef = useRef<DoodlRef | null>(null);
  const deskRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pageRefs = useRef(new Map<number, MutableRefObject<PageAnnotationController | null>>());
  const getPageRef = useCallback((page: number) => {
    let r = pageRefs.current.get(page);
    if (!r) {
      r = { current: null };
      pageRefs.current.set(page, r);
    }
    return r;
  }, []);
  const ctrlOf = useCallback((page: number): PageAnnotationController | null => pageRefs.current.get(page)?.current ?? null, []);

  const isNarrow = useMediaQuery(NARROW_QUERY);
  const isPhone = useMediaQuery(PHONE_QUERY);
  const isSideways = useMediaQuery(SIDEWAYS_QUERY);

  // ── chrome state ────────────────────────────────────────────────────────
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [space, setSpaceState] = useState<SpaceId>("dusk");
  const manualSpace = useRef(false);
  // The sidebar starts shown (owner: "show sidebar by default"); hiding it with the button or the \ key is remembered.
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [showText, setShowTextState] = useState(true);
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [toastShown, setToastShown] = useState<{ message: string; keep: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** `keep`: with the Export JSON button, which takes longer to reach */
  const toastWith = useCallback((message: string, keep = false) => {
    setToastShown({ message, keep });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastShown(null), Math.max(keep ? 6000 : 2400, message.length * 60)); // time to read a longer one
  }, []);
  const toast = useCallback((message: string) => toastWith(message), [toastWith]);

  // Saved preferences load after hydration so the server HTML and the first client render agree. A layout effect, so
  // they apply before the browser paints: on a client-side navigation back to the home the inline script in
  // studio.tsx does not run again, and this is what keeps a dark-theme visitor from seeing a light frame.
  useLayoutEffect(() => {
    try {
      const raw = studioStorage().getItem(PREFS_KEY);
      if (!raw) return;
      setShowTextState(readShowText(raw));
      const p = JSON.parse(raw) as { theme?: ThemeMode; space?: SpaceId; collapsed?: boolean };
      if (typeof p.collapsed === "boolean") setCollapsed(p.collapsed);
      if (p.theme === "light" || p.theme === "dark") setTheme(p.theme);
      if (p.space === "dusk" || p.space === "ocean" || p.space === "sage") {
        manualSpace.current = true;
        setSpaceState(p.space);
      }
    } catch {
      /* private mode: preferences simply do not stick */
    }
  }, []);
  const savePrefs = useCallback((patch: { theme?: ThemeMode; space?: SpaceId; collapsed?: boolean; showText?: boolean }) => {
    try {
      const storage = studioStorage();
      storage.setItem(PREFS_KEY, mergePrefs(storage.getItem(PREFS_KEY), patch));
    } catch {
      /* ignore */
    }
  }, []);
  // The phone view's framed copy takes the desktop studio's theme and colour, live (after the stored ones above).
  useLayoutEffect(
    () =>
      followDesktopLook((look) => {
        if (look.theme) setTheme(look.theme);
        if (look.space) {
          manualSpace.current = true;
          setSpaceState(look.space);
        }
      }),
    [],
  );
  const setShowText = useCallback(
    (v: boolean) => {
      setShowTextState(v);
      savePrefs({ showText: v });
    },
    [savePrefs],
  );
  const setCollapsedSaved = useCallback(
    (v: boolean) => {
      setCollapsed(v);
      savePrefs({ collapsed: v });
    },
    [savePrefs],
  );
  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const n: ThemeMode = t === "dark" ? "light" : "dark";
      savePrefs({ theme: n });
      return n;
    });
  }, [savePrefs]);
  const setSpace = useCallback(
    (s: SpaceId) => {
      manualSpace.current = true;
      setSpaceState(s);
      savePrefs({ space: s });
    },
    [savePrefs],
  );

  // ── documents ───────────────────────────────────────────────────────────
  const [doc, setDoc] = useState<DocKind>("memo");
  const [pdfMounted, setPdfMounted] = useState(false);
  const [pdfSource, setPdfSource] = useState<PdfSource>(SAMPLE_PDF);
  const [pdfName, setPdfName] = useState(SAMPLE_PDF_NAME);
  const [pdfIsOwn, setPdfIsOwn] = useState(false);
  const [pdfFileKey, setPdfFileKey] = useState(0);

  // ── tools & style ───────────────────────────────────────────────────────
  const [tool, setToolState] = useState<DrawTool>("select");
  const [style, setStyleState] = useState<ShapeStyle>({ ...BASE_STYLE });
  const shapeStyleRef = useRef<ShapeStyle>({ ...BASE_STYLE });

  const styleRef = useRef<ShapeStyle>({ ...BASE_STYLE });
  const toolRef = useRef<DrawTool>("select");
  const applyStyle = useCallback((next: ShapeStyle) => {
    styleRef.current = next;
    setStyleState(next);
    doodlRef.current?.setStyle(next);
  }, []);

  const setTool = useCallback(
    (t: DrawTool) => {
      toolRef.current = t;
      setToolState(t);
      doodlRef.current?.setTool(t);
      if (t === "text-highlight") applyStyle({ ...DEFAULT_TEXT_HIGHLIGHT_STYLE });
      else if (t === "text") {
        // Notes are plain filled text (an outline would make them bold and squashed): the line colour becomes the text colour.
        const base = shapeStyleRef.current;
        applyStyle({ ...base, fill: base.stroke && base.stroke !== "none" ? base.stroke : "#2f6df6", fillOpacity: 1, stroke: "none", strokeWidth: 0 });
      } else applyStyle({ ...shapeStyleRef.current });
    },
    [applyStyle],
  );
  const setStyle = useCallback(
    (patch: Partial<ShapeStyle>) => {
      const next = { ...styleRef.current, ...patch };
      // the remembered shape style is the one of the drawing tools, not of the marker or the text note
      if (toolRef.current !== "text-highlight" && toolRef.current !== "text") shapeStyleRef.current = next;
      applyStyle(next);
      styleSelectedRef.current(patch);
    },
    [applyStyle],
  );
  // The style bar also restyles what is selected ("the shape follows at once"; the library's setStyle only sets the style
  // of the next shape). The edits are gathered for a moment so dragging a slider is one history step, not fifty.
  const styleSelectedRef = useRef<(patch: Partial<ShapeStyle>) => void>(() => {});
  const selIdsRef = useRef<string[]>([]);
  const entriesRef = useRef<ShapeEntry[]>([]);
  const docKindRef = useRef<DocKind>("memo");
  const stylePatchRef = useRef<{ patch: Partial<ShapeStyle>; timer: ReturnType<typeof setTimeout> | null }>({ patch: {}, timer: null });

  // ── text notes' font ────────────────────────────────────────────────────
  // The picker's choice is the library's text style for the next note (<Doodl textStyle>, <PdfAnnotationPage textStyle>); the colour is the
  // line colour, which the library follows while no text colour is set. A note that is already placed is changed here:
  // the library's text style applies to the next note only.
  const [textStyle, setTextStyleState] = useState<TextStyleChoice>({ family: FONT_FAMILIES[0]!.family, size: 16 });
  const textStyleRef = useRef(textStyle);
  const restyleText = useCallback(
    (kind: DocKind, page: number | undefined, ids: string[], font: TextStyleChoice) => {
      if (!ids.length) return;
      queueMicrotask(() => {
        const patch = { fontFamily: font.family, fontSize: font.size };
        const updates = ids.map((id) => ({ id, updates: patch as Partial<DrawShape> }));
        if (kind === "memo") doodlRef.current?.doodl?.updateShapes(updates);
        else if (page !== undefined) ctrlOf(page)?.updateShapes(updates);
      });
    },
    [ctrlOf],
  );

  styleSelectedRef.current = (patch) => {
    const st = stylePatchRef.current;
    st.patch = { ...st.patch, ...patch };
    if (st.timer) clearTimeout(st.timer);
    st.timer = setTimeout(() => {
      const merged = st.patch;
      st.patch = {};
      st.timer = null;
      const ids = selIdsRef.current;
      if (!ids.length) return;
      // a note is plain filled text: the line colour is its colour, and it has no outline to widen
      const styled = (sh: DrawShape): ShapeStyle => {
        if (sh.type !== "text") return { ...sh.style, ...merged };
        const { stroke, strokeWidth: _w, ...rest } = merged;
        return { ...sh.style, ...rest, ...(stroke !== undefined && rest.fill === undefined ? { fill: stroke } : {}) };
      };
      // one call per document or page: the library makes it one undo step and keeps the selection
      if (docKindRef.current === "memo") {
        const live = doodlRef.current?.shapes ?? [];
        doodlRef.current?.doodl?.updateShapes(
          ids.flatMap((id) => {
            const sh = live.find((s) => s.id === id);
            return sh ? [{ id, updates: { style: styled(sh) } as Partial<DrawShape> }] : [];
          }),
        );
      } else {
        const pages = new Map<number, Set<string>>();
        for (const e of entriesRef.current) if (e.page !== undefined && ids.includes(e.shape.id)) (pages.get(e.page) ?? pages.set(e.page, new Set()).get(e.page)!).add(e.shape.id);
        for (const [page, set] of pages) {
          const c = ctrlOf(page);
          if (!c) continue;
          c.updateShapes(c.getShapes().filter((sh) => set.has(sh.id)).map((sh) => ({ id: sh.id, updates: { style: styled(sh) } as Partial<DrawShape> })));
        }
      }
    }, 120);
  };

  // ── memo shapes ─────────────────────────────────────────────────────────
  const [memoShapes, setMemoShapes] = useState<DrawShape[]>([]);
  const [memoSel, setMemoSel] = useState<string[]>([]);
  const [memoHist, setMemoHist] = useState({ canUndo: false, canRedo: false });

  // ── PDF state ───────────────────────────────────────────────────────────
  const { annotations, setPageAnnotations, clearAllAnnotations, importAnnotations } = usePdfAnnotations();
  const [pdfDims, setPdfDims] = useState<{ width: number; height: number } | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [page, setPageState] = useState(1);
  const [view, setViewState] = useState<PdfView>("scroll");
  const [pdfSel, setPdfSel] = useState<string[]>([]);
  const [pageHist, setPageHist] = useState<Record<number, { canUndo: boolean; canRedo: boolean }>>({});
  const lastEdited = useRef(1);
  const [textVersion, setTextVersion] = useState(0);
  const textBump = useRef<number | null>(null);
  const onTextLayer = useCallback(() => {
    if (textBump.current !== null) return;
    textBump.current = window.setTimeout(() => {
      textBump.current = null;
      setTextVersion((v) => v + 1);
    }, 120);
  }, []);
  // Text is read from where it stands on screen, so what was read while the phone view scaled the document back is read
  // again once it stands full size (phone-view.css: 0.4 s).
  const wasCovered = useRef(false);
  useEffect(() => {
    if (covered) {
      wasCovered.current = true;
      return;
    }
    if (!wasCovered.current) return;
    const t = setTimeout(() => {
      wasCovered.current = false;
      setTextVersion((v) => v + 1);
    }, 450);
    return () => clearTimeout(t);
  }, [covered]);

  const viewport = usePdfViewportScale({
    pageSize: pdfDims,
    containerRef: deskRef,
    initialScale: 1,
    minScale: 0.25,
    maxScale: 3,
    step: 0.25,
    // sideways nothing floats over the page, so it may use nearly all of the desk
    padding: isSideways ? { width: 16, height: 16 } : { width: 56, height: 64 },
  });
  const fitCycle = useCyclingFitMode(viewport, { initialMode: "width", applyInitialFit: false });
  const scale = viewport.scale;

  const setScale = viewport.setScale;
  const zoomIn = useCallback(
    () => setScale(clampScale(ZOOM_STEPS.find((s) => s > scale + 0.001) ?? scale + 0.25)),
    [scale, setScale],
  );
  const zoomOut = useCallback(
    () => setScale(clampScale([...ZOOM_STEPS].reverse().find((s) => s < scale - 0.001) ?? scale - 0.25)),
    [scale, setScale],
  );
  const zoomReset = viewport.resetZoom;

  // On a narrow screen the first PDF opens fitted to its width.
  const autoFitDone = useRef(false);
  useEffect(() => {
    if (autoFitDone.current || !pdfDims || !deskRef.current) return;
    autoFitDone.current = true;
    if (isSideways || deskRef.current.clientWidth < 720) viewport.fitWidth();
  }, [pdfDims, viewport, isSideways]);

  const scrollToPage = useCallback((n: number, smooth = true) => {
    const desk = deskRef.current;
    const el = desk?.querySelector<HTMLElement>(`.pcont[data-pn="${n}"]`);
    if (!desk || !el) return;
    const dr = desk.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    // under the PDF bar, where there is one over the desk
    const head = window.matchMedia(SIDEWAYS_QUERY).matches ? 8 : 56;
    desk.scrollTo({ top: desk.scrollTop + (er.top - dr.top) - head, behavior: smooth ? "smooth" : "auto" });
  }, []);
  const goToPage = useCallback(
    (n: number) => {
      const c = Math.max(1, Math.min(n, pageCount || 1));
      setPageState(c);
      if (view === "scroll") requestAnimationFrame(() => scrollToPage(c));
      else if (deskRef.current) deskRef.current.scrollTop = 0;
    },
    [pageCount, view, scrollToPage],
  );
  const setView = useCallback(
    (v: PdfView) => {
      setViewState(v);
      if (v === "scroll") setTimeout(() => scrollToPage(page, false), 60);
    },
    [page, scrollToPage],
  );

  // Scroll view: the current page is the one nearest the top of the desk.
  useEffect(() => {
    const desk = deskRef.current;
    if (!desk || doc !== "pdf" || view !== "scroll") return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const dr = desk.getBoundingClientRect();
      const mid = dr.top + dr.height * 0.4;
      let best = 1;
      let bd = Infinity;
      desk.querySelectorAll<HTMLElement>(".pcont").forEach((p) => {
        const r = p.getBoundingClientRect();
        const d = mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0;
        if (d < bd) {
          bd = d;
          best = Number(p.dataset.pn) || 1;
        }
      });
      setPageState(best);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    desk.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      desk.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [doc, view]);

  // ── find ────────────────────────────────────────────────────────────────
  const [findOpen, setFindOpenState] = useState(false);
  // Zoom or fit changes redraw the text layers, so the find highlights are searched again once the scale settles.
  const [settledScale, setSettledScale] = useState(scale);
  useEffect(() => {
    const t = setTimeout(() => setSettledScale(scale), 350);
    return () => clearTimeout(t);
  }, [scale]);
  // Find searches the pages whose text layer is on screen now (scroll view mounts only the pages near the viewport);
  // the list is rebuilt as pages render, scroll in or change zoom, so usePdfFind searches again.
  const [findPages, setFindPages] = useState<number[]>([]);
  useEffect(() => {
    const desk = deskRef.current;
    const next =
      doc === "pdf" && desk ? [...getAnnotationTextLayersByPage(PDF_TEXT_LAYER_SELECTOR, desk).keys()].sort((a, b) => a - b) : [];
    setFindPages((prev) => (prev.length === next.length && prev.every((p, i) => p === next[i]) ? prev : next));
  }, [doc, view, page, pageCount, settledScale, textVersion]);
  const getFindTextLayer = useCallback((p: number): HTMLElement | null => {
    const desk = deskRef.current;
    if (!desk) return null;
    return getAnnotationTextLayersByPage(PDF_TEXT_LAYER_SELECTOR, desk).get(p) ?? null;
  }, []);
  const getFindScale = useCallback(() => scale, [scale]);
  const find = usePdfFind({ pages: findPages, getTextLayer: getFindTextLayer, getScale: getFindScale });
  const setFindOpen = useCallback(
    (v: boolean) => {
      setFindOpenState(v);
      if (!v) find.clear();
    },
    [find],
  );

  // Locate the active match once per next/previous step (not on every scroll): scroll it to the middle, then ping it.
  const lastLocate = useRef(0);
  useEffect(() => {
    const m = find.activeMatch;
    if (doc !== "pdf" || !m || find.locateToken === lastLocate.current) return;
    lastLocate.current = find.locateToken;
    const desk = deskRef.current;
    if (view === "scroll" && desk) {
      const pageEl = desk.querySelector<HTMLElement>(`.pcont[data-pn="${m.page}"]`);
      const shape = find.getShapesForPage(m.page).find((s) => s.id === m.shapeId);
      if (pageEl && shape) {
        const dr = desk.getBoundingClientRect();
        const pr = pageEl.getBoundingClientRect();
        const b = getShapeBounds(shape);
        const y = desk.scrollTop + (pr.top - dr.top) + (b.y + b.height / 2) * scale;
        desk.scrollTo({ top: Math.max(0, y - clearHeight(desk) / 2), behavior: "smooth" });
      }
    }
    ctrlOf(m.page)?.ping(m.shapeId, { type: "locateFlash" });
  }, [find.locateToken, find.activeMatch, find.getShapesForPage, doc, view, scale, ctrlOf]);

  // ── shapes (entries, counts) ────────────────────────────────────────────
  const pdfEntries = useMemo<ShapeEntry[]>(() => {
    const out: ShapeEntry[] = [];
    [...annotations.keys()]
      .sort((a, b) => a - b)
      .forEach((p) => (annotations.get(p) ?? []).forEach((shape) => out.push({ shape, page: p })));
    return out;
  }, [annotations]);
  const memoEntries = useMemo<ShapeEntry[]>(() => memoShapes.map((shape) => ({ shape })), [memoShapes]);
  const entries = doc === "pdf" ? pdfEntries : memoEntries;
  const selectedIds = doc === "pdf" ? pdfSel : memoSel;
  const selected = useMemo(
    () => (selectedIds.length === 1 ? (entries.find((e) => e.shape.id === selectedIds[0]) ?? null) : null),
    [entries, selectedIds],
  );
  useEffect(() => {
    selIdsRef.current = selectedIds;
    entriesRef.current = entries;
    docKindRef.current = doc;
  }, [selectedIds, entries, doc]);
  // choosing a font changes the selected note too; selecting a note shows its own font
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setTextStyle = useCallback(
    (patch: Partial<TextStyleChoice>) => {
      const next = { ...textStyleRef.current, ...patch };
      textStyleRef.current = next;
      setTextStyleState(next);
      // the placed note follows after a short gather, so dragging the Size slider is one history step, not one per tick
      if (noteTimer.current) clearTimeout(noteTimer.current);
      if (selected && selected.shape.type === "text") {
        const target = { doc, page: selected.page, id: selected.shape.id };
        noteTimer.current = setTimeout(() => {
          noteTimer.current = null;
          restyleText(target.doc, target.page, [target.id], next); // this call's choice, not whatever a later selection set
        }, 120);
      }
    },
    [selected, doc, restyleText],
  );
  const selectedNote = selected && selected.shape.type === "text" ? (selected.shape as unknown as { fontFamily?: string; fontSize?: number }) : null;
  useEffect(() => {
    if (!selectedNote?.fontFamily || !selectedNote.fontSize) return;
    const next = { family: selectedNote.fontFamily, size: selectedNote.fontSize };
    textStyleRef.current = next;
    setTextStyleState(next);
  }, [selectedNote?.fontFamily, selectedNote?.fontSize]);
  const shapeCounts = useMemo(() => {
    const c: Record<number, number> = {};
    annotations.forEach((s, p) => {
      if (s.length) c[p] = s.length;
    });
    return c;
  }, [annotations]);

  const annotationsRef = useRef(annotations);
  // a layout effect: a later one could put these back after showPdf has set the next PDF's
  useLayoutEffect(() => {
    annotationsRef.current = annotations;
  }, [annotations]);
  /** `pdfFileKey` as of the last PDF chosen, which may not be drawn yet */
  const fileKeyNow = useRef(0);

  // ── surface callbacks ───────────────────────────────────────────────────
  const onMemoShapes = useCallback(
    (raw: DrawShape[]) => {
      setMemoShapes(raw.filter((s) => resolveBehavior(s.behavior).persisted));
    },
    [],
  );
  const onMemoSelection = useCallback((ids: string[]) => setMemoSel(ids), []);
  const onMemoHistory = useCallback((h: { canUndo: boolean; canRedo: boolean }) => setMemoHist(h), []);
  const onMemoStyle = useCallback((s: ShapeStyle) => {
    styleRef.current = { ...styleRef.current, ...s };
    setStyleState(styleRef.current);
  }, []);
  const onMemoTool = useCallback((t: DrawTool) => {
    toolRef.current = t;
    setToolState(t);
  }, []);

  // The pages have this with the key of their own PDF, so a change from one that has just left is told apart.
  const onPageShapes = useCallback(
    (p: number, raw: DrawShape[]) => {
      if (pdfFileKey !== fileKeyNow.current) return;
      lastEdited.current = p;
      const shapes = raw.filter((s) => resolveBehavior(s.behavior).persisted);
      const next = new Map(annotationsRef.current);
      if (shapes.length) next.set(p, shapes);
      else next.delete(p);
      annotationsRef.current = next;
      setPageAnnotations(p, shapes);
    },
    [setPageAnnotations, pdfFileKey],
  );
  const onPageHistory = useCallback((p: number, h: { canUndo: boolean; canRedo: boolean }) => {
    setPageHist((prev) => (prev[p]?.canUndo === h.canUndo && prev[p]?.canRedo === h.canRedo ? prev : { ...prev, [p]: h }));
  }, []);
  const onPdfDims = useCallback((d: { width: number; height: number }) => {
    setPdfDims((prev) => (prev && prev.width === d.width && prev.height === d.height ? prev : d));
  }, []);
  const onPdfLoad = useCallback((n: number) => {
    setPageCount(n);
    setPageState((p) => Math.min(p, n));
  }, []);

  const refreshSelection = useCallback(() => {
    requestAnimationFrame(() => {
      const ids: string[] = [];
      pageRefs.current.forEach((r) => {
        const c = r.current;
        if (c) ids.push(...c.getSelectedIds());
      });
      setPdfSel((prev) => (prev.length === ids.length && prev.every((x, i) => x === ids[i]) ? prev : ids));
    });
  }, []);
  // PDF selection has no callback: read it back after pointer / key input on the desk.
  useEffect(() => {
    if (doc !== "pdf") return;
    const desk = deskRef.current;
    if (!desk) return;
    const h = () => refreshSelection();
    // a press on a page drops the selections of the other pages, so there is one selection at a time
    const down = (e: PointerEvent) => {
      const p = Number((e.target as Element | null)?.closest?.<HTMLElement>(".pcont")?.dataset.pn);
      if (!p) return;
      pageRefs.current.forEach((r, q) => {
        if (q !== p) r.current?.select([]);
      });
    };
    desk.addEventListener("pointerdown", down, true);
    desk.addEventListener("pointerup", h);
    window.addEventListener("keyup", h);
    return () => {
      desk.removeEventListener("pointerdown", down, true);
      desk.removeEventListener("pointerup", h);
      window.removeEventListener("keyup", h);
    };
  }, [doc, refreshSelection]);

  // ── history ─────────────────────────────────────────────────────────────
  const pdfCanUndo = Object.values(pageHist).some((h) => h.canUndo);
  const pdfCanRedo = Object.values(pageHist).some((h) => h.canRedo);
  // the page to undo / redo on: the last edited one, then the current one, then any with live history
  const pickPage = useCallback(
    (kind: "canUndo" | "canRedo") => {
      const live = (p: number) => {
        const c = ctrlOf(p);
        return !!c && (kind === "canUndo" ? c.canUndo() : c.canRedo());
      };
      return [lastEdited.current, page, ...Object.keys(pageHist).map(Number)].find(live) ?? null;
    },
    [pageHist, page, ctrlOf],
  );
  // undo / redo / deleteSelected report whether they acted, so a key press is cancelled only when it did something
  const undo = useCallback((): boolean => {
    if (doc === "memo") {
      const r = doodlRef.current;
      if (!r?.canUndo) return false;
      r.undo();
      return true;
    }
    const p = pickPage("canUndo");
    if (p === null) return false;
    ctrlOf(p)?.undo();
    return true;
  }, [doc, pickPage, ctrlOf]);
  const redo = useCallback((): boolean => {
    if (doc === "memo") {
      const r = doodlRef.current;
      if (!r?.canRedo) return false;
      r.redo();
      return true;
    }
    const p = pickPage("canRedo");
    if (p === null) return false;
    ctrlOf(p)?.redo();
    return true;
  }, [doc, pickPage, ctrlOf]);

  // ── shape actions ───────────────────────────────────────────────────────
  const entryOf = useCallback((id: string) => entries.find((e) => e.shape.id === id), [entries]);

  const trySelect = useCallback(
    (id: string, p: number | undefined, tries = 0) => {
      if (p === undefined) {
        doodlRef.current?.doodl?.select([id]);
        setMemoSel([id]);
        return;
      }
      const c = ctrlOf(p);
      if (c) {
        // one selection at a time across pages
        pageRefs.current.forEach((r, q) => {
          if (q !== p) r.current?.select([]);
        });
        c.select([id]);
        refreshSelection();
      } else if (tries < 20) setTimeout(() => trySelect(id, p, tries + 1), 100);
    },
    [ctrlOf, refreshSelection],
  );
  const select = useCallback(
    /** `still`: the caller scrolls to the shape itself, so the page is not scrolled to here. */
    (id: string, still = false) => {
      const e = entryOf(id);
      if (!e) return;
      if (e.page !== undefined && view === "single" && e.page !== page) setPageState(e.page);
      else if (e.page !== undefined && view === "scroll" && !still) scrollToPage(e.page);
      trySelect(id, e.page);
    },
    [entryOf, view, page, scrollToPage, trySelect],
  );

  const remove = useCallback(
    (id: string) => {
      const e = entryOf(id);
      if (!e) return;
      if (e.page === undefined) {
        doodlRef.current?.doodl?.removeShape(id);
        return;
      }
      const c = ctrlOf(e.page);
      if (c) c.removeShape(id);
      else setPageAnnotations(e.page, (annotations.get(e.page) ?? []).filter((s) => s.id !== id));
      setPdfSel((s) => s.filter((x) => x !== id));
    },
    [entryOf, ctrlOf, setPageAnnotations, annotations],
  );
  const deleteSelected = useCallback((): boolean => {
    if (doc === "memo") {
      const r = doodlRef.current;
      if (!r || r.selectedIds.length === 0) return false;
      r.deleteSelected();
      return true;
    }
    if (selectedIds.length === 0) return false;
    // pages with a live layer remove through it; the others are rewritten once per page
    const rest = new Map<number, Set<string>>();
    selectedIds.forEach((id) => {
      const e = entries.find((x) => x.shape.id === id);
      if (!e || e.page === undefined) return;
      const c = ctrlOf(e.page);
      if (c) c.removeShape(id);
      else rest.set(e.page, (rest.get(e.page) ?? new Set()).add(id));
    });
    rest.forEach((ids, p) => setPageAnnotations(p, (annotations.get(p) ?? []).filter((s) => !ids.has(s.id))));
    setPdfSel([]);
    return true;
  }, [doc, selectedIds, entries, ctrlOf, setPageAnnotations, annotations]);
  const clear = useCallback(() => {
    if (doc === "memo") doodlRef.current?.clear();
    else {
      pageRefs.current.forEach((r) => r.current?.clearShapes());
      clearAllAnnotations();
      setPdfSel([]);
    }
  }, [doc, clearAllAnnotations]);

  // ── hover / locate outline ──────────────────────────────────────────────
  const [flashId, setFlashId] = useState<string | null>(null);
  const [flash, setFlash] = useState<FlashRect | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // the outline rect of a shape in `.card` coordinates, from the latest state (callers run in timers)
  const latest = useRef({ entries, view, page, scale });
  useEffect(() => {
    latest.current = { entries, view, page, scale };
  });
  /** `placeholder`: a PDF page that is not drawn yet is measured by the box kept for it. */
  const computeFlashFor = useCallback((id: string | null, placeholder = false): FlashRect | null => {
    const card = cardRef.current;
    if (!id || !card) return null;
    const { entries: es, view: v, page: pg, scale: sc } = latest.current;
    const e = es.find((x) => x.shape.id === id);
    if (!e) return null;
    let origin: HTMLElement | null;
    let z = 1;
    if (e.page === undefined) origin = card.querySelector<HTMLElement>("#memo");
    else {
      if (v === "single" && e.page !== pg) return null;
      origin = card.querySelector<HTMLElement>(`.pcont[data-pn="${e.page}"] .react-pdf__Page`);
      if (!origin && placeholder) origin = card.querySelector<HTMLElement>(`.pcont[data-pn="${e.page}"]`);
      z = sc;
    }
    if (!origin) return null;
    const b = getShapeBounds(e.shape);
    const or = origin.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    return { x: or.left - cr.left + b.x * z - 4, y: or.top - cr.top + b.y * z - 4, w: b.width * z + 8, h: b.height * z + 8 };
  }, []);
  useEffect(() => {
    setFlash(computeFlashFor(flashId));
    const desk = deskRef.current;
    if (!flashId || !desk) return;
    let raf = 0;
    const h = () => {
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; setFlash(computeFlashFor(flashId)); });
    };
    desk.addEventListener("scroll", h, { passive: true });
    return () => desk.removeEventListener("scroll", h);
  }, [flashId, computeFlashFor, entries, view, page, scale]);
  const hover = useCallback((id: string | null) => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setFlashId(id);
  }, []);
  /**
   * Scroll the shape into view: to the middle of the desk, or, when something covers the desk's bottom (`above` says
   * where it starts, in the window), the least that shows the shape above it.
   */
  const reveal = useCallback(
    function show(id: string, above?: () => number, tries = 0) {
      const desk = deskRef.current;
      const card = cardRef.current;
      if (!desk || !card) return;
      const r = computeFlashFor(id, above !== undefined);
      if (!r) {
        if (tries < 15) setTimeout(() => show(id, above, tries + 1), 100);
        return;
      }
      const dr = desk.getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      if (!above) {
        const cy = r.y + r.h / 2 - (dr.top - cr.top) + desk.scrollTop;
        desk.scrollTo({ top: Math.max(0, cy - clearHeight(desk) / 2), behavior: "smooth" });
        return;
      }
      const gap = 8;
      // the PDF bar floats over the desk's top
      const bar = card.querySelector<HTMLElement>(".pdfbar");
      const head = bar && bar.offsetParent !== null ? Math.max(dr.top, bar.getBoundingClientRect().bottom) : dr.top;
      desk.scrollBy({
        top: leastScroll(cr.top + r.y, cr.top + r.y + r.h, head + gap, Math.min(dr.bottom, above()) - gap),
        left: leastScroll(cr.left + r.x, cr.left + r.x + r.w, dr.left + gap, dr.right - gap),
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    },
    [computeFlashFor],
  );
  const locate = useCallback(
    (id: string, above?: () => number) => {
      const e = entryOf(id);
      if (!e) return;
      select(id, above !== undefined);
      setFlashId(id);
      // with a panel over the desk, its new text and height have to be there first
      setTimeout(() => reveal(id, above), above ? 240 : 60);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlashId(null), 1800);
    },
    [entryOf, select, reveal],
  );

  // ── marker FX ───────────────────────────────────────────────────────────
  const [fx, setFxState] = useState<MarkerSettings>({ ...DEFAULT_MARKER_SETTINGS });
  const rerender = useCallback(() => {
    doodlRef.current?.doodl?.render();
    pageRefs.current.forEach((r) => r.current?.render());
  }, []);
  // The latest settings, read outside React's state updater: an updater runs later, during the render, so a draw
  // called right after setFxState would still use the previous values (the canvas ran one change behind the sliders).
  const fxRef = useRef(fx);
  const setFx = useCallback(
    (key: keyof MarkerSettings, value: number) => {
      const next = { ...fxRef.current, [key]: value };
      fxRef.current = next;
      setMarkerSettings(next);
      rerender();
      setFxState(next);
    },
    [rerender],
  );
  const resetFx = useCallback(() => {
    const next = { ...DEFAULT_MARKER_SETTINGS };
    fxRef.current = next;
    setMarkerSettings(next);
    rerender();
    setFxState(next);
  }, [rerender]);

  // ── data / export / save ────────────────────────────────────────────────
  const json = useMemo(() => {
    // the core's own export: versioned, and without temporary shapes (a half-drawn polygon)
    if (doc === "memo") {
      const own = doodlRef.current?.exportJSON();
      return own ?? JSON.stringify({ shapes: memoShapes }, null, 2);
    }
    const pages = [...annotations.entries()]
      .filter(([, shapes]) => shapes.length > 0)
      .sort(([a], [b]) => a - b)
      .map(([pageNumber, shapes]) => ({ pageNumber, shapes }));
    return JSON.stringify({ version: 1, pages }, null, 2);
  }, [doc, memoShapes, annotations]);
  const importJson = useCallback(
    (text: string): ImportResult => {
      const invalid: ImportResult = { ok: false, message: "That is not valid doodl JSON" };
      try {
        if (doc === "memo") {
          // the core reads the file (an older one is converted, invalid shapes are skipped and counted, a newer one throws)
          const instance = doodlRef.current?.doodl;
          if (!instance) return { ok: false, message: "The document is not ready yet" };
          const { dropped } = instance.importJSON(text);
          return { ok: true, dropped };
        }
        return importAnnotations(text) ? { ok: true, dropped: 0 } : invalid;
      } catch (e) {
        // a file from a newer doodl gets the core's own words ("... Update @n-uf/doodl to open it"); anything else is just invalid
        return e instanceof Error && /newer doodl/i.test(e.message) ? { ok: false, message: e.message } : invalid;
      }
    },
    [doc, importAnnotations],
  );
  const exportJson = useCallback(() => {
    const n = entries.length;
    const done = () => toast(`Copied ${n} object${n === 1 ? "" : "s"} to the clipboard`);
    const fallback = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      a.download = "doodl-state.json";
      a.click();
      toast("Saved doodl-state.json");
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(json).then(done, fallback);
    else fallback();
  }, [entries.length, json, toast]);

  // ── doc switching / opening a PDF ───────────────────────────────────────
  /**
   * Commits a text still being typed, as Enter does, before the document or its marks change. By itself the editor would
   * do so 100 ms after it lost the focus, into whatever marks are there by then.
   */
  const settle = useCallback(() => {
    const editor = cardRef.current?.querySelector("[contenteditable]");
    if (editor) flushSync(() => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  }, []);
  /** `doc` as last chosen, which may not be drawn yet */
  const docNow = useRef<DocKind>("memo");
  const openDoc = useCallback(
    (d: DocKind) => {
      settle();
      docNow.current = d;
      setDoc(d);
      if (d === "pdf") setPdfMounted(true);
      if (!manualSpace.current) setSpaceState(d === "pdf" ? "ocean" : "dusk");
      setDrawer(false);
      setFindOpenState(false);
      find.clear();
      setFlashId(null);
      if (d === "pdf") doodlRef.current?.doodl?.select([]);
      if (deskRef.current) {
        deskRef.current.scrollTop = 0;
        deskRef.current.scrollLeft = 0;
      }
    },
    [find, settle],
  );
  const pickFile = useCallback(() => fileInputRef.current?.click(), []);
  // ── the open PDFs ───────────────────────────────────────────────────────
  // One viewer shows one PDF at a time; every opened PDF keeps its marks and page in a snapshot while another is shown.
  // The list is capped (MAX_PDFS): opening one more closes the least recently shown, never the one on screen or the sample.
  const [pdfDocs, setPdfDocs] = useState<PdfDocEntry[]>(() =>
    SAMPLE_PDFS.map((sp) => ({ id: sp.id, name: sp.name, source: sp.path, document: { kind: "sample", id: sp.id }, own: false, marks: null, page: 1, used: 0, label: sp.label })),
  );
  const [activePdfId, setActivePdfId] = useState(DEFAULT_SAMPLE.id);
  // Both are set together with their state, never from it: the next action may come before React has drawn this one.
  const pdfDocsRef = useRef(pdfDocs);
  const activePdfRef = useRef(activePdfId);
  const changePdfDocs = useCallback((docs: PdfDocEntry[]) => {
    pdfDocsRef.current = docs;
    setPdfDocs(docs);
  }, []);
  const pageNow = useRef(1);
  useEffect(() => {
    pageNow.current = page;
  });
  const pdfSeq = useRef(0);

  /** Show `target` in the viewer (its marks restored); the one shown now is snapshotted into `docs` first. */
  const showPdf = useCallback(
    (docs: PdfDocEntry[], target: PdfDocEntry) => {
      settle();
      const now = Date.now();
      const list = docs.map((d) =>
        d.id === activePdfRef.current ? { ...d, marks: new Map(annotationsRef.current), page: pageNow.current, used: now } : d,
      );
      clearAllAnnotations();
      pageRefs.current.clear();
      setPageHist({});
      setPdfSel([]);
      setPdfDims(null);
      setPageCount(0);
      setPageState(target.page);
      autoFitDone.current = false;
      setPdfSource(target.source);
      setPdfName(target.name);
      setPdfIsOwn(target.own);
      setPdfFileKey(++fileKeyNow.current);
      target.marks?.forEach((shapes, p) => setPageAnnotations(p, shapes));
      annotationsRef.current = new Map(target.marks ?? []);
      activePdfRef.current = target.id;
      setActivePdfId(target.id);
      changePdfDocs(list.map((d) => (d.id === target.id ? { ...d, used: now } : d)));
      openDoc("pdf");
    },
    [clearAllAnnotations, setPageAnnotations, changePdfDocs, openDoc, settle],
  );
  const openPdf = useCallback(
    (id: string) => {
      const docs = pdfDocsRef.current;
      const target = docs.find((d) => d.id === id);
      if (!target) return;
      if (id === activePdfRef.current) {
        openDoc("pdf");
        return;
      }
      showPdf(docs, target);
    },
    [showPdf, openDoc],
  );
  const closePdf = useCallback(
    (id: string) => {
      const docs = pdfDocsRef.current;
      const gone = docs.find((d) => d.id === id);
      if (!gone || !gone.own) return; // the sample stays
      const rest = docs.filter((d) => d.id !== id);
      if (id !== activePdfRef.current) {
        changePdfDocs(rest);
        return;
      }
      // the one on screen closes: show the most recently used of the others
      const next = [...rest].sort((x, y) => y.used - x.used)[0]!;
      showPdf(
        docs.filter((d) => d.id !== id),
        next,
      );
    },
    [showPdf, changePdfDocs],
  );

  // ── saved drawings ──────────────────────────────────────────────────────
  const [pdfMarksKey, setPdfMarksKey] = useState(0);
  const activeDocument = pdfDocs.find((d) => d.id === activePdfId)!.document; // it is always in the list
  const openKeys = useMemo(() => [WEB, ...pdfDocs.map((d) => d.document)].map(documentKey), [pdfDocs]);
  const listedPdfs = useMemo(() => pdfDocs.map(({ id, name, own, label, document }) => ({ id, name, own, label, document })), [pdfDocs]);
  const { renameDrawing: renameStored, readDrawing: readStored } = useStudio();
  const activePdfNow = () => pdfDocsRef.current.find((d) => d.id === activePdfRef.current)!.document;
  const chosen = () => (docNow.current === "pdf" ? activePdfNow() : WEB);
  const saved = useSavedDrawings({
    document: doc === "pdf" ? activeDocument : WEB,
    chosen,
    webMarks: memoEntries,
    pdf: activeDocument,
    pdfMarks: pdfEntries,
    openKeys,
    settle,
    ready: doc === "memo" || pageCount > 0,
    show: (target) => {
      const key = documentKey(target);
      if (documentKey(chosen()) === key) return true; // it is there, where the visitor scrolled it to
      const entry = pdfDocsRef.current.find((d) => documentKey(d.document) === key);
      if (target.kind === "web") openDoc("memo");
      else if (entry) openPdf(entry.id);
      return target.kind === "web" || !!entry;
    },
    put: (marks): PlacedShape[] => {
      if (doc === "memo") {
        const canvas = doodlRef.current?.doodl;
        if (!canvas) return [];
        stopWork(canvas);
        canvas.setState(createFromShapes(marks.map((m) => m.shape))); // exactly as stored: setShapes would move marks onto the canvas
        canvas.clearHistory();
        fadeIn(doodlRef.current?.canvas, 260);
        return canvas.getShapes().map((shape) => ({ shape }));
      }
      pageRefs.current.forEach((r) => r.current && stopWork(r.current));
      const next = new Map<number, DrawShape[]>();
      for (const { shape, page: p = 1 } of marks) next.set(p, [...(next.get(p) ?? []), shape]);
      clearAllAnnotations();
      next.forEach((shapes, p) => setPageAnnotations(p, shapes));
      annotationsRef.current = next;
      setPdfSel([]);
      if (pdfCanUndo || pdfCanRedo) {
        setPageHist({});
        setPdfMarksKey((k) => k + 1);
      } else pageRefs.current.forEach((r) => fadeIn(r.current?.getCanvas(), 260));
      return [...next.keys()].sort((a, b) => a - b).flatMap((p) => next.get(p)!.map((shape) => ({ shape, page: p })));
    },
    toast: toastWith,
    dropOffer: () => setToastShown((shown) => (shown?.keep ? null : shown)),
  });
  const { documentChosen, waitingFor, fileChosen } = saved;

  // The name of a drawing is typed in its row of the sidebar's list, so saving shows the list.
  const [naming, setNaming] = useState<{ id: string; fresh: boolean } | null>(null);
  /** `inField`: the visitor is typing elsewhere in the studio, so the focus stays there and the message says what was saved. */
  const save = (inField = false) => {
    const id = saved.save();
    if (id === null) return;
    if (inField) return toast(`Saved “${readStored(id)?.name}”`);
    if (isNarrow) setDrawer(true);
    else if (collapsed) setCollapsedSaved(false);
    setNaming({ id, fresh: true });
  };

  /** Counts what the visitor chose, a file, a document or a drawing: a file that was still being read then gives way. */
  const lastPick = useRef(0);
  const onFile = useCallback(
    async (file: File | undefined) => {
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (!file) return;
      const pick = ++lastPick.current;
      const waiting = waitingFor();
      if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
        toast("That is not a PDF file");
        return;
      }
      const fingerprint = await fileFingerprint(file).catch(() => null);
      if (pick !== lastPick.current) return;
      if (fingerprint === null) {
        toast("That file could not be read");
        return;
      }
      const document: DrawingDocument = { kind: "file", name: file.name, fingerprint };
      if (!fileChosen(document, waiting)) return;
      const open = pdfDocsRef.current.find((d) => documentKey(d.document) === documentKey(document));
      if (open) {
        openPdf(open.id);
        return;
      }
      const entry: PdfDocEntry = { id: `pdf-${++pdfSeq.current}`, name: file.name, source: file, document, own: true, marks: null, page: 1, used: Date.now() };
      let docs = pdfDocsRef.current;
      // at the cap (of the visitor's own PDFs: the samples are not counted), drop the least recently shown one that is not on screen
      if (docs.filter((d) => d.own).length >= MAX_PDFS) {
        const victim = [...docs].filter((d) => d.own && d.id !== activePdfRef.current).sort((x, y) => x.used - y.used)[0];
        if (victim) {
          docs = docs.filter((d) => d.id !== victim.id);
          toast(`Closed ${victim.name} (at most ${MAX_PDFS} of your PDFs stay open)`);
        }
      }
      showPdf([...docs, entry], entry);
    },
    [showPdf, openPdf, waitingFor, fileChosen, toast],
  );

  // ── keyboard ────────────────────────────────────────────────────────────
  const keyState = useRef({ doc, view, page, pageCount, isNarrow, collapsed, covered });
  useEffect(() => {
    keyState.current = { doc, view, page, pageCount, isNarrow, collapsed, covered };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keyState.current;
      const typing = isEditableKeyboardTarget(e.composedPath?.()[0] ?? e.target);
      if (e.key === "Escape") {
        setPanel(null);
        setDrawer(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && k.doc === "pdf" && !k.covered) {
        e.preventDefault();
        setFindOpenState(true);
        return;
      }
      if (typing || e.defaultPrevented) return;
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === "\\" && !k.isNarrow) {
        e.preventDefault();
        setCollapsedSaved(!k.collapsed);
        return;
      }
      if (k.covered) return; // the sidebar stays in the phone view; the document's keys do not act
      if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && !e.isComposing) {
        const t = TOOL_KEYS[e.key.toLowerCase()];
        if (t) {
          e.preventDefault();
          setTool(t);
          return;
        }
      }
      if (k.doc === "pdf" && k.view === "single" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const go = (n: number) => {
          e.preventDefault();
          setPageState(Math.max(1, Math.min(n, k.pageCount || 1)));
        };
        if (e.key === "ArrowLeft" || e.key === "PageUp") go(k.page - 1);
        else if (e.key === "ArrowRight" || e.key === "PageDown") go(k.page + 1);
        else if (e.key === "Home") go(1);
        else if (e.key === "End") go(k.pageCount);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setTool, setCollapsedSaved]);

  // Every Doodl instance (the hidden memo, each mounted PDF page) listens for Undo / Redo / Delete on the window, so a
  // key press would act on all of them. The studio takes these keys first, in the capture phase, and runs them on the
  // open document only.
  const actions = useRef({ undo, redo, deleteSelected, save });
  useEffect(() => {
    actions.current = { undo, redo, deleteSelected, save };
  });
  useEffect(() => {
    const onCapture = (e: KeyboardEvent) => {
      // Save works from a text being typed on the document too (it is part of what is saved), and never opens the browser's
      // own dialog. While a drawing is named, the name takes the key.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
        const target = e.target as Element | null;
        if (target?.closest?.(".docs .ni")) return;
        e.preventDefault();
        if (!e.repeat) actions.current.save(isWriting(target) && !target?.closest("#memo, #pdf"));
        return;
      }
      if (e.defaultPrevented || e.isComposing || isEditableKeyboardTarget(e.composedPath?.()[0] ?? e.target)) return;
      const key = e.key.toLowerCase();
      const mod = e.metaKey || e.ctrlKey;
      let run: (() => boolean) | null = null;
      if (mod && !e.altKey && key === "z") run = e.shiftKey ? actions.current.redo : actions.current.undo;
      else if (mod && !e.altKey && key === "y") run = actions.current.redo;
      else if (!mod && (e.key === "Delete" || e.key === "Backspace")) run = actions.current.deleteSelected;
      if (!run) return;
      // The studio owns these keys outside text fields (editable targets returned above, so a text field's own
      // Backspace and its React handlers are untouched). Other Doodl instances (the hidden memo, every mounted PDF page,
      // also the ones the user cannot see) must never see them: a hidden page that still holds a selection would delete
      // it. No studio control handles Delete or Backspace itself, so stopping them loses nothing. The browser's own
      // action (Backspace, Cmd+Y) is cancelled only when the studio's command acted (develop's "cancel a key only when
      // its command acted").
      e.stopPropagation();
      if (keyState.current.covered) return; // still kept from the hidden instances
      if (run()) e.preventDefault();
    };
    window.addEventListener("keydown", onCapture, true);
    return () => window.removeEventListener("keydown", onCapture, true);
  }, []);

  // Outside clicks close the Data / FX / Shortcuts panel.
  useEffect(() => {
    if (!panel) return;
    const h = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.(".panel, .sbbot .gb")) setPanel(null);
    };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [panel]);

  // A wide screen has no drawer.
  useEffect(() => {
    if (!isNarrow) setDrawer(false);
  }, [isNarrow]);

  // ── API ─────────────────────────────────────────────────────────────────
  const isPdf = doc === "pdf";
  const api: StudioApi = {
    theme,
    toggleTheme,
    space,
    setSpace,
    collapsed,
    setCollapsed: setCollapsedSaved,
    drawer,
    setDrawer,
    showText,
    setShowText,
    panel,
    setPanel,
    toast,
    toastMessage: toastShown?.message ?? null,
    toastKeep: toastShown?.keep ?? false,
    doc,
    docName: isPdf ? pdfName : "doodl.n-uf.com",
    openDoc: (d) => {
      lastPick.current++;
      documentChosen(d === "pdf" ? activePdfNow() : WEB);
      openDoc(d);
    },
    pdfIsOwn,
    pdfName,
    pdfDocs: listedPdfs,
    activePdfId,
    openPdf: (id) => {
      lastPick.current++;
      const entry = pdfDocsRef.current.find((d) => d.id === id);
      if (entry) documentChosen(entry.document);
      openPdf(id);
    },
    closePdf,
    tool,
    setTool,
    style,
    setStyle,
    textStyle,
    setTextStyle,
    entries,
    count: entries.length,
    selectedIds,
    selected,
    shapeLabel: (s) => SHAPE_LABELS[s.type] ?? s.type,
    select,
    locate,
    reveal,
    remove,
    deleteSelected,
    clear,
    hover,
    flash,
    textVersion,
    textScale: isPdf ? scale : 1,
    textLayerSelector: isPdf ? PDF_SELECTOR : MEMO_SELECTOR,
    canUndo: isPdf ? pdfCanUndo : memoHist.canUndo,
    canRedo: isPdf ? pdfCanRedo : memoHist.canRedo,
    undo,
    redo,
    pdf: {
      page,
      pageCount,
      scale,
      view,
      setView,
      fit: {
        label: fitCycle.descriptor.label,
        title:
          fitCycle.descriptor.mode === fitCycle.nextDescriptor.mode
            ? `${fitCycle.descriptor.title} — click to apply`
            : `${fitCycle.descriptor.title} — click for ${fitCycle.nextDescriptor.label.toLowerCase()}`,
        active: fitCycle.isActive,
        canFit: fitCycle.canFit,
        cycle: fitCycle.cycleFit,
      },
      zoomIn,
      zoomOut,
      zoomReset,
      goToPage,
      openPicker: () => {
        saved.anyFile();
        pickFile();
      },
      shapeCounts,
    },
    find,
    findOpen,
    setFindOpen,
    fx,
    setFx,
    resetFx,
    resetLayout: () => window.dispatchEvent(new Event(RESET_LAYOUT_EVENT)),
    json,
    importJson,
    exportJson,
    // (a page that was cleared while the storage was full can be tried again too)
    canSave: !saved.kept && (entries.length > 0 || saved.unsavedHere),
    kept: saved.kept,
    save: () => save(),
    saveDrawing: saved.saveDrawing,
    naming,
    setNaming,
    renameDrawing: (id, name) => {
      const renamed = renameStored(id, name);
      if (!renamed.ok) toast(`Not renamed: ${whyNot(renamed.reason)}`);
    },
    deleteDrawing: saved.removeDrawing,
    restoreDrawing: saved.bringBack,
    openDrawing: (id) => {
      lastPick.current++;
      const outcome = saved.openDrawing(id);
      if (outcome === "needs-file") pickFile(); // in the same press, or the browser refuses
      return outcome;
    },
    openDrawingId: saved.openDrawingId,
    openDrawingName: saved.openDrawingName,
    unsaved: saved.unsavedHere,
    unsavedKeys: saved.unsavedKeys,
    failingIds: saved.failingIds,
  };

  const internal: StudioInternal = {
    doodlRef,
    deskRef,
    cardRef,
    fileInputRef,
    onFile,
    isNarrow,
    isPhone,
    isSideways,
    onMemoShapes,
    onMemoSelection,
    onMemoHistory,
    onMemoStyle,
    onMemoTool,
    pdfMounted,
    pdfSource,
    pdfFileKey,
    pdfMarksKey,
    pdfScale: scale,
    pdfDims,
    onPdfDims,
    onPdfLoad,
    annotations,
    onPageShapes,
    onPageHistory,
    getPageRef,
    getOverlayShapes: find.getShapesForPage,
    onTextLayer,
    mergeHighlights: true,
    refreshSelection,
  };

  return { api, internal };
}
