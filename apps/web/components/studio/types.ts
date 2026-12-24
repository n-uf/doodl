/**
 * Shared contract of the studio (direction E, "Space").
 *
 * `useStudio` (use-studio.ts) builds one `StudioApi`; every chrome component receives it as `api`
 * and renders from it. Components never touch Doodl instances or PDF state directly.
 */

import type { ShapeStyle } from "@n-uf/doodl";
import type { AnnotationShape, AnnotationToolId } from "@n-uf/doodl-react";
import type { UsePdfFindReturn } from "@n-uf/doodl-react-pdf";
import type { OrganicMarkerSettings } from "@n-uf/doodl/shapes";
import type { DeletedDrawing, DrawingDocument } from "@/lib/drawings";
import type { ClosedOn } from "./drawing-session";

/** The settings of the wavy marker the Marker FX panel changes. */
export type MarkerFx = Required<OrganicMarkerSettings>;

export type ThemeMode = "light" | "dark";
/** The three colour themes (the dots in the sidebar footer). */
export type SpaceId = "dusk" | "ocean" | "sage";
/** The memo (text document) or a PDF (the bundled sample, or a file the visitor opened). */
export type DocKind = "memo" | "pdf";

/** The font choice for text notes (the colour is the style's fill). */
export interface TextStyleChoice {
  family: string;
  size: number;
}

/** Safe generic families: no font is loaded, the browser's own are used. */
export const FONT_FAMILIES: { label: string; family: string }[] = [
  { label: "Sans", family: "sans-serif" },
  { label: "Serif", family: "serif" },
  { label: "Mono", family: "monospace" },
  { label: "Rounded", family: "ui-rounded, 'Arial Rounded MT Bold', 'Varela Round', sans-serif" },
  { label: "Handwriting", family: "cursive" },
];

/** The outcome of the Data panel's Import: loaded (with the count of shapes the core skipped) or refused with a reason. */
export type ImportResult = { ok: true; dropped: number } | { ok: false; message: string };
export type PdfView = "single" | "scroll";
export type PanelTab = "data" | "fx" | "keys";

export const SPACES: { id: SpaceId; name: string; color: string }[] = [
  { id: "dusk", name: "Dusk", color: "#b4689f" },
  { id: "ocean", name: "Ocean", color: "#4a86b8" },
  { id: "sage", name: "Sage", color: "#6f9f84" },
];

/** One shape plus the page it sits on (1-indexed; `undefined` in the memo). */
export interface ShapeEntry {
  shape: AnnotationShape;
  page?: number;
}

/** Page rectangle of a shape in `.card` coordinates (px), used for the hover/locate outline. */
export interface FlashRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfFitState {
  /** "Width" | "Height" | "Page" */
  label: string;
  /** Tooltip, e.g. "Fit width: click for height" */
  title: string;
  /** LED on: current zoom equals this fit mode */
  active: boolean;
  canFit: boolean;
  cycle: () => void;
}

export interface PdfApi {
  /** Current page, 1-indexed (scroll view: the page nearest the top of the desk) */
  page: number;
  pageCount: number;
  /** 1 = 100% */
  scale: number;
  view: PdfView;
  setView: (v: PdfView) => void;
  fit: PdfFitState;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomReset: () => void;
  /** Go to a page: single view swaps the page, scroll view scrolls to it */
  goToPage: (page: number) => void;
  /** Open the system file picker for a PDF */
  openPicker: () => void;
  /** Number of shapes on each page (1-indexed key); pages without shapes are absent */
  shapeCounts: Record<number, number>;
}

export interface StudioApi {
  // ── chrome ──────────────────────────────────────────────────────────────
  theme: ThemeMode;
  toggleTheme: () => void;
  space: SpaceId;
  /** A pick sticks: each document starts with its own space until the visitor picks one */
  setSpace: (s: SpaceId) => void;
  /** Wide screens: sidebar hidden (the `\` key and the buttons toggle it) */
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  /** Narrow screens (<= 900 px): the sidebar is a slide-over drawer */
  drawer: boolean;
  setDrawer: (v: boolean) => void;
  /** Phones: whether the text under the mark has its line in the bottom panel (remembered) */
  showText: boolean;
  setShowText: (v: boolean) => void;
  /** Data / Marker FX / Shortcuts floating panel; `null` = closed */
  panel: PanelTab | null;
  setPanel: (p: PanelTab | null) => void;
  toast: (message: string) => void;
  /** The toast showing right now (auto-clears after about 2.4 s), or `null` */
  toastMessage: string | null;
  /** It is about marks that are saved nowhere, so it offers Export JSON */
  toastKeep: boolean;

