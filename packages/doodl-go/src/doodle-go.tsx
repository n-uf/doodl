"use client";

/**
 * The studio, ready-made: the controller of `./headless`, the parts of `./blocks`, and what goes on between them. Nothing
 * here knows of a PDF package: the PDF mode comes in by the `pdf` prop.
 */

import { getBoxBounds, type Bounds, type PageId, type RenderConfig, type ShapeId } from "@n-uf/doodl";
import { useDocument } from "@n-uf/doodl-react";
import { organicMarker } from "@n-uf/doodl/shapes";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { LeaderLine, type LeaderRect } from "./blocks/leader-line";
import { MarginPeekBar, MarginRail } from "./blocks/margin-rail";
import { EscapeStackProvider } from "./blocks/popover";
import { PropertyStrip } from "./blocks/property-strip";
import { StudioBar } from "./blocks/studio-bar";
import { TextDesk } from "./blocks/text-desk";
import { ToastRegion, type ToastItem } from "./blocks/toast-region";
import { ToolRail } from "./blocks/tool-rail";
import { normalizeScaledDelta, useContainerTier } from "./headless/container-tier";
import { useMarkIndex } from "./headless/mark-index";
import { createEscapeStack, useStudioShortcuts } from "./headless/shortcuts";
import { StudioProvider, useStudioController } from "./headless/studio-controller";
import type { DoodleGoProps, DoodleGoRef, MarkEntry, StudioController, StudioDocument, StudioPdfSource, StudioSlot, StudioSlotContext } from "./headless/types";

/** One function for the whole page: a new one with every render would paint every mark again. */
const FOLIO_MARKER_RENDERER = (settings: StudioController["markerSettings"]): RenderConfig => ({ markupRenderer: organicMarker(settings) });

/** As wide as `styles.css` has them by itself. */
const MARGINS_DEFAULT_WIDTH = 356;
/** How long a mark that was located is framed: `dg-locate` and a moment. */
const PULSE_MS = 1500;
/** What stays free above a place that is scrolled to: the heading of its page in the margins is there. */
const HEADROOM = 40;

/** What the desk of the PDF part takes from here, beside all of its `pdfMode()` but the adapter. */
interface PdfDeskAdapterProps {
  readonly source: StudioPdfSource;
  readonly onSourceChange: (source: StudioPdfSource) => void;
  readonly mergeHighlights?: boolean;
  readonly emptySlot?: ReactNode;
  readonly scrollRef: Ref<HTMLDivElement>;
  readonly fileInputRef: Ref<HTMLInputElement | null>;
  readonly onTextLayerChange: (pageId: PageId, element: HTMLElement | null) => void;
  readonly locatePulse: { readonly pageNumber: number; readonly bounds: Bounds; readonly token: number } | null;
}

interface Pulse {
  readonly doc: StudioDocument;
  readonly pageId: PageId;
  readonly bounds: Bounds;
  /** Another one each time, so the same mark is framed again. */
  readonly token: number;
  readonly isOver: boolean;
}

const resolveSlot = (slot: StudioSlot | undefined, context: StudioSlotContext): ReactNode => (typeof slot === "function" ? slot(context) : slot);

/** Where a place of a page is on the screen. `null`: the page is not there. */
function placeOnScreen(desk: HTMLElement | null, pageNumber: number | null, { x, y, width, height }: Bounds, scale: number): LeaderRect | null {
  const paper = desk?.querySelector<HTMLElement>(pageNumber === null ? ".dg-paper" : `[data-dg-page-number="${pageNumber}"]`);
  if (!paper) return null;
  const box = paper.getBoundingClientRect();
  // (something around the studio can be scaled by a CSS transform)
  const unit = scale * (box.width / paper.offsetWidth || 1);
  return { left: box.left + x * unit, top: box.top + y * unit, width: width * unit, height: height * unit };
}

