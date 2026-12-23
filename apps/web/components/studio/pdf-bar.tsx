"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "./icons";
import type { StudioApi } from "./types";
import { useEscape } from "./use-escape";

/** A step to the page before or after the current one. */
function PageStep({ api: { pdf }, delta }: { api: StudioApi; delta: -1 | 1 }) {
  const back = delta === -1;
  return (
    <button
      type="button"
      className="ib"
      data-a={back ? "prev" : "next"}
      title={back ? "Previous page (←)" : "Next page (→)"}
      aria-label={back ? "Previous page" : "Next page"}
      disabled={back ? pdf.page <= 1 : pdf.page >= pdf.pageCount}
      onClick={() => pdf.goToPage(pdf.page + delta)}
    >
      <Icon name="chev" className={back ? "rot-cw" : "rot-ccw"} />
    </button>
  );
}

/** A readout, not a control: it has no action, so it is not a focusable button. */
function PageCount({ api: { pdf } }: { api: StudioApi }) {
  return (
    <span className="pg ro" data-a="page" role="status" title="Current page" aria-label={`Page ${pdf.page} of ${pdf.pageCount}`}>
      {pdf.page} / {pdf.pageCount}
    </span>
  );
}

function Zoom({ api: { pdf } }: { api: StudioApi }) {
  return (
    <span className="pc">
      <button type="button" className="ib" data-a="zout" title="Zoom out" aria-label="Zoom out" onClick={pdf.zoomOut}>
        <Icon name="zoomout" />
      </button>
      <button type="button" className="zp" data-a="zreset" title="Reset zoom to 100%" onClick={pdf.zoomReset}>
        {Math.round(pdf.scale * 100)}%
      </button>
      <button type="button" className="ib" data-a="zin" title="Zoom in" aria-label="Zoom in" onClick={pdf.zoomIn}>
        <Icon name="zoomin" />
      </button>
    </span>
  );
}

/** One button for the three fits, one after the other; its label says which. */
function Fit({ api: { pdf } }: { api: StudioApi }) {
  const { fit } = pdf;
  return (
    <button
      type="button"
      className={fit.active ? "tx fit on" : "tx fit"}
      data-a="fit"
      title={fit.title}
      aria-label={`Fit ${fit.label.toLowerCase()}`}
      disabled={!fit.canFit}
      // enabled once the PDF page size is known (after load); a dev-time state restore can make the first client render differ from the server HTML
      suppressHydrationWarning
      onClick={fit.cycle}
    >
      <Icon name="fit" />
      <i className="led" />
      <span className="fl">{fit.label}</span>
    </button>
  );
}

function ViewMode({ api: { pdf } }: { api: StudioApi }) {
  const single = pdf.view === "single";
  return (
    <button
      type="button"
      className="ib"
      data-a="view"
      title={single ? "Scroll all pages" : "Single page view"}
      aria-label="View mode"
      onClick={() => pdf.setView(single ? "scroll" : "single")}
    >
      <Icon name={single ? "list" : "single"} />
    </button>
  );
}

function FindButton({ api }: { api: StudioApi }) {
  return (
    <button
      type="button"
      className={api.findOpen ? "tx on" : "tx"}
      data-a="find"
      title="Find in document (⌘F)"
      aria-label="Find"
      aria-pressed={api.findOpen}
      onClick={() => api.setFindOpen(!api.findOpen)}
    >
      <Icon name="find" />
      <span className="tt">Find</span>
    </button>
  );
}

function OpenButton({ api: { pdf } }: { api: StudioApi }) {
  return (
    <button type="button" className="tx" data-a="open" title="Open PDF file" aria-label="Open" onClick={pdf.openPicker}>
      <Icon name="open" />
      <span className="tt">Open</span>
    </button>
  );
}

/**
 * The PDF's controls in the right rail of a phone held sideways: the pages, find and fit, and the rest in a strip beside
 * the rail. In a rail too low for all of them the fit is in the strip too (studio.css shows one of the two).
 */
