/** The contracts of the studio: what its hooks, blocks and PDF part say to each other. Nothing here knows of a PDF package. */
import type { Bounds, DocumentSnapshot, DocumentTransaction, DoodlDocument, PageId, RenderConfig, ShapeId, ShapeStyle, TextStyle } from "@n-uf/doodl";
import type { AnnotationShape, AnnotationToolId } from "@n-uf/doodl-react";
import type { OrganicMarkerSettings } from "@n-uf/doodl/shapes";
import type { ParseStateResult, SerializedDocument } from "@n-uf/doodl/state";
import type { ComponentType, CSSProperties, ReactNode, Ref } from "react";

/** The one kind of document the studio works on. */
export type StudioDocument = DoodlDocument<AnnotationShape>;

export type DoodleGoMode = "pdf" | "text";
export type StudioTheme = "light" | "dark" | "system";
/** `"folio"`: archival inks. `"classic"`: the core's blue and yellow. */
export type StudioPalettePreset = "folio" | "classic";
/** The views of the margins rail. A host's own tabs have their own ids. */
export type StudioMarginsTab = "margins" | "data" | "keys" | (string & {});

// =============================================================================
// CONTAINER
// =============================================================================

/** Where the layout changes, in CSS pixels of the studio itself. The `@container` rules of `styles.css` have the same. */
export const STUDIO_BREAKPOINTS = {
  width: { sm: 560, md: 860, lg: 1180, xl: 1320 },
  height: { short: 440, tall: 680 },
} as const;

/** `"xs"` is below `sm`, `"short"` below `STUDIO_BREAKPOINTS.height.short`. */
export interface ContainerTier {
  readonly width: "xs" | keyof typeof STUDIO_BREAKPOINTS.width;
  readonly height: "short" | "regular" | "tall";
}

// =============================================================================
// MARKS
// =============================================================================

export interface MarkText {
  readonly text: string;
  /**
   * `"shape"`: the shape has it. `"text-layer"`: it is the page's text under the shape. `"none"`: there is none.
   * `"pending"`: not read yet; `text` is then what was last known.
   */
  readonly textSource: "shape" | "text-layer" | "none" | "pending";
}

/** A shape as the margins show it. */
export interface MarkEntry extends MarkText {
  readonly id: ShapeId;
  readonly shape: AnnotationShape;
  /** The shape's type, a text markup's as `"text-highlight"`, a line's with a head as `"arrow"`. */
  readonly type: string;
  readonly label: string;
  readonly pageId: PageId;
  /** `null`: the page has no number (the one page of the text mode). */
  readonly pageNumber: number | null;
  /** The shape's box, without its stroke, in page units. */
  readonly bounds: Bounds;
  /** Its page's place among the pages. */
  readonly pageOrder: number;
  /** The line of the page it is on, from 0: marks side by side share one. */
  readonly lineBandId: number;
  /** Where its reading begins: the first line of a text markup, else the box. */
  readonly left: number;
  readonly top: number;
}

/** A branch of the type tree. */
export interface MarkGroup {
  readonly label: string;
  /** In reading order. */
  readonly entries: readonly MarkEntry[];
}

export interface MarkIndex {
  /** Every mark, in reading order. */
  readonly entries: readonly MarkEntry[];
  /** The same by type. Types without a mark are left out. */
  readonly groups: readonly MarkGroup[];
  readonly byId: ReadonlyMap<ShapeId, MarkEntry>;
}

export interface MarkIndexOptions {
  /** A page's number. Default: that of an id that is one (`"3"`), else `null`. */
  readonly pageNumberOf?: (pageId: PageId) => number | null;
  /** The text of a mark. Default: what the shape itself has. */
  readonly readText?: (shape: AnnotationShape, pageId: PageId) => MarkText;
}

/** Reads marks on pages that are not on screen. `null`: it cannot now (no file is open), ask again later. */
export type MarkTextHydrator = (
  pageId: PageId,
  shapes: readonly AnnotationShape[],
  signal: AbortSignal
) => Promise<ReadonlyMap<ShapeId, string> | null>;

