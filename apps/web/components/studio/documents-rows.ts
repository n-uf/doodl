/**
 * What the sidebar's Documents list shows, and where: each document, under it its saved drawings, the newest first.
 * Pure; the drawing of it is in documents.tsx.
 */

import { documentKey, type Drawing, type PlacedShape } from "@/lib/drawings";
import { cleanText } from "./mark-text";
import type { StudioApi } from "./types";

export const WEB_KEY = "web";
/** An old drawing, or an unreadable one, has no document: it stands with the web page, where it would open. */
export const keyOf = (drawing: Pick<Drawing, "document">): string => (drawing.document ? documentKey(drawing.document) : WEB_KEY);

// ── the documents ────────────────────────────────────────────────────────────

export interface ListedDocument {
  key: string;
  name: string;
  title: string;
  tag: "WEB" | "PDF" | "NOT OPEN";
  /** a PDF of the visitor's (it can be closed) */
  own: boolean;
  /** a closed one, which is here for its drawings */
  gone: boolean;
  /** its id in the studio; none for the web page and a closed PDF */
  pdfId: string | null;
}

/** The web page, the open PDFs, then the closed ones that have drawings. */
export function documentsOf(pdfDocs: StudioApi["pdfDocs"], drawings: readonly Pick<Drawing, "document">[]): ListedDocument[] {
  const web: ListedDocument = { key: WEB_KEY, name: "doodl.n-uf.com", title: "doodl.n-uf.com", tag: "WEB", own: false, gone: false, pdfId: null };
  const listed = [
    web,
    ...pdfDocs.map((d): ListedDocument => ({
      key: documentKey(d.document),
      name: d.name,
      title: d.label ? `${d.name} · ${d.label}` : d.name,
      tag: "PDF",
      own: d.own,
      gone: false,
      pdfId: d.id,
    })),
  ];
  for (const { document } of drawings) {
    if (!document || document.kind === "web" || listed.some((d) => d.key === documentKey(document))) continue;
    const name = document.kind === "file" ? document.name : document.id;
    // (a sample that is no longer on the site cannot be opened from a file)
    listed.push({ key: documentKey(document), name, title: name, tag: "NOT OPEN", own: document.kind === "file", gone: true, pdfId: null });
  }
  return listed;
}

/** The order the list keeps: what is there stays where it is (a PDF that closes, or opens again), new ones come last. */
export function keepOrder(order: readonly string[], keys: readonly string[]): string[] {
  return [...order.filter((key) => keys.includes(key)), ...keys.filter((key) => !order.includes(key))];
}

// ── the drawings ─────────────────────────────────────────────────────────────

/** A deleted drawing that can still be brought back: it keeps its place, after another one or first. */
export interface DeadDrawing {
  drawing: Drawing;
  after: string | null;
}
export interface ListedDrawing {
  drawing: Drawing;
  dead: boolean;
}

/** The drawings of each document, the newest first, with the deleted ones that can still be brought back. */
export function groupDrawings(drawings: readonly Drawing[], dead: readonly DeadDrawing[]): Map<string, ListedDrawing[]> {
  const groups = new Map<string, ListedDrawing[]>();
  const groupOf = (drawing: Drawing) => {
    const key = keyOf(drawing);
    return groups.get(key) ?? groups.set(key, []).get(key)!;
  };
  for (const drawing of drawings) groupOf(drawing).unshift({ drawing, dead: false });
  for (const { drawing, after } of dead) {
    if (drawings.some((d) => d.id === drawing.id)) continue;
    const group = groupOf(drawing);
    group.splice(group.findIndex((d) => d.drawing.id === after) + 1, 0, { drawing, dead: true });
  }
  return groups;
}

/** Without one of the deleted: those that stood after it stand after what it stood after. */
export function forgetDead(dead: readonly DeadDrawing[], id: string): DeadDrawing[] {
  const gone = dead.find((d) => d.drawing.id === id);
  if (!gone) return [...dead];
  return dead.filter((d) => d !== gone).map((d) => (d.after === id ? { ...d, after: gone.after } : d));
}

// ── the rows ─────────────────────────────────────────────────────────────────

/** More drawings than this are cut to the newest three, with a row that shows the rest. */
export const FEW = 4;
const NEWEST = 3;
/** Heights in px (documents.css): a document, a drawing, the row for the rest; in the drawer a finger needs more. */
export const ROW = { document: 40, drawing: 34, more: 30 };
export const DRAWER_ROW = { document: 40, drawing: 44, more: 40 };

