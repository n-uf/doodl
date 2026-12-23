"use client";

/**
 * The sidebar's Documents: the web page and the PDFs, each with its saved drawings under it. What stands where is told by
 * documents-rows.ts, the look is documents.css. Rows come and go by their height, and the mark of what is open slides
 * along, all in one curve and time (motion.ts), so the list moves as one.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useStudio } from "@/components/providers";
import { documentKey, type Drawing } from "@/lib/drawings";
import {
  documentsOf,
  DRAWER_ROW,
  forgetDead,
  groupDrawings,
  heightOf,
  keepOrder,
  leavingRows,
  openRow,
  ROW,
  rowsOf,
  WEB_KEY,
  whenLabel,
  withLeaving,
  type DeadDrawing,
  type LeavingRow,
  type Row,
} from "./documents-rows";
import { DrawingThumb, THUMB, thumbView } from "./drawing-thumb";
import { Icon } from "./icons";
import { cx } from "./mark-text-views";
import { animate, fadeIn, glide } from "./motion";
import { DOCUMENTS_MIN, documentsHeight, revealScroll } from "./sidebar-split";
import { FADE, useEdges } from "./sidebar-text";
import type { RemovedDrawing, StudioApi } from "./types";
import { useEscape } from "./use-escape";
import { NARROW_QUERY, SIDEWAYS_QUERY, useMediaQuery } from "./use-media-query";

/** How long a row takes to come, go or move (documents.css has the same). */
export const MOVE = 300;
/** How long a deleted drawing can be brought back. */
const UNDO_MS = 6000;

type DocumentRow = Extract<Row, { kind: "document" }>;
type DrawingRowData = Extract<Row, { kind: "drawing" }>;
type Dead = DeadDrawing & { removed: RemovedDrawing };

/** Finds an element by the drawing, the document or the "more" it stands for. */
const by = (attribute: "data-id" | "data-key" | "data-more", value: string) => `[${attribute}=${JSON.stringify(value)}]`;

// ── measuring ────────────────────────────────────────────────────────────────

/** The height the list shares with the sections below it. Their sum does not change with the list's own height. */
function useRoom(list: RefObject<HTMLElement | null>): number | null {
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = list.current;
    const sidebar = el?.closest<HTMLElement>(".sb");
    const below = sidebar?.querySelector<HTMLElement>(".sbsplit");
    if (!el || !sidebar || !below) return;
    const read = () => {
      const over = Math.max(0, sidebar.scrollHeight - sidebar.clientHeight);
      const now = Math.round(el.getBoundingClientRect().height + below.getBoundingClientRect().height - over);
      // (a px of rounding, while the heights move, moves nothing)
      setRoom((was) => (was !== null && Math.abs(was - now) <= 1 ? was : now));
    };
    const ro = new ResizeObserver(read);
    for (const part of [sidebar, el, below]) ro.observe(part);
    read();
    return () => ro.disconnect();
  }, [list]);
  return room;
}