export function PdfRail({ api }: { api: StudioApi }) {
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const close = () => {
    if (strip.current?.contains(document.activeElement)) more.current?.focus({ preventScroll: true });
    setOpen(false);
  };
  useEscape(open, close, { places: () => [strip.current] });
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.(".pmore")) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  return (
    <>
      <PageStep api={api} delta={-1} />
      <PageCount api={api} />
      <PageStep api={api} delta={1} />
      <FindButton api={api} />
      <Fit api={api} />
      <span className="pmore">
        <button
          type="button"
          ref={more}
          className={open ? "ib on" : "ib"}
          id="pdfmore"
          title="More PDF controls"
          aria-label="More PDF controls"
          aria-expanded={open}
          aria-controls="pdfstrip"
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name="more" />
        </button>
        <div className={open ? "pstrip on" : "pstrip"} id="pdfstrip" role="group" aria-label="More PDF controls" inert={!open} ref={strip}>
          <Zoom api={api} />
          <Fit api={api} />
          <ViewMode api={api} />
          <OpenButton api={api} />
        </div>
      </span>
    </>
  );
}

/**
 * The PDF overlay: the `.pdfbar` toolbar plus the find host (`#findhost`).
 * Rendered hidden unless the open document is a PDF. The hidden file input is owned by the lead.
 */
export function PdfBar({ api }: { api: StudioApi }) {
  const single = api.pdf.view === "single";

  return (
    <div className="ovr" id="ovr" hidden={api.doc !== "pdf"}>
      <div className="pdfbar" id="pdfbar" role="toolbar" aria-label="PDF controls">
        <span className="pc pc-nav">
          {single && <PageStep api={api} delta={-1} />}
          <PageCount api={api} />
          {single && <PageStep api={api} delta={1} />}
        </span>
        <i className="sep pc-nav" />
        <Zoom api={api} />
        <Fit api={api} />
        <ViewMode api={api} />
        <i className="sep" />
        <FindButton api={api} />
        <OpenButton api={api} />
      </div>
      <div id="findhost">{api.findOpen && <FindBar api={api} />}</div>
    </div>
  );
}

/** The `.fb` find bar. Mount it only while find is open: it focuses and selects its input on mount. */
export function FindBar({ api }: { api: StudioApi }) {
  const { find } = api;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  // it stays open while one works in the document: Escape is for it only while the focus is in it
  const bar = useRef<HTMLDivElement>(null);
  useEscape(
    true,
    () => {
      api.setFindOpen(false);
      find.clear();
    },
    { places: () => [bar.current], focusedOnly: true },
  );

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) find.prev();
      else find.next();
    }
  };

  const hasQuery = find.query !== "";
  const count = find.isSearching
    ? "…"
    : find.matches.length
      ? `${find.activeIndex + 1}/${find.matches.length}`
      : "0/0";

  return (
    <div className="fb" ref={bar}>
      <button
        type="button"
        className="aa"
        aria-pressed={find.caseSensitive}
        title="Match case"
        aria-label="Match case"
        onClick={() => find.setCaseSensitive(!find.caseSensitive)}
      >
        Aa
      </button>
      <span className="fin">
        <input
          ref={inputRef}
          type="text"
          placeholder="Find in PDF…"
          aria-label="Find in PDF"
          spellCheck={false}
          value={find.query}
          onChange={(e) => find.setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="fx"
          aria-label="Clear search"
          hidden={!hasQuery}
          onClick={() => {
            find.setQuery("");
            inputRef.current?.focus();
          }}
        >
          <Icon name="x" />
        </button>
      </span>
      <span className="fc" hidden={!hasQuery}>
        {count}
      </span>
      <button type="button" className="ib" data-f="prev" title="Previous match (⇧↵)" aria-label="Previous match" onClick={find.prev}>
        <Icon name="up" />
      </button>
      <button type="button" className="ib" data-f="next" title="Next match (↵)" aria-label="Next match" onClick={find.next}>
        <Icon name="down" />
      </button>
    </div>
  );
}