export interface UseMarkIndexOptions extends Pick<MarkIndexOptions, "pageNumberOf"> {
  /** The page's text layer if it is on screen and has all of its text, else `null`. */
  readonly getTextLayer?: (pageId: PageId) => HTMLElement | null;
  /** CSS pixels of a text layer per page unit (default 1). */
  readonly scale?: number;
  /** Another value when a text layer has come: marks that wait for their text are read again. */
  readonly layerVersion?: unknown;
  /** For the pages without a text layer: `StudioPdfAdapter.hydrateMarkText`. */
  readonly hydrateMarkText?: MarkTextHydrator;
}

// =============================================================================
// TOOLS, STYLE, ORDER
// =============================================================================

export interface ToolSection {
  readonly id: "select" | "markup" | "ink" | "shapes";
  readonly label: string;
  readonly tools: readonly AnnotationToolId[];
}

/** The controls a tool or a mark has. `"markerLook"`: the sliders of the marker. `"arrange"`: order and turns. */
export type ToolPropertyKind = "fill" | "fillOpacity" | "stroke" | "strokeWidth" | "fontFamily" | "fontSize" | "markerLook" | "arrange";

type FontStyle = Pick<TextStyle, "fontFamily" | "fontSize" | "fontWeight" | "fontStyle" | "textAlign">;
/** Changes of a style: a shape's, and of a text also its font. */
export type ToolStylePatch = ShapeStyle & Partial<FontStyle>;

export interface ToolProperties {
  /** What `set` changes: the selected marks, or what the tool draws next. */
  readonly target: "tool" | "selection";
  readonly properties: ReadonlySet<ToolPropertyKind>;
  /** Of several marks: each field as the first mark has it that knows the field. */
  readonly style: ShapeStyle;
  readonly textStyle: TextStyle;
  /** The fields the selected marks do not agree on. */
  readonly mixed: ReadonlySet<string>;
  /**
   * Of selected marks it is one step of undo; calls with one `coalesceKey` that follow each other (a slider) are one
   * together, however slow, so give each gesture a key of its own. Of a tool it is none. `false`: there is nothing here
   * that it could change.
   */
  readonly set: (patch: ToolStylePatch, options?: { readonly coalesceKey?: string }) => boolean;
}

export type ArrangeAction = "bringToFront" | "bringForward" | "sendBackward" | "sendToBack" | "rotateLeft" | "rotateRight";

// =============================================================================
// SAVING
// =============================================================================

export type StudioImportResult =
  /** `dropped`: how many shapes were not valid and are left out. */
  | { readonly ok: true; readonly dropped: number }
  /** Nothing was changed. */
  | { readonly ok: false; readonly error: string; readonly dropped: 0 };

export interface JsonDraft {
  readonly draft: string;
  /** It is somebody's own text now, and does not follow the document. */
  readonly isDirty: boolean;
  readonly error: string | null;
  readonly setDraft: (text: string) => void;
  readonly commit: () => StudioImportResult;
  readonly revert: () => void;
}

export interface StudioDocumentChangeEvent {
  readonly mode: DoodleGoMode;
  readonly doc: StudioDocument;
  /** Its `pageIds` are the pages that changed; its `origin` says who did it. */
  readonly transaction: DocumentTransaction<AnnotationShape>;
}

// =============================================================================
// PDF (implemented by `@n-uf/doodl-go/pdf`)
// =============================================================================

export type StudioPdfSource = string | File | null;

/** Where the worker of PDF.js comes from. It is set up when the first file opens, never by an import. */
export type PdfWorkerStrategy =
  /** Its address: a file in `public/`, or Vite's `?url`. */
  | { readonly type: "url"; readonly src: string }
  /** A worker of the host's own making, for Vite's `?worker` or a strict CSP. */
  | { readonly type: "port"; readonly create: () => Worker }
  /** The one of the installed version, from a CDN. */
  | { readonly type: "cdn"; readonly baseUrl?: string }
  /** The host has configured PDF.js. Without that a file does not open, and the studio says so. */
  | { readonly type: "external" };