/** The time, for "now" and "14:05": it goes on while there is something to say it of. */
function useClock(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

/**
 * Calls `end` for each deleted drawing when its time for Undo is over, also when its document was folded meanwhile. It
 * waits longer while the pointer or the keyboard is on the row; `focused`: the focus is on it all the same.
 */
function useUndoTime(dead: readonly Dead[], list: RefObject<HTMLElement | null>, end: (id: string, focused: boolean) => void): void {
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const latest = useRef(end);
  useEffect(() => {
    latest.current = end;
  });
  useEffect(() => {
    const running = timers.current;
    const ids = dead.map((d) => d.drawing.id);
    for (const [id, timer] of running) {
      if (ids.includes(id)) continue;
      clearTimeout(timer);
      running.delete(id);
    }
    const over = (id: string) => {
      const row = list.current?.querySelector(by("data-id", id));
      if (row?.matches(":focus-within:has(:focus-visible)") || (row?.matches(":hover") && window.matchMedia("(hover:hover)").matches)) wait(id, 900);
      else latest.current(id, !!row?.contains(document.activeElement));
    };
    const wait = (id: string, ms: number) => running.set(id, setTimeout(() => over(id), ms));
    for (const id of ids) if (!running.has(id)) wait(id, UNDO_MS);
  }, [dead, list]);
  useEffect(() => {
    const running = timers.current;
    return () => {
      for (const timer of running.values()) clearTimeout(timer);
      running.clear();
    };
  }, []);
}

// ── one row ──────────────────────────────────────────────────────────────────

/** The box of a row: it opens when the row comes (not with the page) and closes before it goes. */
function RowBox({ h, enter, leaving, onLeft, children }: { h: number; enter: boolean; leaving: boolean; onLeft: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const first = useRef({ enter, h });
  const left = useRef(onLeft);
  useEffect(() => {
    left.current = onLeft;
  });
  useLayoutEffect(() => {
    if (first.current.enter) animate(box.current, [{ height: 0, opacity: 0 }, { height: `${first.current.h}px`, opacity: 1 }], MOVE);
  }, []);
  useLayoutEffect(() => {
    if (!leaving) return;
    const going = animate(box.current, [{ height: `${box.current?.offsetHeight ?? 0}px`, opacity: 1 }, { height: 0, opacity: 0 }], MOVE);
    if (!going) return left.current();
    going.onfinish = () => left.current();
    return () => going.cancel();
  }, [leaving]);
  return (
    <div className="rw" ref={box} style={{ height: h }} inert={leaving}>
      {children}
    </div>
  );
}

function DocumentView({
  row,
  current,
  unsaved,
  onOpen,
  onClose,
  onFold,
}: {
  row: DocumentRow;
  current: boolean;
  unsaved: boolean;
  onOpen: () => void;
  onClose: () => void;
  onFold: () => void;
}) {
  const { document: doc, count, expanded } = row;
  // the last number stays while the button fades out
  const [shown, setShown] = useState(count);
  if (count && count !== shown) setShown(count);
  return (
    <div className={cx("dc", doc.own && "own", count > 0 && "kids", doc.gone && "gone", expanded && "xp", unsaved && "loose")} data-key={doc.key}>
      <button type="button" className="o" title={doc.title} aria-label={[doc.name, ...(doc.gone ? ["not open"] : []), ...(unsaved ? ["unsaved marks"] : [])].join(", ")} aria-current={current || undefined} onClick={onOpen}>
        <span className="i">
          <Icon name="file" />
          <i className="dot" />
        </span>
        <span className="dn">{doc.name}</span>
      </button>
      <span className="tag">{doc.tag}</span>
      {doc.own && !doc.gone && (
        <button type="button" className="dx" aria-label={`Close ${doc.name}`} title="Close this PDF" onClick={onClose}>
          <Icon name="close" />
        </button>
      )}
      <button type="button" className="tw" tabIndex={count ? 0 : -1} aria-expanded={expanded} aria-label={`${shown} saved ${shown === 1 ? "drawing" : "drawings"} of ${doc.name}`} onClick={onFold}>
        <span>{shown}</span>
        <Icon name="chev" />
      </button>
    </div>
  );
}

function DrawingView({
  row,
  current,
  failing,
  naming,
  now,
  onOpen,
  onRename,
  onNamed,
  onDelete,
  onUndo,
}: {
  row: DrawingRowData;
  current: boolean;
  failing: boolean;
  naming: boolean;
  now: number;
  onOpen: () => void;
  onRename: () => void;
  /** The new name, or `null`: it stays as it was. `back`: the focus goes back to the row. */
  onNamed: (name: string | null, back: boolean) => void;
  onDelete: () => void;
  onUndo: () => void;
}) {
  const { drawing, dead, document: doc } = row;
  const { name } = drawing;
  const field = useRef<HTMLInputElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const picture = useRef<HTMLSpanElement>(null);

  const when = failing ? "not saved" : whenLabel(drawing.updatedAt, now);
  const was = useRef({ when, shapes: drawing.shapes });
  useLayoutEffect(() => {
    const before = was.current;
    was.current = { when, shapes: drawing.shapes };
    if (before.when !== when) fadeIn(time.current, 260);
    if (before.shapes !== drawing.shapes) fadeIn(picture.current?.firstElementChild, 320, 0.1);
  }, [when, drawing.shapes]);

  // The field is always there, unseen: it fades in over the name, and in the press that asks for it, so a phone raises its
  // keyboard.
  useLayoutEffect(() => {
    if (!naming || !field.current) return;
    field.current.value = name;
    field.current.focus({ preventScroll: true });
    field.current.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the name it began with; what is typed stays
  }, [naming]);
  const done = (keep: boolean, back: boolean) => {
    if (naming) onNamed(keep ? (field.current?.value ?? null) : null, back);
  };
  useEscape(naming, () => done(false, true), { places: () => [field.current], focusedOnly: true, besidePhone: true });
  const onFieldKey = (e: KeyboardEvent) => {
    const save = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s";
    if ((e.key !== "Enter" && !save) || e.nativeEvent.isComposing) return;
    e.preventDefault();
    done(true, true);
  };

  return (
    <div className={cx("dw", current && "cur", dead && "dead", naming && "nam", doc.gone && "gone", when.length > 6 && "wide")} data-id={drawing.id}>
      <button
        type="button"
        className="o"
        disabled={dead}
        aria-current={current || undefined}
        title={doc.gone && doc.own ? `${name}: choose ${doc.name} to open it` : name}
        onClick={onOpen}
        onDoubleClick={onRename}
        onKeyDown={(e) => {
          if (e.key !== "F2") return;
          e.preventDefault();
          onRename();
        }}
      >
        <span className="th" ref={picture}>
          <DrawingThumb marks={drawing.shapes} />
        </span>
        <span className="nm">{name}</span>
        {failing && <span className="sr">, not saved</span>}
      </button>
      <span className="tm" ref={time}>
        {when}
      </span>
      <input
        ref={field}
        className="ni"
        type="text"
        tabIndex={naming ? 0 : -1}
        aria-label="Name of the drawing"
        maxLength={60}
        spellCheck={false}
        autoComplete="off"
        enterKeyHint="done"
        onKeyDown={onFieldKey}
        onBlur={() => done(true, false)}
      />
      <span className="acts">
        <button type="button" className="sq" aria-label={`Rename ${name}`} title="Rename" onClick={onRename}>
          <Icon name="pen" />
        </button>
        <button type="button" className="sq" aria-label={`Delete ${name}`} title="Delete" onClick={onDelete}>
          <Icon name="trash" />
        </button>
      </span>
      <button type="button" className="sq ok" aria-label="Done" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => done(true, true)}>
        <Icon name="check" />
      </button>
      <button type="button" className="un" tabIndex={dead ? 0 : -1} aria-label={`Undo: bring back ${name}`} onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

// ── the way of a new drawing from the page into the list ─────────────────────

/** A copy of the row's picture comes from the marks on the page to its place in the list; nothing where they are not in sight. */
function flyIn(list: HTMLElement, row: Row, scrollTop: number, drawing: Drawing, scale: number): void {
  const root = list.closest<HTMLElement>("#studio");
  const card = root?.querySelector("#card")?.getBoundingClientRect();
  const thumb = list.querySelector<HTMLElement>(`${by("data-id", drawing.id)} .th`);
  const view = thumbView(drawing.shapes);
  const page = view && root?.querySelector(view.page === undefined ? "#memo" : `.pcont[data-pn="${view.page}"] .react-pdf__Page`);
  if (!root || !card || !thumb || !view || !page) return;
  const from = page.getBoundingClientRect();
  const start = { x: from.left + view.x * scale, y: from.top + view.y * scale, w: view.w * scale, h: view.h * scale };
  if (start.y > card.bottom || start.y + start.h < card.top || start.x > card.right || start.x + start.w < card.left) return;

  const origin = root.getBoundingClientRect();
  const place = list.getBoundingClientRect();
  // where the row will stand (the list is still moving), and the picture in it (documents.css)
  const end = { x: place.left + 28 + 10, y: place.top + row.y - scrollTop + (row.h - THUMB.h) / 2 };
  const flying = document.createElement("div");
  flying.className = "fly";
  flying.append(thumb.firstElementChild!.cloneNode(true));
  Object.assign(flying.style, { width: `${start.w}px`, height: `${start.h}px` });
  root.append(flying);
  const at = ({ x, y }: { x: number; y: number }) => `translate(${x - origin.left}px,${y - origin.top}px)`;
  const flight = animate(
    flying,
    [{ transform: at(start), opacity: 0 }, { opacity: 0.95, offset: 0.18 }, { transform: `${at(end)} scale(${THUMB.w / start.w})`, opacity: 1 }],
    560,
    "cubic-bezier(.45,.05,.2,1)",
  );
  if (!flight) return flying.remove();
  // the picture in the row is there when this one lands on it
  animate(thumb, [{ opacity: 0 }, { opacity: 0 }], 560);
  flight.onfinish = flight.oncancel = () => flying.remove();
}

// ── the list ─────────────────────────────────────────────────────────────────

export function Documents({ api }: { api: StudioApi }) {
  const { drawings } = useStudio();
  const { openDrawingId: openId, naming, pdfDocs, setNaming, setDrawer } = api;
  const narrow = useMediaQuery(NARROW_QUERY);
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const now = useClock(drawings.length > 0);

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set([WEB_KEY]));
  const [all, setAll] = useState<ReadonlySet<string>>(() => new Set());
  const [dead, setDead] = useState<Dead[]>([]);
  const [told, setTold] = useState({ text: "", n: 0 });
  const say = (text: string) => setTold(({ n }) => ({ text, n: n + 1 }));

  // ── what stands where ───────────────────────────────────────────────────
  const activePdf = pdfDocs.find((d) => d.id === api.activePdfId);
  const here = api.doc === "pdf" && activePdf ? documentKey(activePdf.document) : WEB_KEY;
  const target = openId ?? here;
  // what opens, opens its document's drawings too
  const [shownTarget, setShownTarget] = useState(target);
  if (shownTarget !== target) {
    setShownTarget(target);
    if (!expanded.has(here)) setExpanded(new Set([...expanded, here]));
  }

  const listed = useMemo(() => documentsOf(pdfDocs, [...drawings, ...dead.map((d) => d.drawing)]), [pdfDocs, drawings, dead]);
  const [order, setOrder] = useState<string[]>([]);
  const inOrder = keepOrder(order, listed.map((d) => d.key));
  if (inOrder.join("\n") !== order.join("\n")) setOrder(inOrder);
  const documents = useMemo(() => [...listed].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)), [listed, order]);
  const groups = useMemo(() => groupDrawings(drawings, dead), [drawings, dead]);
  const rows = useMemo(
    () => rowsOf({ documents, groups, expanded, all, openId, heights: narrow ? DRAWER_ROW : ROW }),
    [documents, groups, expanded, all, openId, narrow],
  );

  const [last, setLast] = useState(rows);
  const [leaving, setLeaving] = useState<LeavingRow[]>([]);
  if (last !== rows) {
    setLast(rows);
    setLeaving(leavingRows(last, rows, leaving));
  }
  const [began, setBegan] = useState(false);
  useEffect(() => setBegan(true), []); // eslint-disable-line react-hooks/set-state-in-effect -- the rows of the page's first picture do not come in

  // ── its height and scroll ───────────────────────────────────────────────
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const room = useRoom(list);
  const total = heightOf(rows);
  const height = room === null ? Math.min(total, DOCUMENTS_MIN) : documentsHeight({ rows: total, room, text: !narrow });
  useEdges(box, ".dlist");

  /** Where the list has to be scrolled to for a row; for a document with its first drawings. */
  const scrollFor = (row: Row): number => {
    const kin = row.kind === "document" ? rows.filter((r) => r.kind === "drawing" && r.document.key === row.key).slice(0, 3) : [];
    const end = kin.at(-1) ?? row;
    return revealScroll({ rowTop: row.y, rowHeight: end.y + end.h - row.y, scrollTop: list.current?.scrollTop ?? 0, viewport: height, content: total, fade: FADE });
  };
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);
  const fresh = naming?.fresh ? naming.id : null;
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (!placed.current) {
      placed.current = true;
      return;
    }
    const el = list.current;
    const row = openRow(rows, openId, here);
    if (!el || !row) return;
    stop.current();
    if (sideways) {
      // there the whole drawer scrolls, and the row is in its place once the others have made room
      const timer = setTimeout(() => {
        const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
        el.querySelector(by(row.kind === "drawing" ? "data-id" : "data-key", row.key))?.scrollIntoView({ block: "nearest", behavior });
      }, MOVE);
      stop.current = () => clearTimeout(timer);
    } else {
      const to = scrollFor(row);
      stop.current = glide(el, to);
      if (fresh === row.key && row.kind === "drawing" && !narrow) flyIn(el, row, to, row.drawing, api.textScale);
    }
    if (fresh) say("Saved"); // eslint-disable-line react-hooks/set-state-in-effect -- told once, with the row that shows it
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when something opens or was saved, with the rows as they are then
  }, [target, fresh]);

  // ── the focus after a press that takes its button away ──────────────────
  const wanted = useRef<string | null>(null);
  useLayoutEffect(() => {
    const selector = wanted.current;
    wanted.current = null;
    // (the ring shows only to who came by the keyboard)
    if (selector) box.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  });
  const rowButton = (row: Row | undefined, button = ".o") => {
    if (!row) return "#openPdf";
    return row.kind === "more" ? by("data-more", row.key) : `${by(row.kind === "drawing" ? "data-id" : "data-key", row.key)} ${button}`;
  };
  /** The row that takes the place of one that goes: the next drawing, else the one before (a drawing or its document). */
  const beside = (key: string) => {
    const at = rows.findIndex((row) => row.key === key);
    const next = rows[at + 1];
    if (next?.kind === "drawing" && !next.dead) return next;
    return rows.slice(0, Math.max(at, 0)).reverse().find((row) => row.kind !== "drawing" || !row.dead);
  };

  // ── what the rows do ────────────────────────────────────────────────────
  const toggle = (set: ReadonlySet<string>, key: string) => (set.has(key) ? new Set([...set].filter((k) => k !== key)) : new Set([...set, key]));

  const openDocument = ({ document: doc }: DocumentRow) => {
    if (doc.gone && !doc.own) return api.toast("This document is no longer on this site");
    if (doc.gone) api.pdf.openPicker();
    else if (doc.pdfId) api.openPdf(doc.pdfId);
    else api.openDoc("memo");
    setDrawer(false);
  };
  const closeDocument = (row: DocumentRow) => {
    if (!row.document.pdfId) return;
    const stays = row.count > 0 ? row : beside(row.key);
    wanted.current = rowButton(stays);
    api.closePdf(row.document.pdfId);
  };
  const open = ({ drawing }: DrawingRowData) => {
    if (naming?.id === drawing.id) return;
    api.openDrawing(drawing.id); // the open one too: another tab may have given it more marks
    setDrawer(false);
  };
  const named = ({ drawing }: DrawingRowData, name: string | null, back: boolean) => {
    if (back) wanted.current = `${by("data-id", drawing.id)} .o`;
    if (name?.trim() && name.trim() !== drawing.name) api.renameDrawing(drawing.id, name);
    setNaming(null);
  };
  const remove = (row: DrawingRowData) => {
    const { drawing } = row;
    const group = groups.get(row.document.key) ?? [];
    const after = group[group.findIndex((d) => d.drawing.id === drawing.id) - 1]?.drawing.id ?? null;
    const removed = api.deleteDrawing(drawing.id);
    if (!removed) return;
    setDead((was) => [...was, { drawing, after, removed }]);
    wanted.current = rowButton(row, ".un");
    say(`Deleted ${drawing.name}`);
  };
  const undo = (row: DrawingRowData) => {
    const one = dead.find((d) => d.drawing.id === row.key);
    if (!one || !api.restoreDrawing(one.removed)) return;
    setDead((was) => was.filter((d) => d !== one));
    wanted.current = rowButton(row);
  };
  useUndoTime(dead, box, (id, focused) => {
    if (focused) wanted.current = rowButton(beside(id));
    setDead((was) => forgetDead(was, id) as Dead[]);
  });

  const current = openRow(rows, openId, here);
  return (
    <div ref={box}>
      <div className="sh">Documents</div>
      <div className="docs" id="docs">
        {/* the list scrolls inside its own box, so many documents never take the whole sidebar */}
        <div className="dlist" ref={list} style={{ "--docs-h": `${height}px` } as CSSProperties}>
          <div className="dlist-in">
            {current && <div className="hl" style={{ translate: `0 ${current.y}px`, height: current.h, left: current.kind === "drawing" ? 28 : 0 }} />}
            {withLeaving(rows, leaving).map(({ row, leaving: out }) => (
              <RowBox key={row.key} h={row.h} enter={began} leaving={out} onLeft={() => setLeaving((was) => was.filter((l) => l.row.key !== row.key))}>
                {row.kind === "document" ? (
                  <DocumentView
                    row={row}
                    current={row.key === here && openId === null}
                    unsaved={api.unsavedKeys.has(row.key)}
                    onOpen={() => openDocument(row)}
                    onClose={() => closeDocument(row)}
                    onFold={() => setExpanded((was) => toggle(was, row.key))}
                  />
                ) : row.kind === "drawing" ? (
                  <DrawingView
                    row={row}
                    current={row.key === openId}
                    failing={api.failingIds.has(row.key)}
                    naming={naming?.id === row.key}
                    now={now}
                    onOpen={() => open(row)}
                    onRename={() => setNaming({ id: row.key, fresh: false })}
                    onNamed={(name, back) => named(row, name, back)}
                    onDelete={() => remove(row)}
                    onUndo={() => undo(row)}
                  />
                ) : (
                  <div className="dmo">
                    <button type="button" className="o" data-more={row.key} aria-expanded={row.left === 0} onClick={() => setAll((was) => toggle(was, row.document.key))}>
                      {row.left ? `${row.left} more` : "Fewer"}
                    </button>
                  </div>
                )}
              </RowBox>
            ))}
          </div>
        </div>
        <button
          type="button"
          className="add"
          id="openPdf"
          onClick={() => {
            api.pdf.openPicker();
            setDrawer(false);
          }}
        >
          <span className="ic">
            <Icon name="plus" />
          </span>
          Open PDF…
        </button>
      </div>
      <div className="sr" role="status">
        <span key={told.n}>{told.text}</span>
      </div>
    </div>
  );
}
