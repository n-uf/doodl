"use client";

/**
 * The phone's bottom panel, top to bottom: the opened part (the text of the current mark, or the list of all marks), the
 * text line (opened, it holds previous, next, the list button and the word count), the style row (with show / hide and
 * Delete, which stay where they are in every state) and the tools. The first two grow upwards over the page.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";
import { afterDelete, stepMark } from "./mark-nav";
import { phoneRows, pressToggle, wordsLabel, type PanelView } from "./mark-text";
import { CopyButton, cx, TITLE, useEndRoom, useLift } from "./mark-text-views";
import { GROUP_ICONS } from "./shapes-explorer";
import { revealScroll } from "./sidebar-split";
import type { StudioApi } from "./types";
import { markReader, useExpand, useHeight, type MarkText } from "./use-mark-text";

/** The panel's two permanent rows (studio.css `.tray`), and the height the text line adds (`.mrow.on`). */
const PANEL_H = 92;
const ROW_H = 39;
/** The soft bottom edge of the opened part (studio.css `.mfull-scroll`). */
const FADE = 12;
/** How long after a step a change of the panel's height still belongs to it. */
const SETTLING_MS = 2500;

/** Every mark in reading order, with what a list row shows. `text` is null for a PDF page that was never drawn. */
function useMarkList(api: StudioApi, mark: MarkText, active: boolean) {
  const { entries, doc, textVersion, textScale, textLayerSelector } = api;
  const { order, known } = mark;
  return useMemo(() => {
    void textVersion;
    if (!active) return [];
    const read = markReader({ doc, textLayerSelector, textScale });
    const byId = new Map(entries.map((e) => [e.shape.id, e]));
    return order.flatMap((id) => {
      const entry = byId.get(id);
      if (!entry) return [];
      const now = read(entry);
      if (now.loaded) known.set(id, now.content);
      return [{ id, shape: entry.shape, page: entry.page, text: now.loaded ? now.content : (known.get(id) ?? null) }];
    });
  }, [active, entries, order, known, doc, textVersion, textScale, textLayerSelector]);
}