/** What the PDF part shows now, and what can be done with it. The controls of the top bar read it. */
export interface StudioPdfSlice {
  readonly source: StudioPdfSource;
  readonly status: "empty" | "loading" | "ready" | "error";
  readonly error: string | null;
  /** From 1. */
  readonly page: number;
  readonly pageCount: number;
  readonly viewMode: "scroll" | "single";
  readonly scale: number;
  readonly fitMode: "width" | "height" | "page";
  /** The page is shown at that fit now. */
  readonly isFitActive: boolean;
  readonly find: {
    readonly isOpen: boolean;
    readonly query: string;
    readonly matchCount: number;
    /** From 1; 0: none. */
    readonly activeMatch: number;
    readonly matchCase: boolean;
  };
  readonly load: (source: StudioPdfSource) => void;
  readonly openPicker: () => void;
  readonly goToPage: (page: number) => void;
  readonly setViewMode: (mode: "scroll" | "single") => void;
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
  readonly resetZoom: () => void;
  readonly cycleFit: () => void;
  readonly setFindOpen: (isOpen: boolean) => void;
}

/** What a new document of the studio begins with. */
export interface StudioDocumentInit {
  readonly tool: AnnotationToolId;
  readonly style: ShapeStyle;
  readonly textStyle?: Partial<TextStyle>;
}

/** The PDF part. It is one object for the whole page and keeps no state: each studio has its own document of it. */
export interface StudioPdfAdapter {
  /** An empty document with an undo for each page, whose tools draw in its own style. */
  readonly createDocument: (init: StudioDocumentInit) => StudioDocument;
  /** Reads saved annotations, also of older formats. Throws for what is none. Default: `parseState`. */
  readonly parseState?: (json: string) => ParseStateResult<AnnotationShape>;
  /** Shows the file, or the empty state. It gives the controller its `StudioPdfSlice`. */
  readonly Desk: ComponentType;
  readonly Controls?: ComponentType;
  readonly FindBar?: ComponentType;
  readonly hydrateMarkText?: (doc: StudioDocument, ...args: Parameters<MarkTextHydrator>) => ReturnType<MarkTextHydrator>;
}

/** What `pdfMode({ worker })` gives. A new one with every render is fine: the `adapter` in it stays the same. */
export interface PdfModeHandle {
  readonly adapter: StudioPdfAdapter;
  readonly worker: PdfWorkerStrategy;
}

// =============================================================================
// CONTROLLER
// =============================================================================

export interface ToolStylePreset {
  readonly style: ShapeStyle;
  readonly textStyle: Partial<TextStyle>;
}

/** What a studio needs without any chrome. Each value can be the host's own (`mode`) or the studio's (`defaultMode`). */
export interface StudioOptions {
  readonly mode?: DoodleGoMode;
  /** Default: `"pdf"` with `pdf`, else `"text"`. */
  readonly defaultMode?: DoodleGoMode;
  /** Default: all that there are. One mode alone needs no switch. */
  readonly modes?: readonly DoodleGoMode[];
  readonly onModeChange?: (mode: DoodleGoMode) => void;

  readonly theme?: StudioTheme;
  /** Default `"system"`. */
  readonly defaultTheme?: StudioTheme;
  readonly onThemeChange?: (theme: StudioTheme) => void;

  readonly tool?: AnnotationToolId;
  /** Default `"select"`. */
  readonly defaultTool?: AnnotationToolId;
  readonly onToolChange?: (tool: AnnotationToolId) => void;
  /** Default `"folio"`. */
  readonly palettePreset?: StudioPalettePreset;
  /** Given: the host's own, and the marker's look cannot be set. Left out: what `markerRenderer` makes. Keep the object. */
  readonly renderConfig?: RenderConfig;
  /** Paints highlights with the marker's settings: `(settings) => ({ markupRenderer: organicMarker(settings) })`. Left out: they are crisp. Keep the function. */
  readonly markerRenderer?: (settings: StudioController["markerSettings"]) => RenderConfig;
  /** A finger marks text by dragging. Default `false`: it scrolls. */
  readonly textTouch?: boolean;
  readonly defaultTextTouch?: boolean;
  readonly onTextTouchChange?: (isOn: boolean) => void;
  readonly readOnly?: boolean;

