"use client";

/**
 * The studio's controller: owns every piece of state, wires the Doodl memo canvas and the per-page PDF
 * annotation layers, and hands the chrome one `StudioApi` (see types.ts). The surfaces (memo-doc.tsx,
 * pdf-doc.tsx) get the `internal` bundle.
 */

import {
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
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useStudio } from "@/components/providers";
import { useMediaQuery } from "./use-media-query";
import {
  type DocKind,
  type FlashRect,
  type PanelTab,
  type PdfView,
  type ShapeEntry,
  type SpaceId,
  type StudioApi,
  type ThemeMode,
} from "./types";

export const SAMPLE_PDF = "/AtlasFinancialSystems-BlueForgeSoftwareEng-SoftwareDevelopmentAgreement-SAMPLE_XL.pdf";
const SAMPLE_PDF_NAME = "Agreement.pdf";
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
  isPhone: boolean;
  // memo
  onMemoShapes: (shapes: DrawShape[]) => void;
  onMemoSelection: (ids: string[]) => void;
  onMemoHistory: (h: { canUndo: boolean; canRedo: boolean }) => void;
  onMemoStyle: (s: ShapeStyle) => void;
  onMemoTool: (t: DrawTool) => void;
  memoSize: { w: number; h: number } | null;
  setMemoSize: (s: { w: number; h: number } | null) => void;
  // pdf
  pdfMounted: boolean;
  pdfSource: PdfSource;
  pdfFileKey: number;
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

function clampScale(s: number): number {
  return Math.max(0.25, Math.min(3, s));
}

