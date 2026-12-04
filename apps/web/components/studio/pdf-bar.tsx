"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import { Icon } from "./icons";
import type { StudioApi } from "./types";

/**
 * The PDF overlay: the `.pdfbar` toolbar plus the find host (`#findhost`).
 * Rendered hidden unless the open document is a PDF. The hidden file input is owned by the lead.
 */
export function PdfBar({ api }: { api: StudioApi }) {
  const { pdf } = api;
  const single = pdf.view === "single";
  const { fit } = pdf;

  return (
    <div className="ovr" id="ovr" hidden={api.doc !== "pdf"}>
      <div className="pdfbar" id="pdfbar" role="toolbar" aria-label="PDF controls">
        <span className="pc pc-nav">
          {single && (
            <button
              type="button"
              className="ib"
              data-a="prev"
              title="Previous page (←)"
              aria-label="Previous page"
              disabled={pdf.page <= 1}
              onClick={() => pdf.goToPage(pdf.page - 1)}
            >
              <Icon name="chev" className="rot-cw" />
            </button>
          )}
          {/* a readout, not a control: it has no action, so it is not a focusable button */}
          <span className="pg ro" data-a="page" role="status" title="Current page" aria-label={`Page ${pdf.page} of ${pdf.pageCount}`}>
            {pdf.page} / {pdf.pageCount}
          </span>
          {single && (
            <button
              type="button"
              className="ib"
              data-a="next"
              title="Next page (→)"
              aria-label="Next page"
              disabled={pdf.page >= pdf.pageCount}
              onClick={() => pdf.goToPage(pdf.page + 1)}
            >
              <Icon name="chev" className="rot-ccw" />
            </button>
          )}
        </span>
        <i className="sep pc-nav" />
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
        <button
          type="button"
          className={fit.active ? "tx fit on" : "tx fit"}
          data-a="fit"
          title={fit.title}
          disabled={!fit.canFit}
          // enabled once the PDF page size is known (after load); a dev-time state restore can make the first client render differ from the server HTML
          suppressHydrationWarning
          onClick={fit.cycle}
        >
          <Icon name="fit" />
          <i className="led" />
          <span className="fl">{fit.label}</span>
        </button>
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
        <i className="sep" />
        <button
          type="button"
          className={api.findOpen ? "tx on" : "tx"}
          data-a="find"
          title="Find in document (⌘F)"
          aria-pressed={api.findOpen}
          onClick={() => api.setFindOpen(!api.findOpen)}
        >
          <Icon name="find" />
          <span className="tt">Find</span>
        </button>
        <button type="button" className="tx" data-a="open" title="Open PDF file" onClick={pdf.openPicker}>
          <Icon name="open" />
          <span className="tt">Open</span>
        </button>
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

  const close = () => {
    api.setFindOpen(false);
    find.clear();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) find.prev();
      else find.next();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  const hasQuery = find.query !== "";
  const count = find.isSearching
    ? "…"
    : find.matches.length
      ? `${find.activeIndex + 1}/${find.matches.length}`
      : "0/0";

  return (
    <div className="fb">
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