  /** The text mode's document. Keep it: a new one is another drawing. */
  readonly textDocument?: StudioDocument;
  /** A saved drawing the text mode begins with (without `textDocument`). */
  readonly defaultTextState?: string | SerializedDocument;
  /** `pdfMode()` of `@n-uf/doodl-go/pdf`. */
  readonly pdf?: PdfModeHandle;
  readonly onDocumentChange?: (event: StudioDocumentChangeEvent) => void;

  readonly toolRailExpanded?: boolean;
  /** Default `false`. */
  readonly defaultToolRailExpanded?: boolean;
  readonly onToolRailExpandedChange?: (isExpanded: boolean) => void;
  readonly marginsOpen?: boolean;
  /** Left out: open where there is room beside the page. */
  readonly defaultMarginsOpen?: boolean;
  readonly onMarginsOpenChange?: (isOpen: boolean) => void;
  readonly marginsTab?: StudioMarginsTab;
  /** Default `"margins"`. */
  readonly defaultMarginsTab?: StudioMarginsTab;
  readonly onMarginsTabChange?: (tab: StudioMarginsTab) => void;
}

/** The studio's state and all it can do. Shapes, selection, tool and styles are in the documents: `useDocument(controller.doc)`. */
export interface StudioController {
  /** The document of the mode. */
  readonly doc: StudioDocument;
  /** Default: of the mode. `null`: there is no PDF part. */
  readonly getDocument: (mode?: DoodleGoMode) => StudioDocument | null;

  readonly mode: DoodleGoMode;
  readonly modes: readonly DoodleGoMode[];
  readonly setMode: (mode: DoodleGoMode) => void;
  readonly theme: StudioTheme;
  readonly setTheme: (theme: StudioTheme) => void;
  readonly textTouch: boolean;
  readonly setTextTouch: (isOn: boolean) => void;
  readonly toolRailExpanded: boolean;
  readonly setToolRailExpanded: (isExpanded: boolean) => void;
  /** `null`: nobody has said yet, so it is open where there is room for it. */
  readonly marginsOpen: boolean | null;
  readonly setMarginsOpen: (isOpen: boolean) => void;
  readonly marginsTab: StudioMarginsTab;
  readonly setMarginsTab: (tab: StudioMarginsTab) => void;

  readonly tool: AnnotationToolId;
  readonly setTool: (tool: AnnotationToolId) => void;
  readonly palettePreset: StudioPalettePreset;
  /** The style a tool was used with last. */
  readonly getToolStyle: (tool: AnnotationToolId) => ToolStylePreset;
  /** `false`: the tool has no such control, or would draw what no one can see. */
  readonly setToolStyle: (tool: AnnotationToolId, patch: ToolStylePatch) => boolean;

  readonly renderConfig: RenderConfig;
  /** `false`: the host paints the highlights, so the marker's look is not the studio's. */
  readonly showMarkerControls: boolean;
  readonly markerSettings: Required<Pick<OrganicMarkerSettings, MarkerSetting>>;
  readonly setMarkerSettings: (changes: OrganicMarkerSettings) => void;
  readonly resetMarker: () => void;

  /** Undo of the active page, and of what changed several pages at once. */
  readonly history: DocumentSnapshot["history"];
  readonly undo: () => boolean;
  readonly redo: () => boolean;
  readonly arrange: (action: ArrangeAction) => boolean;
  /** One step of undo. Marks that are locked or cannot be deleted stay. `false`: there was nothing to clear. */
  readonly clear: (scope?: "page" | "document") => boolean;
  /** Turns to a mark, selects it and flashes it. `false`: it is not there. */
  readonly locate: (id: ShapeId, pageId?: PageId) => boolean;

