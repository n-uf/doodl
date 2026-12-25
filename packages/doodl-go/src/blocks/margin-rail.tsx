"use client";

import { useDocument } from "@n-uf/doodl-react";
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement, type Ref } from "react";
import { normalizeScaledDelta } from "../headless/container-tier";
import type { ContainerTier, DoodleGoSlots, MarkIndex, StudioController, StudioExtraTab } from "../headless/types";
import { DataPanel } from "./data-panel";
import { CloseIcon } from "./icons";
import { getMarkTint, getPageLabel, getQuoteClass, MarkQuote } from "./margin-card";
import { MarginStream, type MarginStreamProps } from "./margin-stream";
import { ShortcutsPanel } from "./shortcuts-panel";

/** How wide the margins can be, in CSS pixels. `styles.css` also keeps them to a part of the studio. */
export const MARGINS_WIDTH = { min: 260, max: 520, step: 16 } as const;

export interface MarginRailProps extends Pick<DoodleGoSlots, "extraTabs" | "renderNote" | "renderActions">, Pick<MarginStreamProps, "searchInputRef" | "streamRef" | "defaultOrder"> {
  readonly controller: StudioController;
  /** `useMarkIndex(controller.doc, ...)`. */
  readonly index: MarkIndex;
  readonly tier: ContainerTier;
  /** For `--dg-margins-size` on the grid. */
  readonly width: number;
  readonly onWidthChange: (width: number) => void;
  /** For `data-dg-resizing` on the grid: the columns follow the pointer without a transition. */
  readonly onResizingChange?: (isResizing: boolean) => void;
  readonly className?: string;
  /** The `<aside>`. */
  readonly ref?: Ref<HTMLElement>;
}

const TABS = [
  { id: "margins", label: "Margins" },
  { id: "data", label: "Data" },
  { id: "keys", label: "Keys" },
] as const;

/** A swipe down of the sheet by more than this closes it. */
const SWIPE = 64;

const capture = ({ currentTarget, pointerId }: PointerEvent): void => currentTarget.setPointerCapture?.(pointerId);

