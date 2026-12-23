/**
 * The drawings a visitor saved in this browser: one list under one key. Every change reads the list as it is stored
 * now, changes one drawing and writes the list back, so two tabs keep each other's drawings. Records this version cannot
 * read (damaged ones, or ones from a newer version) stay in the list untouched.
 *
 * Records without a `version` are from the first studio: `{ id, name, shapes, createdAt, updatedAt }`, where `shapes` is
 * a flat list and neither the document nor the PDF pages were kept. They are read as they are and rewritten only when
 * the visitor edits or renames them.
 */

import { migrateShapes, SHAPE_VERSION, validateShapes, type DrawShape } from "@n-uf/doodl";
import type { StudioStorage } from "./preview-frame";

export const DRAWINGS_KEY = "doodl-app-drawings";
const RECORD_VERSION = 2;

/** What the marks were drawn on. A visitor's own PDF is never stored, only its name and a fingerprint of its content. */
export type DrawingDocument =
  | { kind: "web" }
  | { kind: "sample"; id: string }
  | { kind: "file"; name: string; fingerprint: string };

/** A mark and its PDF page (1-indexed; none on the web document). */
export interface PlacedShape {
  shape: DrawShape;
  page?: number;
}

export interface Drawing {
  id: string;
  name: string;
  /** `null`: an old drawing, which did not record it (see `isOnWebDocument`) */
  document: DrawingDocument | null;
  shapes: PlacedShape[];
  createdAt: number;
  updatedAt: number;
  /** The record is kept, but this version cannot read its marks (`shapes` is empty then) */
  unreadable: boolean;
}

/** Why the list could not be read: it is not valid JSON, or the browser does not let the site read it. */
export type ReadProblem = "damaged" | "blocked";
/** `deleted` and `changed`: by another tab, since this one read the drawing. */
export type WriteProblem = ReadProblem | "full" | "deleted" | "changed";
export type Failed = { ok: false; reason: WriteProblem };
export type Written = { ok: true } | Failed;

/** What `deleteDrawing` took out, for `restoreDrawing`. */
export interface DeletedDrawing {
  record: unknown;
  at: number;
}

type GetStorage = () => StudioStorage;
type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

/** One text per document, equal for the same document. A file that was only renamed is still the same document. */
export function documentKey(document: DrawingDocument): string {
  if (document.kind === "web") return "web";
  return document.kind === "sample" ? `sample:${document.id}` : `file:${document.fingerprint}`;
}

// ── reading ──────────────────────────────────────────────────────────────────

function isDocument(value: unknown): value is DrawingDocument {
  if (!isObject(value)) return false;
  if (value.kind === "web") return true;
  if (value.kind === "sample") return typeof value.id === "string";
  return value.kind === "file" && typeof value.name === "string" && typeof value.fingerprint === "string";
}

/** The marks in the current shape format, or `null` when one of them cannot be read. */
function readShapes(shapes: unknown[], version: unknown): DrawShape[] | null {
  try {
    const read = validateShapes(migrateShapes(shapes, version === undefined ? 1 : Number(version)));
    return read.dropped ? null : read.shapes;
  } catch {
    return null; // from a newer doodl
  }
}

function readMarks(record: Fields): Pick<Drawing, "document" | "shapes"> | null {
  if (!Array.isArray(record.shapes)) return null;
  if (record.version === undefined) {
    const shapes = readShapes(record.shapes, undefined);
    return shapes && { document: null, shapes: shapes.map((shape) => ({ shape })) };
  }
  const { document } = record;
  if (record.version !== RECORD_VERSION || !isDocument(document)) return null;
  const placed: unknown[] = record.shapes;
  const paged = document.kind !== "web";
  const pages = placed.map((entry) => (isObject(entry) ? entry.page : null));
  if (!pages.every((page) => (paged ? Number.isInteger(page) && Number(page) >= 1 : page === undefined))) return null;
  const shapes = readShapes(placed.map((entry) => (entry as Fields).shape), record.shapeVersion);
  return shapes && { document, shapes: shapes.map((shape, i) => (paged ? { shape, page: Number(pages[i]) } : { shape })) };
}

function readRecord(record: unknown): Drawing | null {
  if (!isObject(record) || typeof record.id !== "string") return null;
  const time = (value: unknown) => (typeof value === "number" ? value : 0);
  const marks = readMarks(record);
  return {
    id: record.id,
    name: typeof record.name === "string" ? record.name : "Untitled drawing",
    document: marks?.document ?? null,
    shapes: marks?.shapes ?? [],
    createdAt: time(record.createdAt),
    updatedAt: time(record.updatedAt),
    unreadable: !marks,
  };
}

/** The stored records as they are, or the text that is not a list. */
function parse(text: string | null): { records: unknown[] } | { damaged: string } {
  if (text === null) return { records: [] };
  try {
    const records: unknown = JSON.parse(text);
    if (Array.isArray(records)) return { records };
  } catch {
    /* not JSON */
  }
  return { damaged: text };
}

export function readDrawings(storage: GetStorage): { drawings: Drawing[]; problem: ReadProblem | null } {
  try {
    const stored = parse(storage().getItem(DRAWINGS_KEY));
    if ("damaged" in stored) return { drawings: [], problem: "damaged" };
    return { drawings: stored.records.map(readRecord).filter((drawing) => drawing !== null), problem: null };
  } catch {
    return { drawings: [], problem: "blocked" };
  }
}

// ── writing ──────────────────────────────────────────────────────────────────

const failed = (reason: WriteProblem): Failed => ({ ok: false, reason });