/** Scrolls a box, and nothing around it, as far as a place in it needs to be seen. */
function reveal(box: HTMLElement | null, place: LeaderRect | null | undefined): void {
  if (!box || !place) return;
  const view = box.getBoundingClientRect();
  const above = normalizeScaledDelta(box, 0, place.top - view.top).dy - HEADROOM;
  const below = normalizeScaledDelta(box, 0, place.top + place.height - view.top - view.height).dy + 8;
  const top = above < 0 ? above : below > 0 ? Math.min(below, above) : 0;
  if (top) box.scrollTo?.({ top: box.scrollTop + top, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

const cardOf = (stream: HTMLElement | null, id: ShapeId): HTMLElement | null | undefined => stream?.querySelector<HTMLElement>(`[data-dg-mark-id=${JSON.stringify(id)}]`);

interface SelectionLeaderProps {
  readonly entry: MarkEntry | undefined;
  readonly scale: number;
  /** Another value when something on the desk has another place. */
  readonly revision: string;
  readonly isShown: boolean;
  readonly shellRef: RefObject<HTMLElement | null>;
  readonly deskRef: RefObject<HTMLElement | null>;
  readonly streamRef: RefObject<HTMLElement | null>;
}

/** The line from the selected mark to its card. It alone renders while the cards move. */
function SelectionLeader({ entry, scale, revision, isShown, shellRef, deskRef, streamRef }: SelectionLeaderProps): ReactElement {
  const active = isShown && entry !== undefined;
  const [moves, onMove] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const stream = streamRef.current;
    if (!active || !stream || typeof ResizeObserver === "undefined") return;
    // A card moves when what is above it grows or folds, or when the list has another order.
    const sizes = new ResizeObserver(onMove);
    const watch = (): void => {
      sizes.disconnect();
      for (const section of stream.children) sizes.observe(section);
    };
    const order = new MutationObserver(watch);
    order.observe(stream, { childList: true });
    watch();
    return () => {
      order.disconnect();
      sizes.disconnect();
    };
  }, [active, streamRef]);
  return (
    <LeaderLine
      active={active}
      shellRef={shellRef}
      stageClipRef={deskRef}
      marginsClipRef={streamRef}
      getMarkRect={() => entry ? placeOnScreen(deskRef.current, entry.pageNumber, entry.bounds, scale) : null}
      getCardRect={() => (entry && cardOf(streamRef.current, entry.id)?.getBoundingClientRect()) ?? null}
      revision={active ? [entry.id, ...Object.values(entry.bounds), scale, revision, moves].join() : ""}
    />
  );
}

/**
 * A studio to mark and draw in: a sheet of text, and with `pdf={pdfMode()}` of `@n-uf/doodl-go/pdf` also PDFs. Import
 * `@n-uf/doodl-go/styles.css` once, and `pdf.css` beside it for the PDF mode.
 */
export function DoodleGo({
  pdfSource: givenSource,
  defaultPdfSource = null,
  onPdfSourceChange,
  mergeHighlights,
  textContent,
  textPointerPassThrough,
  title,
  fill,
  slots,
  className,
  style,
  ref,
  ...options
}: DoodleGoProps): ReactElement {
  const controller = useStudioController({ ...options, markerRenderer: options.markerRenderer ?? FOLIO_MARKER_RENDERER });
  const { doc, mode, pdf: slice, marginsTab, setMarginsOpen } = controller;
  const isPdf = mode === "pdf";
  const adapter = isPdf ? options.pdf?.adapter : undefined;
  const scale = (isPdf && slice?.scale) || 1;

  const rootRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  /** What scrolls under the pages, or the sheet. */
  const deskRef = useRef<HTMLDivElement>(null);
  const marginsRef = useRef<HTMLElement>(null);
  const marginsButtonRef = useRef<HTMLButtonElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // --- The file: kept here, as the desk of the PDF part goes with its mode ------------

  const [ownSource, setOwnSource] = useState(defaultPdfSource);
  const setPdfSource = (source: StudioPdfSource): void => {
    setOwnSource(source);
    onPdfSourceChange?.(source);
  };

  // --- The marks --------------------------------------------------------------------

  const [layers] = useState(() => new Map<PageId, HTMLElement>());
  const [layerVersion, onLayer] = useReducer((count: number) => count + 1, 0);
  const onTextLayerChange = useCallback(
    (pageId: PageId, element: HTMLElement | null) => {
      if (!element) return void layers.delete(pageId);
      layers.set(pageId, element);
      onLayer();
    },
    [layers]
  );
  const { hydrateMarkText } = adapter ?? {};
  const index = useMarkIndex(doc, {
    getTextLayer: (pageId) => (isPdf ? layers.get(pageId) : deskRef.current?.querySelector<HTMLElement>(".dg-paper .dg-sheet")) ?? null,
    scale,
    // (a file that has just opened can be read, also where no page of it is on screen)
    layerVersion: `${layerVersion} ${slice?.status}`,
    hydrateMarkText: hydrateMarkText && ((...request) => hydrateMarkText(doc, ...request)),
  });
  const selectedId = useDocument(doc).selection.ids.at(-1);

  const [pulse, setPulse] = useState<Pulse | null>(null);
  const { locate: locateMark } = controller;
  const locate = useCallback<StudioController["locate"]>(
    (id, onPage) => {
      if (!locateMark(id, onPage)) return false;
      const shape = doc.getShape(id)!;
      const bounds = getBoxBounds(doc.schema.getDef(shape.type)!.getOBB(shape));
      setPulse((was) => ({ doc, pageId: doc.getPageOf(id)!, bounds, token: (was?.token ?? 0) + 1, isOver: false }));
      return true;
    },
    [doc, locateMark]
  );
  // (that of the other mode does not come along)
  const shownPulse = pulse?.doc === doc && !pulse.isOver ? pulse : null;
  useEffect(() => {
    if (!shownPulse) return;
    // (the PDF part turns to it by itself)
    if (!isPdf) reveal(deskRef.current, placeOnScreen(deskRef.current, null, shownPulse.bounds, 1));
    const timer = setTimeout(() => setPulse({ ...shownPulse, isOver: true }), PULSE_MS);
    return () => clearTimeout(timer);
  }, [shownPulse, isPdf]);
  /** What the parts work with: locating a mark also frames it. */
  const studio = useMemo<StudioController>(() => ({ ...controller, locate }), [controller, locate]);

  // --- The margins --------------------------------------------------------------------

  const tier = useContainerTier(shellRef);
  /** There is no room beside the page: the margins lie over it. */
  const isCompact = tier.width === "xs" || tier.width === "sm";
  const hasMargins = slots?.margins !== null;
  const isMarginsOpen = hasMargins && (controller.marginsOpen ?? !isCompact);
  const [marginsWidth, setMarginsWidth] = useState(MARGINS_DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = useState(false);

  const wasOpen = useRef(isMarginsOpen);
  useLayoutEffect(() => {
    const margins = marginsRef.current;
    // The focus was in what is hidden now: back to what opens it, not to the page.
    if (wasOpen.current && !isMarginsOpen && margins?.contains((margins.getRootNode() as Document | ShadowRoot).activeElement)) marginsButtonRef.current?.focus({ preventScroll: true });
    wasOpen.current = isMarginsOpen;
  }, [isMarginsOpen]);
  useEffect(() => {
    if (isMarginsOpen && selectedId !== undefined) reveal(streamRef.current, cardOf(streamRef.current, selectedId)?.getBoundingClientRect());
  }, [selectedId, isMarginsOpen, marginsTab]);

  // --- Keys ---------------------------------------------------------------------------

  const [escapeStack] = useState(createEscapeStack);
  const getRoot = useCallback(() => rootRef.current, []);
  useStudioShortcuts({ controller: studio, getRoot, escapeStack, outside: ".dg-margins" });
  const isSheetOpen = isCompact && isMarginsOpen;
  useEffect(() => (isSheetOpen ? escapeStack.push("overlayMarginsSheet", () => setMarginsOpen(false)) : undefined), [escapeStack, isSheetOpen, setMarginsOpen]);
  const isFindOpen = !!slice?.find.isOpen;
  const setFindOpen = slice?.setFindOpen;
  useEffect(() => (isFindOpen ? escapeStack.push("findBar", () => setFindOpen?.(false)) : undefined), [escapeStack, isFindOpen, setFindOpen]);

  // --- The ref ------------------------------------------------------------------------

  /** Runs when what was asked for before it is on the page. */
  const [, render] = useReducer((count: number) => count + 1, 0);
  const nextJob = useRef<(() => void) | null>(null);
  const afterRender = (job: () => void): void => {
    nextJob.current = job;
    render();
  };
  useEffect(() => {
    const job = nextJob.current;
    nextJob.current = null;
    job?.();
  });

  const { getDocument, exportJSON, importJSON, exportPage, undo, redo, clear } = studio;
  const api: DoodleGoRef = {
    controller: studio,
    getDocument,
    exportJSON,
    importJSON,
    exportPage,
    undo,
    redo,
    clear,
    locate,
    loadPdf(source) {
      setPdfSource(source);
      if (source !== null && options.pdf) studio.setMode("pdf");
    },
    openPdfPicker() {
      // (at once where it can be: a browser opens it for a person's click alone)
      if (fileInputRef.current) return fileInputRef.current.click();
      if (options.pdf) studio.setMode("pdf");
      afterRender(() => fileInputRef.current?.click());
    },
    goToPage: (page) => slice?.goToPage(page),
    focus(target = "canvas") {
      if (target === "margins") {
        studio.setMarginsTab("margins");
        setMarginsOpen(true);
        afterRender(() => searchRef.current?.focus());
      } else if (target === "find") {
        if (slice?.status !== "ready") return;
        slice.setFindOpen(true);
        afterRender(() => rootRef.current?.querySelector<HTMLElement>(".dg-find-input")?.focus());
      } else deskRef.current?.focus();
    },
  };
  // One object for the life of the studio, so a host that keeps it always asks the studio of now.
  const latest = useRef(api);
  useLayoutEffect(() => {
    latest.current = api;
  });
  useImperativeHandle(ref, () => {
    const names = Object.keys(latest.current) as (keyof DoodleGoRef)[];
    return Object.defineProperties({}, Object.fromEntries(names.map((name) => [name, { enumerable: true, get: () => latest.current[name] }]))) as DoodleGoRef;
  }, []);

  // --- The page -----------------------------------------------------------------------

  const [toast, setToast] = useState<ToastItem | null>(null);
  const context: StudioSlotContext = { controller: studio, tier };
  const slot = (one: StudioSlot | undefined): ReactNode => resolveSlot(one, context);

  let desk: ReactElement;
  if (isPdf && options.pdf) {
    const { adapter: part, ...pdfRest } = options.pdf;
    const PdfDeskAdapter = part.Desk as ComponentType<PdfDeskAdapterProps>;
    desk = (
      <PdfDeskAdapter
        {...pdfRest}
        source={givenSource === undefined ? ownSource : givenSource}
        onSourceChange={setPdfSource}
        mergeHighlights={mergeHighlights}
        emptySlot={slot(slots?.empty)}
        scrollRef={deskRef}
        fileInputRef={fileInputRef}
        onTextLayerChange={onTextLayerChange}
        locatePulse={shownPulse && { pageNumber: Number(shownPulse.pageId), bounds: shownPulse.bounds, token: shownPulse.token }}
      />
    );
  } else {
    desk = (
      <TextDesk
        controller={studio}
        textContent={textContent}
        textPointerPassThrough={textPointerPassThrough}
        mergeHighlights={mergeHighlights}
        scrollRef={deskRef}
        locatePulse={shownPulse && { ...shownPulse.bounds, key: shownPulse.token }}
      />
    );
  }

  return (
    <StudioProvider controller={studio}>
      <EscapeStackProvider value={escapeStack}>
        <div ref={rootRef} className={className ? `dg-root ${className}` : "dg-root"} data-dg-theme={studio.theme} data-dg-fill={fill ? "true" : undefined} style={style}>
          <div ref={shellRef} className="dg-shell" data-dg-tier={tier.width}>
            <div
              className="dg-grid"
              data-dg-rail={studio.toolRailExpanded ? "wide" : "slim"}
              data-dg-margins={isMarginsOpen ? "open" : "closed"}
              data-dg-resizing={isResizing ? "true" : undefined}
              style={{ "--dg-margins-size": `${marginsWidth}px` } as CSSProperties}
            >
              <StudioBar
                controller={studio}
                shellRef={shellRef}
                title={title}
                titleSlot={slot(slots?.title)}
                startSlot={slot(slots?.topbarStart)}
                endSlot={slot(slots?.topbarEnd)}
                pdfControls={adapter?.Controls && <adapter.Controls />}
                isMarginsOpen={isMarginsOpen}
                hasMargins={hasMargins}
                marginsButtonRef={marginsButtonRef}
                markCount={index.entries.length}
                overflowMenuItems={slots?.overflowMenuItems?.(context)}
                onNotify={(message, tone) => setToast({ message, tone: tone ?? "success" })}
              />
              <PropertyStrip controller={studio} shellRef={shellRef} endSlot={slot(slots?.propertyStripEnd)} />
              <ToolRail controller={studio} />
              {desk}
              {slots?.margins !== undefined ? (
                slot(slots.margins)
              ) : (
                <MarginRail
                  ref={marginsRef}
                  controller={studio}
                  index={index}
                  tier={tier}
                  width={marginsWidth}
                  onWidthChange={setMarginsWidth}
                  onResizingChange={setIsResizing}
                  extraTabs={slots?.extraTabs}
                  renderNote={slots?.renderNote}
                  renderActions={slots?.renderActions}
                  searchInputRef={searchRef}
                  streamRef={streamRef}
                />
              )}
              {hasMargins && <MarginPeekBar controller={studio} index={index} />}
              <SelectionLeader
                entry={selectedId === undefined ? undefined : index.byId.get(selectedId)}
                scale={scale}
                revision={[mode, slice?.page, slice?.viewMode, layerVersion].join()}
                isShown={isMarginsOpen && !isCompact && marginsTab === "margins"}
                shellRef={shellRef}
                deskRef={deskRef}
                streamRef={streamRef}
              />
              <ToastRegion toast={toast} onDismiss={() => setToast(null)} />
            </div>
          </div>
        </div>
      </EscapeStackProvider>
    </StudioProvider>
  );
}