  // ── documents ───────────────────────────────────────────────────────────
  doc: DocKind;
  /** Display name of the open document ("doodl.n-uf.com", "Guide.pdf", or the opened file's name) */
  docName: string;
  openDoc: (d: DocKind) => void;
  /** True when the PDF is a file the visitor opened (not the bundled sample) */
  pdfIsOwn: boolean;
  /** Name the PDF row shows in the Documents list */
  pdfName: string;
  /** The open PDFs (the sample first); the one in the viewer is `activePdfId`. `document` matches a drawing's (`documentKey`) */
  pdfDocs: { id: string; name: string; own: boolean; label?: string; document: DrawingDocument }[];
  activePdfId: string;
  /** Show an open PDF (its marks and page come back) */
  openPdf: (id: string) => void;
  /** Close an opened PDF (the sample stays) */
  closePdf: (id: string) => void;

  // ── tools & style ───────────────────────────────────────────────────────
  tool: AnnotationToolId;
  setTool: (t: AnnotationToolId) => void;
  style: ShapeStyle;
  setStyle: (patch: Partial<ShapeStyle>) => void;
  /** Font of the Text tool's notes (and of the selected note): applied by the studio itself for now, see use-studio.ts */
  textStyle: TextStyleChoice;
  setTextStyle: (patch: Partial<TextStyleChoice>) => void;

  // ── shapes ──────────────────────────────────────────────────────────────
  /** Every persisted shape of the open document, in creation order (PDF: across pages, by page) */
  entries: ShapeEntry[];
  count: number;
  selectedIds: string[];
  /** The one selected shape, when exactly one is */
  selected: ShapeEntry | null;
  /** Human name of a shape type: "Rectangle", "Highlight", ... */
  shapeLabel: (shape: AnnotationShape) => string;
  /** Select a shape: switches page / scrolls to it first in a PDF */
  select: (id: string) => void;
  /**
   * Select (when needed), scroll to the shape and outline it for a moment. With `above` (where something covering the
   * bottom starts, in the window) the shape is brought just above it, instead of to the middle.
   */
  locate: (id: string, above?: () => number) => void;
  /** Scroll to the shape without selecting it, as `locate` does */
  reveal: (id: string, above?: () => number) => void;
  remove: (id: string) => void;
  deleteSelected: () => void;
  /** Remove every shape of the open document */
  clear: () => void;
  /** Hover in the explorer outlines the shape on the page; `null` clears it */
  hover: (id: string | null) => void;
  /** Outline to draw in `.card` coordinates, or `null` */
  flash: FlashRect | null;
  /** Bumps whenever PDF text layers render, so the explorer re-extracts shape text */
  textVersion: number;
  /** Render scale the explorer needs for text extraction (PDF zoom; 1 in the memo) */
  textScale: number;
  /** CSS selector of the text layer(s): `[data-text-layer]` (memo) or `.react-pdf__Page__textContent` (PDF) */
  textLayerSelector: string;

  // ── history ─────────────────────────────────────────────────────────────
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;

  // ── PDF ─────────────────────────────────────────────────────────────────
  /** Present in every state; only meaningful while `doc === "pdf"` */
  pdf: PdfApi;
  find: UsePdfFindReturn;
  findOpen: boolean;
  setFindOpen: (v: boolean) => void;