/** The margins beside the document (on a phone: a sheet over it) and what makes them wider. Both are children of `.dg-grid`. */
export function MarginRail({
  controller,
  index,
  tier,
  width,
  onWidthChange,
  onResizingChange,
  extraTabs = [],
  renderNote,
  renderActions,
  searchInputRef,
  streamRef,
  defaultOrder,
  className,
  ref,
}: MarginRailProps): ReactElement {
  const { marginsTab, setMarginsTab, setMarginsOpen, mode } = controller;
  const id = useId();
  // (kept here, so that a look at another tab does not reset it)
  const [order, setOrder] = useState(defaultOrder);
  const inner = useRef<HTMLDivElement>(null);
  const tabElements = useRef<HTMLDivElement>(null);
  const drag = useRef<{ readonly at: number; readonly width: number } | null>(null);
  const context = { controller, tier };
  const tabs: readonly (Pick<StudioExtraTab, "id" | "label"> & Partial<StudioExtraTab>)[] = [...TABS, ...extraTabs];
  const active = tabs.find((tab) => tab.id === marginsTab) ?? tabs[0]!;

  // --- The width ----------------------------------------------------------------

  /** As wide as they are now: the stylesheet can hold them narrower than `width`. */
  const measure = (): number => inner.current?.offsetWidth || width;
  const resize = (next: number): void => {
    const size = Math.round(Math.min(Math.max(next, MARGINS_WIDTH.min), MARGINS_WIDTH.max));
    if (size !== width) onWidthChange(size);
  };
  const onResizerKey = (event: KeyboardEvent): void => {
    const { min, max, step } = MARGINS_WIDTH;
    // (the margins are to the right of it, so to the left is wider)
    const next = { ArrowLeft: measure() + step, ArrowRight: measure() - step, Home: min, End: max }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    resize(next);
  };
  const endResize = (): void => {
    if (!drag.current) return;
    drag.current = null;
    onResizingChange?.(false);
  };

  // --- The sheet ------------------------------------------------------------------

  const swipe = useRef<number | null>(null);
  const moveSheet = ({ clientY }: PointerEvent): number => {
    const sheet = inner.current?.parentElement;
    if (swipe.current === null || !sheet) return 0;
    const { dy } = normalizeScaledDelta(sheet, 0, clientY - swipe.current);
    sheet.style.transition = "none";
    sheet.style.transform = `translateY(${Math.max(dy, 0)}px)`;
    return dy;
  };
  const endSwipe = (event: PointerEvent, isCancelled = false): void => {
    if (swipe.current === null) return;
    const dy = moveSheet(event);
    swipe.current = null;
    // (from where the finger left it the stylesheet's transition takes it back, or away)
    inner.current?.parentElement?.style.removeProperty("transition");
    inner.current?.parentElement?.style.removeProperty("transform");
    if (dy > SWIPE && !isCancelled) setMarginsOpen(false);
  };

  const onTabKey = (event: KeyboardEvent): void => {
    const at = tabs.indexOf(active);
    const last = tabs.length - 1;
    const next = { ArrowLeft: at ? at - 1 : last, ArrowRight: at < last ? at + 1 : 0, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setMarginsTab(tabs[next]!.id);
    tabElements.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
  };

  return (
    <>
      <div
        className="dg-resizer"
        role="separator"
        aria-label="Width of the margins"
        aria-orientation="vertical"
        aria-valuemin={MARGINS_WIDTH.min}
        aria-valuemax={MARGINS_WIDTH.max}
        aria-valuenow={width}
        tabIndex={0}
        onKeyDown={onResizerKey}
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (event.button) return;
          capture(event);
          drag.current = { at: event.clientX, width: measure() };
          onResizingChange?.(true);
        }}
        onPointerMove={({ clientX }) => {
          if (drag.current && inner.current) resize(drag.current.width - normalizeScaledDelta(inner.current, clientX - drag.current.at, 0).dx);
        }}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onLostPointerCapture={endResize}
      />
      <aside ref={ref} className={className ? `dg-margins ${className}` : "dg-margins"} aria-label="Margins">
        <div ref={inner} className="dg-margins-inner">
          <div
            className="dg-grab"
            aria-hidden="true"
            onPointerDown={(event) => {
              capture(event);
              swipe.current = event.clientY;
            }}
            onPointerMove={moveSheet}
            onPointerUp={endSwipe}
            onPointerCancel={(event) => endSwipe(event, true)}
          />
          <div className="dg-tabs">
            {/* (a list of tabs has tabs alone, so the button is beside it) */}
            <div ref={tabElements} className="dg-set" role="tablist" aria-label="Margins" style={{ alignItems: "stretch", gap: 4 }} onKeyDown={onTabKey}>
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className="dg-tab"
                  role="tab"
                  id={`${id}-${tab.id}`}
                  aria-selected={tab === active}
                  aria-controls={tab === active ? `${id}-panel` : undefined}
                  tabIndex={tab === active ? 0 : -1}
                  onClick={() => setMarginsTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button type="button" className="dg-btn dg-btn-icon" title="Close margins" aria-label="Close margins" onClick={() => setMarginsOpen(false)}>
              <CloseIcon />
            </button>
          </div>
          {/* (the panes of the package come in by themselves) */}
          <div key={active.id} id={`${id}-panel`} className="dg-pane" role="tabpanel" aria-labelledby={`${id}-${active.id}`} style={active.render ? { overflow: "auto" } : { animation: "none" }}>
            {active.render ? (
              active.render(context)
            ) : active.id === "data" ? (
              <DataPanel controller={controller} />
            ) : active.id === "keys" ? (
              <ShortcutsPanel mode={mode} />
            ) : (
              <MarginStream
                controller={controller}
                index={index}
                defaultOrder={order}
                onOrderChange={setOrder}
                searchInputRef={searchInputRef}
                streamRef={streamRef}
                renderNote={renderNote && ((mark) => renderNote(mark, context))}
                renderActions={renderActions && ((mark) => renderActions(mark, context))}
              />
            )}
          </div>
        </div>
      </aside>
    </>
  );
}

export interface MarginPeekBarProps extends Pick<MarginRailProps, "controller" | "index" | "className"> {
  /** Default: opens the margins. */
  readonly onOpen?: () => void;
}

/** The note the reader is at, on a phone: the selected mark, else the first of the page. */
export function MarginPeekBar({ controller, index, onOpen, className }: MarginPeekBarProps): ReactElement {
  const { selection, activePageId } = useDocument(controller.doc);
  const entry = index.byId.get(selection.ids.at(-1) ?? "") ?? index.entries.find(({ pageId }) => pageId === activePageId) ?? index.entries[0];
  const open = (): void => {
    controller.setMarginsTab("margins");
    controller.setMarginsOpen(true);
  };
  return (
    <div className={className ? `dg-peek ${className}` : "dg-peek"}>
      <button type="button" className="dg-btn dg-peek-note" title="Open margins" style={{ justifyContent: "flex-start", ...(entry && getMarkTint(entry.shape)) }} onClick={onOpen ?? open}>
        {entry ? (
          <>
            <span className="dg-chip">{getPageLabel(entry.pageNumber)}</span>
            <span className={entry.text ? getQuoteClass(entry) : "dg-quote"}>
              <MarkQuote entry={entry} />
            </span>
          </>
        ) : (
          <span className="dg-quote">No marks yet</span>
        )}
      </button>
    </div>
  );
}