/** Firefox has a name of its own for a full storage. */
function writeProblem(error: unknown): "full" | "blocked" {
  const name = (error as { name?: unknown } | null)?.name;
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" ? "full" : "blocked";
}

/**
 * Reads the list, lets `edit` change it and writes it back. A list that is not valid JSON is refused, or, with
 * `putAside`, copied under that key first and replaced.
 */
function change(storage: GetStorage, edit: (records: unknown[]) => unknown[] | WriteProblem, putAside?: string): Written {
  try {
    const store = storage();
    const stored = parse(store.getItem(DRAWINGS_KEY));
    if ("damaged" in stored) {
      if (!putAside) return failed("damaged");
      store.setItem(putAside, stored.damaged);
    }
    const next = edit("damaged" in stored ? [] : stored.records);
    if (typeof next === "string") return failed(next);
    store.setItem(DRAWINGS_KEY, JSON.stringify(next));
    return { ok: true };
  } catch (error) {
    return failed(writeProblem(error));
  }
}

const indexOf = (records: unknown[], id: string) => records.findIndex((record) => isObject(record) && record.id === id);

function changeOne(storage: GetStorage, id: string, edit: (record: Fields) => Fields | WriteProblem): Written {
  return change(storage, (records) => {
    const at = indexOf(records, id);
    if (at < 0) return "deleted";
    const next = edit(records[at] as Fields);
    return typeof next === "string" ? next : records.map((record, i) => (i === at ? next : record));
  });
}

export interface DrawingContent {
  document: DrawingDocument;
  shapes: readonly PlacedShape[];
}

const content = ({ document, shapes }: DrawingContent) => ({ version: RECORD_VERSION, shapeVersion: SHAPE_VERSION, document, shapes });

/** Adds a drawing. `damagedKept`: the list could not be read, so it was put aside under a key of its own. */
export function createDrawing(
  storage: GetStorage,
  drawing: DrawingContent & { id: string; name: string },
  now = Date.now(),
): { ok: true; updatedAt: number; damagedKept: boolean } | Failed {
  const { id, name } = drawing;
  const damagedKept = readDrawings(storage).problem === "damaged";
  const written = change(
    storage,
    (records) => [...records, { id, name, ...content(drawing), createdAt: now, updatedAt: now }],
    `${DRAWINGS_KEY}-damaged-${now}`,
  );
  return written.ok ? { ok: true, updatedAt: now, damagedKept } : written;
}

/**
 * Replaces the marks of a drawing. `seen` is its `updatedAt` as this tab last read or wrote it: when another tab has
 * changed the marks since, nothing is written.
 */
export function updateDrawing(
  storage: GetStorage,
  id: string,
  marks: DrawingContent,
  seen: number,
  now = Date.now(),
): { ok: true; updatedAt: number } | Failed {
  const updatedAt = Math.max(now, seen + 1);
  const written = changeOne(storage, id, (record) =>
    readRecord(record)?.updatedAt === seen ? { ...record, ...content(marks), updatedAt } : "changed",
  );
  return written.ok ? { ok: true, updatedAt } : written;
}

/** Renaming is not an edit of the marks: `updatedAt` stays. */
export function renameDrawing(storage: GetStorage, id: string, name: string): Written {
  return changeOne(storage, id, (record) => ({ ...record, name }));
}

export function deleteDrawing(storage: GetStorage, id: string): { ok: true; deleted: DeletedDrawing } | Failed {
  const deleted: DeletedDrawing = { record: null, at: -1 };
  const written = change(storage, (records) => {
    deleted.at = indexOf(records, id);
    if (deleted.at < 0) return "deleted";
    deleted.record = records[deleted.at];
    return records.filter((_, i) => i !== deleted.at);
  });
  return written.ok ? { ok: true, deleted } : written;
}

/** Puts a deleted drawing back where it was, exactly as it was. */
export function restoreDrawing(storage: GetStorage, { record, at }: DeletedDrawing): Written {
  return change(storage, (records) =>
    isObject(record) && indexOf(records, String(record.id)) >= 0 ? records : [...records.slice(0, at), record, ...records.slice(at)],
  );
}

// ── documents ────────────────────────────────────────────────────────────────

/** More than the longest passage the web document shares with the sample guide PDF (42), counted without spaces. */
const TELLING_LENGTH = 50;
const squeeze = (text: string) => text.replace(/\s+/g, "");

/**
 * Whether an old drawing was made on the web document. All its marks are from one document, and only a text highlight
 * says from which: one with a long enough passage of the document's present text settles it. Without one the document is
 * not known.
 */
export function isOnWebDocument(shapes: readonly PlacedShape[], documentText: string): boolean {
  const text = squeeze(documentText);
  return shapes.some(({ shape }) => {
    const marked = shape.type === "text-highlight" && typeof shape.text === "string" ? squeeze(shape.text) : "";
    return marked.length >= TELLING_LENGTH && text.includes(marked);
  });
}

/** Read in pieces, so a large PDF neither fills the memory nor holds up the page. */
const PIECE = 1 << 20;

/** A 53-bit hash (cyrb53) of the file's bytes, with its size: enough to know a file again, not a proof against forgery. */
export async function fileFingerprint(file: Blob): Promise<string> {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let start = 0; start < file.size; start += PIECE) {
    for (const byte of new Uint8Array(await file.slice(start, start + PIECE).arrayBuffer())) {
      a = Math.imul(a ^ byte, 2654435761);
      b = Math.imul(b ^ byte, 1597334677);
    }
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${file.size}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}