export function useStudioController(): { api: StudioApi; internal: StudioInternal } {
  const { currentDrawingId, updateDrawing, saveDrawing: persistDrawing } = useStudio();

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

  const isNarrow = useMediaQuery("(max-width:900px)");
  const isPhone = useMediaQuery("(max-width:640px)");

  // ── chrome state ────────────────────────────────────────────────────────
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [space, setSpaceState] = useState<SpaceId>("dusk");
  const manualSpace = useRef(false);
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((m: string) => {
    setToastMessage(m);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMessage(null), 2400);
  }, []);

  // Saved preferences load after hydration so the server HTML and the first client render agree.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as { theme?: ThemeMode; space?: SpaceId };
      if (p.theme === "light" || p.theme === "dark") setTheme(p.theme); // eslint-disable-line react-hooks/set-state-in-effect
      if (p.space === "dusk" || p.space === "ocean" || p.space === "sage") {
        manualSpace.current = true;
        setSpaceState(p.space);
      }
    } catch {
      /* private mode: preferences simply do not stick */
    }
  }, []);
  const savePrefs = useCallback((patch: { theme?: ThemeMode; space?: SpaceId }) => {
    try {
      const cur = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as object;
      localStorage.setItem(PREFS_KEY, JSON.stringify({ ...cur, ...patch }));
    } catch {
      /* ignore */
    }
  }, []);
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

  const setTool = useCallback((t: DrawTool) => {
    setToolState(t);
    doodlRef.current?.setTool(t);
    if (t === "text-highlight") {
      setStyleState({ ...DEFAULT_TEXT_HIGHLIGHT_STYLE });
      doodlRef.current?.setStyle({ ...DEFAULT_TEXT_HIGHLIGHT_STYLE });
    } else if (t === "text") {
      // Notes are plain filled text (an outline would make them bold and squashed): the line colour becomes the text colour.
      const base = shapeStyleRef.current;
      const note = { ...base, fill: base.stroke && base.stroke !== "none" ? base.stroke : "#2f6df6", fillOpacity: 1, stroke: "none", strokeWidth: 0 };
      setStyleState(note);
      doodlRef.current?.setStyle(note);
    } else {
      setStyleState({ ...shapeStyleRef.current });
      doodlRef.current?.setStyle({ ...shapeStyleRef.current });
    }
  }, []);
  const setStyle = useCallback((patch: Partial<ShapeStyle>) => {
    setStyleState((prev) => {
      const next = { ...prev, ...patch };
      doodlRef.current?.setStyle(next);
      if (tool !== "text-highlight") shapeStyleRef.current = next;
      return next;
    });
  }, [tool]);

  // ── memo shapes ─────────────────────────────────────────────────────────
  const [memoShapes, setMemoShapes] = useState<DrawShape[]>([]);
  const [memoSel, setMemoSel] = useState<string[]>([]);
  const [memoHist, setMemoHist] = useState({ canUndo: false, canRedo: false });
  const [memoSize, setMemoSize] = useState<{ w: number; h: number } | null>(null);

  // ── PDF state ───────────────────────────────────────────────────────────
  const { annotations, setPageAnnotations, clearAllAnnotations, exportAnnotations, importAnnotations } = usePdfAnnotations();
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

  const viewport = usePdfViewportScale({
    pageSize: pdfDims,
    containerRef: deskRef,
    initialScale: 1,
    minScale: 0.25,
    maxScale: 3,
    step: 0.25,
    padding: { width: 56, height: 64 },
  });
  const fitCycle = useCyclingFitMode(viewport, { initialMode: "width", applyInitialFit: false });
  const scale = viewport.scale;

  const setScale = viewport.setScale;
  const zoomIn = useCallback(() => setScale(clampScale(ZOOM_STEPS.find((s) => s > scale + 0.001) ?? 2)), [scale, setScale]);
  const zoomOut = useCallback(
    () => setScale(clampScale([...ZOOM_STEPS].reverse().find((s) => s < scale - 0.001) ?? 0.5)),
    [scale, setScale],
  );
  const zoomReset = viewport.resetZoom;

  // On a narrow screen the first PDF opens fitted to its width.
  const autoFitDone = useRef(false);
  useEffect(() => {
    if (autoFitDone.current || !pdfDims || !deskRef.current) return;
    autoFitDone.current = true;
    if (deskRef.current.clientWidth < 720) viewport.fitWidth();
  }, [pdfDims, viewport]);

  const scrollToPage = useCallback((n: number, smooth = true) => {
    const desk = deskRef.current;
    const el = desk?.querySelector<HTMLElement>(`.pcont[data-pn="${n}"]`);
    if (!desk || !el) return;
    const dr = desk.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    desk.scrollTo({ top: desk.scrollTop + (er.top - dr.top) - 56, behavior: smooth ? "smooth" : "auto" });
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
  const findPages = useMemo(
    () => (doc !== "pdf" ? [] : view === "single" ? [page] : Array.from({ length: pageCount }, (_, i) => i + 1)),
    [doc, view, page, pageCount],
  );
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

  // Locate the active match: swap to its page (single view) or scroll its page into view, then flash it.
  useEffect(() => {
    if (doc !== "pdf" || !find.activeMatch) return;
    if (view === "single" && find.activeMatch.page !== page) setPageState(find.activeMatch.page);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per locateToken bump
  }, [find.locateToken]);
  useEffect(() => {
    if (doc !== "pdf" || !find.activeMatch) return;
    const m = find.activeMatch;
    if (view === "single") {
      if (m.page === page) ctrlOf(page)?.ping(m.shapeId, { type: "locateFlash" });
      return;
    }
    const el = deskRef.current?.querySelector<HTMLElement>(`.pcont[data-pn="${m.page}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per locateToken bump
  }, [find.locateToken, page, doc, view]);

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
  const shapeCounts = useMemo(() => {
    const c: Record<number, number> = {};
    annotations.forEach((s, p) => {
      if (s.length) c[p] = s.length;
    });
    return c;
  }, [annotations]);

  // autosave a saved drawing, as the previous studio did
  const autosave = useRef(currentDrawingId);
  useEffect(() => {
    autosave.current = currentDrawingId;
  }, [currentDrawingId]);
  const flatShapes = useMemo(() => entries.map((e) => e.shape), [entries]);
  useEffect(() => {
    if (autosave.current) updateDrawing(autosave.current, flatShapes);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the shapes change
  }, [flatShapes]);

  // ── surface callbacks ───────────────────────────────────────────────────
  const onMemoShapes = useCallback((shapes: DrawShape[]) => setMemoShapes(shapes.filter((s) => resolveBehavior(s.behavior).persisted)), []);
  const onMemoSelection = useCallback((ids: string[]) => setMemoSel(ids), []);
  const onMemoHistory = useCallback((h: { canUndo: boolean; canRedo: boolean }) => setMemoHist(h), []);
  const onMemoStyle = useCallback((s: ShapeStyle) => {
    setStyleState((prev) => ({ ...prev, ...s }));
  }, []);
  const onMemoTool = useCallback((t: DrawTool) => setToolState(t), []);

  const onPageShapes = useCallback(
    (p: number, raw: DrawShape[]) => {
      lastEdited.current = p;
      setPageAnnotations(p, raw.filter((s) => resolveBehavior(s.behavior).persisted));
    },
    [setPageAnnotations],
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
    desk.addEventListener("pointerup", h);
    window.addEventListener("keyup", h);
    return () => {
      desk.removeEventListener("pointerup", h);
      window.removeEventListener("keyup", h);
    };
  }, [doc, refreshSelection]);

  // ── history ─────────────────────────────────────────────────────────────
  const pdfCanUndo = Object.values(pageHist).some((h) => h.canUndo);
  const pdfCanRedo = Object.values(pageHist).some((h) => h.canRedo);
  const pickPage = useCallback(
    (kind: "canUndo" | "canRedo") => {
      if (pageHist[lastEdited.current]?.[kind]) return lastEdited.current;
      if (pageHist[page]?.[kind]) return page;
      const k = Object.keys(pageHist).find((p) => pageHist[Number(p)]?.[kind]);
      return k ? Number(k) : null;
    },
    [pageHist, page],
  );
  const undo = useCallback(() => {
    if (doc === "memo") doodlRef.current?.undo();
    else {
      const p = pickPage("canUndo");
      if (p !== null) ctrlOf(p)?.undo();
    }
  }, [doc, pickPage, ctrlOf]);
  const redo = useCallback(() => {
    if (doc === "memo") doodlRef.current?.redo();
    else {
      const p = pickPage("canRedo");
      if (p !== null) ctrlOf(p)?.redo();
    }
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
        c.select([id]);
        refreshSelection();
      } else if (tries < 20) setTimeout(() => trySelect(id, p, tries + 1), 100);
    },
    [ctrlOf, refreshSelection],
  );
  const select = useCallback(
    (id: string) => {
      const e = entryOf(id);
      if (!e) return;
      if (e.page !== undefined && view === "single" && e.page !== page) setPageState(e.page);
      else if (e.page !== undefined && view === "scroll") scrollToPage(e.page);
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
  const deleteSelected = useCallback(() => {
    if (doc === "memo") doodlRef.current?.deleteSelected();
    else selectedIds.forEach(remove);
  }, [doc, selectedIds, remove]);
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
  const computeFlash = useCallback((): FlashRect | null => {
    if (!flashId) return null;
    const e = entryOf(flashId);
    const card = cardRef.current;
    if (!e || !card) return null;
    let origin: HTMLElement | null;
    let z = 1;
    if (e.page === undefined) origin = card.querySelector<HTMLElement>("#memo");
    else {
      if (view === "single" && e.page !== page) return null;
      origin = card.querySelector<HTMLElement>(`.pcont[data-pn="${e.page}"] .react-pdf__Page`);
      z = scale;
    }
    if (!origin) return null;
    const b = getShapeBounds(e.shape);
    const or = origin.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    return { x: or.left - cr.left + b.x * z - 4, y: or.top - cr.top + b.y * z - 4, w: b.width * z + 8, h: b.height * z + 8 };
  }, [flashId, entryOf, view, page, scale]);
  useEffect(() => {
    setFlash(computeFlash()); // eslint-disable-line react-hooks/set-state-in-effect
    const desk = deskRef.current;
    if (!flashId || !desk) return;
    let raf = 0;
    const h = () => {
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; setFlash(computeFlash()); });
    };
    desk.addEventListener("scroll", h, { passive: true });
    return () => desk.removeEventListener("scroll", h);
  }, [flashId, computeFlash]);
  const hover = useCallback((id: string | null) => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setFlashId(id);
  }, []);
  const locate = useCallback(
    (id: string) => {
      const e = entryOf(id);
      if (!e) return;
      select(id);
      setFlashId(id);
      const go = (tries: number) => {
        const desk = deskRef.current;
        const card = cardRef.current;
        if (!desk || !card) return;
        const r = computeFlash();
        if (!r && tries < 15) return void setTimeout(() => go(tries + 1), 100);
        if (r) {
          const dr = desk.getBoundingClientRect();
          const cr = card.getBoundingClientRect();
          const cy = r.y + r.h / 2 - (dr.top - cr.top) + desk.scrollTop;
          desk.scrollTo({ top: Math.max(0, cy - dr.height / 2), behavior: "smooth" });
        }
      };
      setTimeout(() => go(0), 60);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlashId(null), 1800);
    },
    [entryOf, select, computeFlash],
  );

  // ── marker FX ───────────────────────────────────────────────────────────
  const [fx, setFxState] = useState<MarkerSettings>({ ...DEFAULT_MARKER_SETTINGS });
  const rerender = useCallback(() => {
    doodlRef.current?.doodl?.render();
    pageRefs.current.forEach((r) => r.current?.render());
  }, []);
  const setFx = useCallback(
    (key: keyof MarkerSettings, value: number) => {
      setFxState((prev) => {
        const next = { ...prev, [key]: value };
        setMarkerSettings(next);
        return next;
      });
      rerender();
    },
    [rerender],
  );
  const resetFx = useCallback(() => {
    setFxState({ ...DEFAULT_MARKER_SETTINGS });
    setMarkerSettings(DEFAULT_MARKER_SETTINGS);
    rerender();
  }, [rerender]);

  // ── data / export / save ────────────────────────────────────────────────
  const json = useMemo(() => {
    if (doc === "memo") return JSON.stringify({ shapes: memoShapes }, null, 2);
    return JSON.stringify(JSON.parse(exportAnnotations()), null, 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- exportAnnotations reads a ref; `annotations` is the trigger
  }, [doc, memoShapes, annotations]);
  const importJson = useCallback(
    (text: string): boolean => {
      try {
        if (doc === "memo") {
          const parsed = JSON.parse(text) as { shapes?: unknown };
          if (!parsed || !Array.isArray(parsed.shapes)) return false;
          doodlRef.current?.importJSON(text);
          return true;
        }
        return importAnnotations(text);
      } catch {
        return false;
      }
    },
    [doc, importAnnotations],
  );
  const exportJson = useCallback(() => {
    const n = flatShapes.length;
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
  }, [flatShapes.length, json, toast]);
  const [saveOpen, setSaveOpen] = useState(false);
  const saveDrawing = useCallback(
    (name: string) => {
      persistDrawing(name, flatShapes);
      toast(`Saved “${name}”`);
    },
    [persistDrawing, flatShapes, toast],
  );

  // ── doc switching / opening a PDF ───────────────────────────────────────
  const openDoc = useCallback(
    (d: DocKind) => {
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
    [find],
  );
  const openPicker = useCallback(() => fileInputRef.current?.click(), []);
  const onFile = useCallback(
    (file: File | undefined) => {
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (!file) return;
      if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
        toast("That is not a PDF file");
        return;
      }
      clearAllAnnotations();
      pageRefs.current.clear();
      setPageHist({});
      setPdfSel([]);
      setPdfDims(null);
      setPageCount(0);
      setPageState(1);
      autoFitDone.current = false;
      setPdfSource(file);
      setPdfName(file.name);
      setPdfIsOwn(true);
      setPdfFileKey((k) => k + 1);
      openDoc("pdf");
    },
    [clearAllAnnotations, openDoc, toast],
  );

  // ── keyboard ────────────────────────────────────────────────────────────
  const keyState = useRef({ doc, view, page, pageCount, isNarrow, collapsed });
  useEffect(() => {
    keyState.current = { doc, view, page, pageCount, isNarrow, collapsed };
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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && k.doc === "pdf") {
        e.preventDefault();
        setFindOpenState(true);
        return;
      }
      if (typing || e.defaultPrevented) return;
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === "\\" && !k.isNarrow) {
        e.preventDefault();
        setCollapsed(!k.collapsed);
        return;
      }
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
  }, [setTool]);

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
    if (!isNarrow) setDrawer(false); // eslint-disable-line react-hooks/set-state-in-effect
  }, [isNarrow]);

  // ── API ─────────────────────────────────────────────────────────────────
  const isPdf = doc === "pdf";
  const api: StudioApi = {
    theme,
    toggleTheme,
    space,
    setSpace,
    collapsed,
    setCollapsed,
    drawer,
    setDrawer,
    panel,
    setPanel,
    toast,
    toastMessage,
    doc,
    docName: isPdf ? pdfName : "Sample memo",
    openDoc,
    pdfIsOwn,
    pdfName,
    tool,
    setTool,
    style,
    setStyle,
    entries,
    count: entries.length,
    selectedIds,
    selected,
    shapeLabel: (s) => SHAPE_LABELS[s.type] ?? s.type,
    select,
    locate,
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
      openPicker,
      shapeCounts,
    },
    find,
    findOpen,
    setFindOpen,
    fx,
    setFx,
    resetFx,
    json,
    importJson,
    exportJson,
    canSave: entries.length > 0,
    saveOpen,
    setSaveOpen,
    saveDrawing,
  };

  const internal: StudioInternal = {
    doodlRef,
    deskRef,
    cardRef,
    fileInputRef,
    onFile,
    isNarrow,
    isPhone,
    onMemoShapes,
    onMemoSelection,
    onMemoHistory,
    onMemoStyle,
    onMemoTool,
    memoSize,
    setMemoSize,
    pdfMounted,
    pdfSource,
    pdfFileKey,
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