  readonly exportJSON: (mode?: DoodleGoMode) => string;
  /** `recordHistory` (default `false`): whether undo takes it back, as it should where a person pastes. */
  readonly importJSON: (json: string, options?: { readonly mode?: DoodleGoMode; readonly recordHistory?: boolean }) => StudioImportResult;
  readonly exportPage: (format: "svg" | "png", options?: { readonly pageId?: PageId; readonly scale?: number }) => Promise<Blob>;

  /** `null`: no PDF part is on screen. */
  readonly pdf: StudioPdfSlice | null;
  /** For the PDF part. */
  readonly setPdfSlice: (slice: StudioPdfSlice | null) => void;
}

/** The settings of the marker that have a slider. */
export type MarkerSetting = "waveAmplitude" | "edgeSegments" | "endTaper" | "capsuleRatio" | "glowOpacity" | "mainOpacity";

// =============================================================================
// HOST EXTENSIONS
// =============================================================================

export interface StudioSlotContext {
  readonly controller: StudioController;
  readonly tier: ContainerTier;
}

/** Something to show, or what makes it. */
export type StudioSlot = ReactNode | ((context: StudioSlotContext) => ReactNode);

export interface StudioMenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly isDisabled?: boolean;
  readonly isDanger?: boolean;
  readonly onSelect: () => void;
}

export interface StudioExtraTab {
  readonly id: string;
  readonly label: string;
  readonly render: (context: StudioSlotContext) => ReactNode;
}

export interface DoodleGoSlots {
  /** In place of the title. */
  readonly title?: StudioSlot;
  readonly topbarStart?: StudioSlot;
  readonly topbarEnd?: StudioSlot;
  /** More items of the menu that holds what the top bar has no room for. */
  readonly overflowMenuItems?: (context: StudioSlotContext) => readonly StudioMenuItem[];
  readonly propertyStripEnd?: StudioSlot;
  /** In place of the whole rail. `null`: there is none. */
  readonly margins?: StudioSlot;
  readonly extraTabs?: readonly StudioExtraTab[];
  /** In place of what the PDF mode shows without a file. */
  readonly empty?: StudioSlot;
  /** Under a mark's text: comments, a status. */
  readonly renderNote?: (mark: MarkEntry, context: StudioSlotContext) => ReactNode;
  /** Beside a mark's own buttons. */
  readonly renderActions?: (mark: MarkEntry, context: StudioSlotContext) => ReactNode;
}

// =============================================================================
// THE COMPONENT
// =============================================================================

export interface DoodleGoProps extends StudioOptions {
  readonly pdfSource?: StudioPdfSource;
  readonly defaultPdfSource?: StudioPdfSource;
  readonly onPdfSourceChange?: (source: StudioPdfSource) => void;
  /** Joins a new text markup with those it touches (default `true`). */
  readonly mergeHighlights?: boolean;
  /** What the text mode shows under the marks. */
  readonly textContent?: ReactNode;
  /** `"select-idle"`: with the select tool, a press where no mark is goes to `textContent`, so its links and buttons work. */
  readonly textPointerPassThrough?: "select-idle" | "never";
  readonly title?: ReactNode;
  /** As high as its parent. Left out: `--dg-height`, 640 pixels. */
  readonly fill?: boolean;
  readonly slots?: DoodleGoSlots;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly ref?: Ref<DoodleGoRef>;
}

export interface DoodleGoRef
  extends Pick<StudioController, "exportJSON" | "importJSON" | "exportPage" | "undo" | "redo" | "clear" | "locate" | "getDocument"> {
  readonly controller: StudioController;
  readonly loadPdf: (source: StudioPdfSource) => void;
  readonly openPdfPicker: () => void;
  readonly goToPage: (page: number) => void;
  readonly focus: (target?: "canvas" | "find" | "margins") => void;
}