  // ── marker FX, data, export, save ───────────────────────────────────────
  fx: MarkerFx;
  setFx: (key: keyof MarkerFx, value: number) => void;
  resetFx: () => void;
  /** Put every floating element back at its home position and forget the stored positions */
  resetLayout: () => void;
  /** Live JSON of the open document (the doodl state format) */
  json: string;
  /** Load JSON into the open document: how many shapes the core left out, or why nothing was loaded (a newer file says "Update @n-uf/doodl") */
  importJson: (text: string) => ImportResult;
  /** Copy the state JSON to the clipboard and toast */
  exportJson: () => void;
  /** `save` would write or say something: there are marks and no drawing is open, or the open one could not take the last edit */
  canSave: boolean;
  /** The marks on screen are in the open drawing, and so is each further edit */
  kept: boolean;
  /**
   * The Save button and Ctrl/⌘+S: saves the marks as a new drawing named after them, which is then open, shows the list and
   * lets the visitor type another name in place. A failure is told in the toast
   */
  save: () => void;
  /** Save the open document's marks as a new drawing, also beside one that is open. Returns its id; `null`: not saved */
  saveDrawing: (name?: string) => string | null;
  /** The drawing whose name is being typed in the list; `fresh`: it has just been saved */
  naming: { id: string; fresh: boolean } | null;
  setNaming: (naming: { id: string; fresh: boolean } | null) => void;
  renameDrawing: (id: string, name: string) => void;
  /** Delete a drawing; `restoreDrawing` brings back what this returns. `null`: it was not deleted */
  deleteDrawing: (id: string) => RemovedDrawing | null;
  restoreDrawing: (removed: RemovedDrawing) => boolean;
  /**
   * Open a saved drawing on its document. An old one that did not record it is shown on the web document as a copy: no
   * drawing is open then. Marks that are in no drawing are set aside, and come back when the visitor chooses that
   * document. For the visitor's own PDF that is not open, the file picker opens.
   */
  openDrawing: (id: string) => OpenOutcome;
  /** The drawing that edits of the document on screen are saved into, or `null` */
  openDrawingId: string | null;
  openDrawingName: string | null;
  /** The open drawing could not take the last edit, or, without one, the document has marks that are in no drawing */
  unsaved: boolean;
  /** `documentKey` of the documents with marks that are in no drawing */
  unsavedKeys: ReadonlySet<string>;
  /** Drawings that could not take the last edit */
  failingIds: ReadonlySet<string>;
}

/** A deleted drawing, to be brought back. */
export interface RemovedDrawing {
  id: string;
  deleted: DeletedDrawing;
  /** the documents it was open on */
  closedOn: ClosedOn;
}

/**
 * What `openDrawing` did: `opening` (it shows once the document can take marks), or why not. `needs-file`: its PDF is
 * the visitor's own and not open; the drawing opens when they choose that file, and any other is refused.
 * `unknown-document`: a sample that is no longer on the site. The studio toasts each refusal.
 */
export type OpenOutcome = "opening" | "needs-file" | "unknown-document" | "unreadable" | "missing";

/** Label/icon/key of the eight tools, in toolbar order. */
export const TOOLS: { id: AnnotationToolId; name: string; key: string; icon: ToolIconName; hint: string }[] = [
  { id: "select", name: "Select", key: "V", icon: "select", hint: "Select and move shapes" },
  { id: "rect", name: "Rectangle", key: "R", icon: "rect", hint: "Draw a rectangle" },
  { id: "ellipse", name: "Ellipse", key: "O", icon: "ellipse", hint: "Draw an ellipse" },
  { id: "polygon", name: "Polygon", key: "P", icon: "polygon", hint: "Click corners, click the first to close" },
  { id: "freehand", name: "Freehand", key: "F", icon: "freehand", hint: "Draw freely" },
  { id: "text", name: "Text", key: "T", icon: "text", hint: "Click to add a note" },
  { id: "text-highlight", name: "Marker", key: "M", icon: "marker", hint: "Drag across words to highlight" },
  { id: "text-erase", name: "Eraser", key: "U", icon: "unmarker", hint: "Drag across words to remove a highlight" },
];

export type ToolIconName = "select" | "rect" | "ellipse" | "polygon" | "freehand" | "text" | "marker" | "unmarker";

/** Palette of the colour popover (first six are the ink colours of the prototype; the rest fill the 6x2 grid). */
export const INKS = [
  "#2f6df6", "#e5484d", "#f2a516", "#1f9d6b", "#8a5cf6", "#1c1a1e",
  "#e0559a", "#14a3b8", "#7a8b99", "#a56a3a", "#ffc83d", "#ffffff",
];

/** Keyboard shortcuts for the Shortcuts tab: [keys, description]. */
export const SHORTCUTS: [string, string][] = [
  ["V", "Select & move"],
  ["R O P", "Rectangle, ellipse, polygon"],
  ["F", "Freehand"],
  ["T", "Text"],
  ["M", "Marker"],
  ["U", "Eraser"],
  ["⌫", "Delete selected"],
  ["Esc", "Deselect"],
  ["⌘Z", "Undo"],
  ["⇧⌘Z", "Redo"],
  ["⌘S", "Save"],
  ["\\","Hide or show the sidebar"],
];
export const PDF_SHORTCUTS: [string, string][] = [
  ["← →", "Previous / next page"],
  ["Home", "First page"],
  ["End", "Last page"],
  ["⌘F", "Find in the PDF"],
];