export function PhonePanel({ api, mark, styles, tools }: { api: StudioApi; mark: MarkText; styles: ReactNode; tools: ReactNode }) {
  const opener = useRef<HTMLButtonElement>(null);
  const lister = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [listing, setListing] = useState(false);
  // what the show / hide button hid, for its next press
  const hidden = useRef<PanelView | null>(null);
  const { up, toggle, open } = useExpand(api.showText && mark.hasMark, opener, {
    inside: row,
    // Escape closes the list first, then the text
    first: () => {
      if (!listing) return false;
      if (document.getElementById("mfull")?.contains(document.activeElement)) lister.current?.focus({ preventScroll: true });
      setListing(false);
      return true;
    },
  });
  useEffect(() => {
    if (!up) setListing(false); // eslint-disable-line react-hooks/set-state-in-effect
  }, [up]);
  const list = up && listing;
  const rows = phoneRows(mark, api.showText, up);
  const items = useMarkList(api, mark, up);

  const textScroller = useRef<HTMLDivElement>(null);
  const listScroller = useRef<HTMLDivElement>(null);
  const [measureText, textHeight] = useHeight();
  const [measureList, listHeight] = useHeight();
  const height = up ? (list ? listHeight : textHeight) : 0;
  useEffect(() => {
    if (textScroller.current) textScroller.current.scrollTop = 0;
  }, [mark.text, up]);
  // the current mark's row is in view when the list shows
  useLayoutEffect(() => {
    const el = listScroller.current;
    const current = el?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !el || !current) return;
    el.scrollTop = revealScroll({
      rowTop: current.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop,
      rowHeight: current.offsetHeight,
      scrollTop: el.scrollTop,
      viewport: el.clientHeight,
      content: el.scrollHeight,
      fade: FADE,
    });
  }, [list, mark.id, items.length]);

  useLift(row, () => (rows.line ? ROW_H : 0) + height, [rows.line, height]);
  // the document can be scrolled clear of the panel, however high it is
  useEndRoom(
    row,
    () => {
      const box = row.current?.closest<HTMLElement>(".tbox");
      return box ? box.getBoundingClientRect().bottom - PANEL_H - (rows.line ? ROW_H : 0) - height : null;
    },
    [rows.line, height],
  );
  const { setFollow } = mark;
  useEffect(() => {
    setFollow(up);
    return () => setFollow(false);
  }, [up, setFollow]);

  /** Where the panel will start once it has its new height, in the window. */
  const panelTop = useCallback(() => {
    const box = row.current?.closest<HTMLElement>(".tbox");
    if (!box) return window.innerHeight;
    const open = box.querySelector<HTMLElement>(".mpane:not(.off)");
    return box.getBoundingClientRect().bottom - PANEL_H - ROW_H - (open?.offsetHeight ?? 0);
  }, []);
  // a mark asked for (a step, a row of the list, what follows a delete): picked as the Shapes list picks it
  const asked = useRef(0);
  useEffect(() => {
    if (mark.going === null) return;
    asked.current = Date.now();
    if (api.tool !== "select") api.setTool("select");
    api.locate(mark.going, panelTop);
  }, [mark.going]); // eslint-disable-line react-hooks/exhaustive-deps
  // its text can arrive late (a PDF page still being drawn) and make the panel taller: the mark stays above it. Opening
  // the panel or the list moves nothing.
  useEffect(() => {
    const id = mark.id;
    if (!up || id === null || Date.now() - asked.current > SETTLING_MS) return;
    const t = setTimeout(() => api.reveal(id, panelTop), 200);
    return () => clearTimeout(t);
  }, [height]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = mark.order.length;
  const at = mark.id === null ? 0 : mark.order.indexOf(mark.id) + 1;
  const step = (delta: 1 | -1) => {
    const next = stepMark(mark.order, mark.id, delta);
    if (next === null) return;
    setListing(false);
    mark.go(next);
  };
  const openLabel = up ? "Show one line" : "Show the whole text";
  const listLabel = "All marks";
  const showOrHide = () => {
    const next = pressToggle(api.showText, { open: up, list }, hidden.current, mark.hasText);
    hidden.current = next.hidden;
    asked.current = 0;
    api.setShowText(next.showText);
    if (next.open) open();
    setListing(next.list);
  };

  return (
    <>
      <div className={cx("mfull", up && "up", mark.swapping && "swap")} id="mfull" role="region" aria-label={TITLE} inert={!up} style={{ height }}>
        <div className="mpanes">
          <div className={cx("mpane", list && "off")} inert={list} ref={measureText}>
            <div className="mfull-scroll" ref={textScroller} tabIndex={up && !list ? 0 : -1}>
              <p className={mark.text ? undefined : "no"}>{mark.text || "No text under this mark."}</p>
            </div>
          </div>
          <div className={cx("mpane", !list && "off")} inert={!list} ref={measureList}>
            <div className="mfull-scroll" ref={listScroller}>
              <ol className="mall" aria-label={listLabel}>
                {items.map((item, i) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="mt-b mrw"
                      aria-current={item.id === mark.id ? "true" : undefined}
                      onClick={() => {
                        lister.current?.focus({ preventScroll: true });
                        setListing(false);
                        mark.go(item.id);
                      }}
                    >
                      <span className="k">{i + 1}</span>
                      <Icon name={GROUP_ICONS[item.shape.type] ?? "marks"} />
                      <span className="sr">{api.shapeLabel(item.shape)}:</span>
                      <span className={cx("x", !item.text && "no")}>{item.text === null ? "Not loaded yet" : item.text || "No text"}</span>
                      {item.page !== undefined && <span className="pg">p. {item.page}</span>}
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </div>
      <div className={cx("mrow", rows.line && "on", up && "up", list && "lst", mark.swapping && "swap")} id="mrow" ref={row} inert={!rows.line}>
        <div className="mtx">
          <div className="mln">
            <button
              type="button"
              className="mt-b mopen"
              inert={up}
              aria-label={openLabel}
              aria-describedby="mline-text-1"
              aria-expanded={up}
              aria-controls="mfull"
              onClick={() => {
                opener.current?.focus({ preventScroll: true });
                toggle();
              }}
            >
              <span className="t1" id="mline-text-1">
                {mark.page !== undefined && <span className="mt-pg">p. {mark.page} </span>}
                {mark.text}
              </span>
            </button>
            <div className="mnav" role="group" aria-label="Marks" inert={!up}>
              <button type="button" className="mt-b mib" id="mprev" aria-label="Previous mark" title="Previous mark" disabled={total < 2} onClick={() => step(-1)}>
                <Icon name="left" />
              </button>
              {/* wide enough for two digits on both sides (three from a hundred marks), so no button moves at a step */}
              <span className="mcnt" style={{ width: total < 100 ? 48 : 68 }} aria-live="polite">
                <span aria-hidden="true">
                  {at} / {total}
                </span>
                <span className="sr">
                  Mark {at} of {total}
                </span>
              </span>
              <button type="button" className="mt-b mib" id="mnext" aria-label="Next mark" title="Next mark" disabled={total < 2} onClick={() => step(1)}>
                <Icon name="right" />
              </button>
              <button
                type="button"
                ref={lister}
                className={cx("mt-b mib mls", list && "on")}
                id="mlistall"
                aria-label={listLabel}
                title={listLabel}
                aria-pressed={list}
                onClick={() => {
                  asked.current = 0;
                  setListing((l) => !l);
                }}
              >
                <Icon name="rows" />
              </button>
              {/* what does not fit beside the buttons wraps out of sight: first the page, then the count */}
              <span className="mwc">
                <i />
                <span>{mark.text ? wordsLabel(mark.words) : "no text"}</span>
                {mark.page !== undefined && <span>&nbsp;· page {mark.page}</span>}
              </span>
            </div>
          </div>
          <button
            type="button"
            ref={opener}
            className="mt-b mtgl"
            aria-label={openLabel}
            title={openLabel}
            aria-expanded={up}
            aria-controls="mfull"
            onClick={toggle}
          >
            <Icon name="chevup" />
          </button>
          <CopyButton mark={mark} className="mt-b mcp" />
        </div>
      </div>
      <div className="mctx" id="mctx">
        <div className="mstyle">{styles}</div>
        <button
          type="button"
          className={cx("mt-b mib mtg", rows.line && "on")}
          id="mtoggle"
          aria-label={TITLE}
          title={TITLE}
          aria-pressed={api.showText}
          disabled={!rows.toggle}
          onClick={showOrHide}
        >
          <Icon name="textframe" />
        </button>
        <button
          type="button"
          className="mt-b mib"
          id="mdel"
          aria-label="Delete the mark"
          title="Delete the mark"
          disabled={api.selectedIds.length === 0}
          onClick={() => {
            // a mark asked for and not selected yet (its page is being drawn): the selection is still the one before
            if (mark.going !== null && !api.selectedIds.includes(mark.going)) return;
            // opened, the panel moves on: to the next mark, else the previous one
            const next = up && mark.id !== null ? afterDelete(mark.order, mark.id) : null;
            if (next !== null) mark.go(next);
            api.deleteSelected();
          }}
        >
          <Icon name="trash" />
        </button>
      </div>
      {tools}
    </>
  );
}
