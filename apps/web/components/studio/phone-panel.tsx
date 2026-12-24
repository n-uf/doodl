"use client";

/**
 * The phone's bottom panel, top to bottom: the opened part (the text of the current mark, or the list of all marks), the
 * text line (opened, it holds previous, next, the list button and the word count), the style row (with show / hide and
 * Delete, which stay where they are in every state) and the tools. The first two grow upwards over the page.
 *
 * On a phone held sideways the tools and the style are in the left rail, and what is left of the panel is one line, there
 * while a mark is selected, with the same opened part over it. It is one component in both, so a turn keeps what is open.
 */

import { getAnnotationType } from "@n-uf/doodl-react-pdf";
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
/** Sideways: the line (studio.css `.mside`), and the space under it that others keep from it. */
const SIDE_H = 44;
const SIDE_GAP = 8;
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

/** What the line sideways says: which mark, and its text, or its name where it has none. It keeps saying it while it leaves. */
interface SideLine {
  at: number;
  total: number;
  text: string;
  page: number | undefined;
}

export interface PhonePanelProps {
  api: StudioApi;
  mark: MarkText;
  sideways: boolean;
  /** The style row and the tools; sideways both are in the left rail. */
  styles: ReactNode;
  tools: ReactNode;
}

export function PhonePanel({ api, mark, sideways, styles, tools }: PhonePanelProps) {
  const opener = useRef<HTMLButtonElement>(null);
  const lister = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [listing, setListing] = useState(false);
  // what the show / hide button hid, for its next press
  const hidden = useRef<PanelView | null>(null);
  // sideways the line is there for a selected mark (or one that is about to be), and nothing hides it
  const picked = api.selectedIds.length > 0 || mark.going !== null;
  const { up, toggle, open } = useExpand(mark.hasMark && (sideways ? picked : api.showText), opener, {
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

  /** The opened part: it is there in both layouts. */
  const panes = useRef<HTMLDivElement>(null);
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

  const lineOn = sideways ? picked : rows.line;
  const lineH = sideways ? SIDE_H : ROW_H;
  const always = sideways ? 0 : PANEL_H;
  /** The bottom of the panel, in the window; the tray keeps its place while the panel moves in it. */
  const bottom = useCallback(() => panes.current?.closest<HTMLElement>(".tray")?.getBoundingClientRect().bottom, []);
  useLift(panes, () => (lineOn ? lineH + (sideways ? SIDE_GAP : 0) : 0) + height, [lineOn, lineH, sideways, height]);
  // the document can be scrolled clear of the panel, however high it is
  useEndRoom(
    panes,
    () => {
      const from = bottom();
      return from === undefined || (sideways && !lineOn) ? null : from - always - (lineOn ? lineH : 0) - height;
    },
    [lineOn, lineH, always, sideways, height],
  );
  const { setFollow } = mark;
  useEffect(() => {
    setFollow(up);
    return () => setFollow(false);
  }, [up, setFollow]);

  /** Where the panel will start once it has its new height, in the window. */
  const panelTop = useCallback(() => {
    const from = bottom();
    if (from === undefined) return window.innerHeight;
    // (sideways the line comes closed, and stays as it is)
    const shown = sideways && !panes.current?.classList.contains("up") ? null : panes.current?.querySelector<HTMLElement>(".mpane:not(.off)");
    return from - always - lineH - (shown?.offsetHeight ?? 0);
  }, [bottom, sideways, always, lineH]);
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

  const remove = () => {
    // a mark asked for and not selected yet (its page is being drawn): the selection is still the one before
    if (mark.going !== null && !api.selectedIds.includes(mark.going)) return;
    // opened, the panel moves on: to the next mark, else the previous one
    const next = up && mark.id !== null ? afterDelete(mark.order, mark.id) : null;
    if (next !== null) mark.go(next);
    // sideways the line leaves with its mark: the focus goes to the tools
    else if (sideways) document.querySelector<HTMLElement>("#pins [aria-pressed=true]")?.focus({ preventScroll: true });
    api.deleteSelected();
  };

  // what the line sideways says; while it leaves it says the last again
  const named = !mark.hasText || mark.id === null;
  const shape = mark.id === null ? undefined : api.entries.find((e) => e.shape.id === mark.id)?.shape;
  const name = shape ? api.shapeLabel(shape) : `${api.selectedIds.length} marks selected`;
  const now: SideLine = { at, total, text: named ? name : mark.text, page: named ? undefined : mark.page };
  const [said, setSaid] = useState(now);
  if (picked && (Object.keys(now) as (keyof SideLine)[]).some((k) => now[k] !== said[k])) setSaid(now);

  const count = (
    <span aria-hidden="true">
      {sideways ? said.at || "–" : at} / {sideways ? said.total : total}
    </span>
  );
  const counted = `Mark ${at} of ${total}`;
  /** Wide enough for two digits on both sides (three from a hundred marks), so no button moves at a step. */
  const countWidth = total < 100 ? 48 : 68;
  const stepper = (delta: 1 | -1) => (
    <button
      type="button"
      className="mt-b mib"
      id={delta < 0 ? "mprev" : "mnext"}
      aria-label={delta < 0 ? "Previous mark" : "Next mark"}
      title={delta < 0 ? "Previous mark" : "Next mark"}
      disabled={total < 2}
      onClick={() => step(delta)}
    >
      <Icon name={delta < 0 ? "left" : "right"} />
    </button>
  );
  const chevron = (
    <button
      type="button"
      ref={opener}
      className="mt-b mtgl"
      aria-label={openLabel}
      title={openLabel}
      aria-expanded={up}
      aria-controls="mfull"
      disabled={sideways && !mark.hasMark}
      onClick={toggle}
    >
      <Icon name="chevup" />
    </button>
  );
  const bin = (
    <button type="button" className="mt-b mib" id="mdel" aria-label="Delete the mark" title="Delete the mark" disabled={api.selectedIds.length === 0} onClick={remove}>
      <Icon name="trash" />
    </button>
  );
  /** The closed line: the start of the text, which opens the whole of it. */
  const textButton = (off: boolean, { text, page }: { text: string; page: number | undefined }) => (
    <button
      type="button"
      className="mt-b mopen"
      inert={off}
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
        {page !== undefined && <span className="mt-pg">p. {page} </span>}
        {text}
      </span>
    </button>
  );
  /** What does not fit beside the buttons wraps out of sight: first the page, then the count. */
  const wordCount = (
    <span className="mwc" key="words">
      <i />
      <span>{mark.text ? wordsLabel(mark.words) : "no text"}</span>
      {mark.page !== undefined && <span>&nbsp;· page {mark.page}</span>}
    </span>
  );

  return (
    <>
      <div className={cx("mfull", up && "up", mark.swapping && "swap")} id="mfull" ref={panes} role="region" aria-label={TITLE} inert={!up} style={{ height }}>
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
                      <Icon name={GROUP_ICONS[getAnnotationType(item.shape)] ?? "marks"} />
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
      {sideways ? (
        <div className={cx("mside", picked && "on", up && "up", list && "lst", mark.swapping && "swap")} id="mside" ref={row} role="group" aria-label="Selected mark" inert={!picked}>
          {stepper(-1)}
          <button
            type="button"
            ref={lister}
            className={cx("mt-b mcnt", list && "on")}
            id="mlistall"
            style={{ width: countWidth }}
            title={listLabel}
            aria-label={`${counted}: all marks`}
            aria-pressed={list}
            disabled={!mark.hasMark}
            onClick={() => {
              asked.current = 0;
              if (list) return toggle();
              open();
              setListing(true);
            }}
          >
            {count}
          </button>
          {/* told at each step, as upright; the name of a button is not */}
          <span className="sr" aria-live="polite">
            {counted}
          </span>
          {stepper(1)}
          <i className="msep" />
          {/* closed the text itself; opened how long it is, or how many marks are in the list */}
          <div className="mln">
            {textButton(up || !mark.hasMark, said)}
            <div className="mnav" inert={!up}>
              {list ? (
                <span className="mwc" key="marks">
                  <span>
                    {total} {total === 1 ? "mark" : "marks"}
                  </span>
                </span>
              ) : (
                wordCount
              )}
            </div>
          </div>
          {chevron}
          <CopyButton mark={mark} className="mt-b mcp" />
          <i className="msep" />
          {bin}
        </div>
      ) : (
        <>
          <div className={cx("mrow", rows.line && "on", up && "up", list && "lst", mark.swapping && "swap")} id="mrow" ref={row} inert={!rows.line}>
            <div className="mtx">
              <div className="mln">
                {textButton(up, mark)}
                <div className="mnav" role="group" aria-label="Marks" inert={!up}>
                  {stepper(-1)}
                  <span className="mcnt" style={{ width: countWidth }} aria-live="polite">
                    {count}
                    <span className="sr">{counted}</span>
                  </span>
                  {stepper(1)}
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
                  {wordCount}
                </div>
              </div>
              {chevron}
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
            {bin}
          </div>
          {tools}
        </>
      )}
    </>
  );
}