interface Place {
  key: string;
  document: ListedDocument;
  y: number;
  h: number;
}
export type Row = Place &
  (
    | { kind: "document"; /** its drawings, without the deleted */ count: number; expanded: boolean }
    | { kind: "drawing"; drawing: Drawing; dead: boolean }
    | { kind: "more"; /** the drawings not shown; 0: all are */ left: number }
  );

export interface RowsInput {
  documents: readonly ListedDocument[];
  groups: ReadonlyMap<string, readonly ListedDrawing[]>;
  /** documents whose drawings are shown, and of these the ones with all of them */
  expanded: ReadonlySet<string>;
  all: ReadonlySet<string>;
  openId: string | null;
  heights: typeof ROW;
}

export function rowsOf({ documents, groups, expanded, all, openId, heights }: RowsInput): Row[] {
  const rows: Row[] = [];
  let y = 0;
  const add = (row: Row) => {
    rows.push(row);
    y += row.h;
  };
  for (const document of documents) {
    const group = groups.get(document.key) ?? [];
    const open = expanded.has(document.key);
    const count = group.filter((d) => !d.dead).length;
    add({ kind: "document", key: document.key, document, y, h: heights.document, count, expanded: open });
    if (!open) continue;
    const whole = group.length <= FEW || all.has(document.key);
    const shown = whole ? group : group.filter((d, i) => i < NEWEST || d.dead || d.drawing.id === openId);
    for (const { drawing, dead } of shown) add({ kind: "drawing", key: drawing.id, document, y, h: heights.drawing, drawing, dead });
    if (group.length > FEW) add({ kind: "more", key: `${document.key}+`, document, y, h: heights.more, left: group.length - shown.length });
  }
  return rows;
}

export const heightOf = (rows: readonly Row[]): number => rows.reduce((sum, row) => sum + row.h, 0);

/** The row of what is open: the drawing, or its document while its drawings are folded away. */
export const openRow = (rows: readonly Row[], openId: string | null, here: string): Row | undefined =>
  rows.find((row) => row.kind === "drawing" && row.key === openId && !row.dead) ?? rows.find((row) => row.key === here);

// ── rows on their way out ────────────────────────────────────────────────────

export interface LeavingRow {
  row: Row;
  /** the row it stood after */
  after: string | null;
}

/** The rows that leave when `rows` take the place of `before`; one that comes back is no longer leaving. */
export function leavingRows(before: readonly Row[], rows: readonly Row[], leaving: readonly LeavingRow[]): LeavingRow[] {
  const stays = new Set(rows.map((row) => row.key));
  const gone = before.flatMap((row, i) => (stays.has(row.key) ? [] : [{ row, after: before[i - 1]?.key ?? null }]));
  return [...leaving.filter(({ row }) => !stays.has(row.key) && !gone.some((one) => one.row.key === row.key)), ...gone];
}

/** All rows to draw: those on their way out stand where they stood. */
export function withLeaving(rows: readonly Row[], leaving: readonly LeavingRow[]): { row: Row; leaving: boolean }[] {
  const all = rows.map((row) => ({ row, leaving: false }));
  for (const { row, after } of leaving) all.splice(all.findIndex((one) => one.row.key === after) + 1, 0, { row, leaving: true });
  return all;
}

// ── words ────────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0);
const said = (time: number, options: Intl.DateTimeFormatOptions) => new Date(time).toLocaleString("en-GB", options);

/** When a drawing was last changed, short: "now", "14:05", "Mon", "9 Dec", "Dec 2025". Nothing for a record without a date. */
export function whenLabel(time: number, now: number): string {
  if (time <= 0) return "";
  if (now - time < 60_000) return "now";
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
  if (days === 0) return said(time, { hour: "2-digit", minute: "2-digit" });
  if (days < 7) return said(time, { weekday: "short" });
  if (new Date(time).getFullYear() === new Date(now).getFullYear()) return said(time, { day: "numeric", month: "short" });
  return said(time, { month: "short", year: "numeric" });
}

/** Words that lead nowhere at the end of a name. */
const LOOSE_END = /( (and|or|the|a|an|of|on|in|to|is|with|for))+$/;

/** A name for new marks: the first words under the first of them, without the end of a sentence before; else a number. */
export function nameFor(marks: readonly PlacedShape[], number: number): string {
  const text = marks[0]?.shape.text;
  const words = cleanText(typeof text === "string" ? text : "")
    .replace(/^[^.]{0,40}\.\s+(?=\S+ \S)/, "")
    .split(" ")
    .slice(0, 4)
    .join(" ")
    .replace(LOOSE_END, "")
    .replace(/[.,:;]+$/, "")
    .slice(0, 60);
  return words.length > 2 ? words.charAt(0).toUpperCase() + words.slice(1) : `Drawing ${number}`;
}
