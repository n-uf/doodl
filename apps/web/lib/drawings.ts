/**
 * The drawings a visitor saved in this browser. Every change reads the store as it is now, changes one drawing and
 * writes the store back, so two tabs keep each other's drawings. Records this version cannot read (damaged ones, or ones
 * from a newer version) stay in it untouched.
 *
 * The first studio kept its list under a key of its own: `{ id, name, shapes, createdAt, updatedAt }[]`, where `shapes`
 * is flat and neither the document nor the PDF pages were kept. That key is only ever read, because a tab still running
 * the first studio rewrites it whole. What the visitor does to an old drawing (a new name, deleting it) is kept here.
 */

import { createSchema } from "@n-uf/doodl";
import type { AnnotationShape } from "@n-uf/doodl-react";
import { standardShapes } from "@n-uf/doodl/shapes";
import { migrateV1Shapes, STATE_VERSION, validateShapes } from "@n-uf/doodl/state";
import type { StudioStorage } from "./preview-frame";

export const DRAWINGS_KEY = "doodl-studio-drawings";
export const OLD_DRAWINGS_KEY = "doodl-app-drawings";
/** The text of a store that was not valid JSON, when a new drawing had to replace it. */
export const DAMAGED_KEY = `${DRAWINGS_KEY}-damaged`;
const RECORD_VERSION = 2;
/** The shapes of the studio's documents. */
const SCHEMA = createSchema(standardShapes);

/** What the marks were drawn on. A visitor's own PDF is never stored, only its name and a fingerprint of its content. */
export type DrawingDocument =
  | { kind: "web" }
  | { kind: "sample"; id: string }
  | { kind: "file"; name: string; fingerprint: string };

/** A mark and its PDF page (1-indexed; none on the web document). */
export interface PlacedShape {
  shape: AnnotationShape;
  page?: number;
}

export interface Drawing {
  id: string;
  name: string;
  /** `null`: an old drawing, which did not record it (or an unreadable one) */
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

/** What `deleteDrawing` took out, for `restoreDrawing`: a record and its place, or the id of an old drawing now hidden. */
export type DeletedDrawing = { record: unknown; at: number } | { hidden: string };

type GetStorage = () => StudioStorage;
type Fields = Record<string, unknown>;

/** What is under `DRAWINGS_KEY`; fields it does not know are kept. */
interface Store extends Fields {
  drawings: unknown[];
  /** ids of old drawings the visitor deleted */
  hidden: string[];
  /** new names of old drawings, by id */
  renamed: Record<string, string>;
}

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

/**
 * The marks in the current shape format, or `null` when one of them cannot be read. A record says which version of the
 * shapes it holds (`STATE_VERSION` of doodl); 1, or none, is of doodl 26.x and is converted.
 */
function readShapes(shapes: unknown[], version: unknown): AnnotationShape[] | null {
  const of = version === undefined ? 1 : version;
  if (of !== 1 && of !== STATE_VERSION) return null; // from a newer doodl
  try {
    const converted = of === 1 ? migrateV1Shapes(shapes) : shapes;
    if (converted.length !== shapes.length) return null; // the converter leaves out what is no shape at all
    const read = validateShapes(converted, SCHEMA);
    return read.dropped.length ? null : [...read.shapes];
  } catch {
    return null;
  }
}

type ReadMarks = (record: Fields) => Pick<Drawing, "document" | "shapes"> | null;

const readOldMarks: ReadMarks = ({ shapes: stored }) => {
  const shapes = Array.isArray(stored) ? readShapes(stored, undefined) : null;
  return shapes && { document: null, shapes: shapes.map((shape) => ({ shape })) };
};

const readMarks: ReadMarks = (record) => {
  if (!Array.isArray(record.shapes)) return null;
  const { document } = record;
  if (record.version !== RECORD_VERSION || !isDocument(document)) return null;
  const placed: unknown[] = record.shapes;
  const paged = document.kind !== "web";
  const pages = placed.map((entry) => (isObject(entry) ? entry.page : null));
  if (!pages.every((page) => (paged ? Number.isInteger(page) && Number(page) >= 1 : page === undefined))) return null;
  const shapes = readShapes(placed.map((entry) => (entry as Fields).shape), record.shapeVersion);
  return shapes && { document, shapes: shapes.map((shape, i) => (paged ? { shape, page: Number(pages[i]) } : { shape })) };
};

const time = (value: unknown) => (typeof value === "number" ? value : 0);
const nameOf = (value: unknown) => (typeof value === "string" ? value : "Untitled drawing");

function readRecord(record: unknown, read: ReadMarks): Drawing | null {
  if (!isObject(record) || typeof record.id !== "string") return null;
  const marks = read(record);
  return {
    id: record.id,
    name: nameOf(record.name),
    document: marks?.document ?? null,
    shapes: marks?.shapes ?? [],
    createdAt: time(record.createdAt),
    updatedAt: time(record.updatedAt),
    unreadable: !marks,
  };
}

const EMPTY: Store = { drawings: [], hidden: [], renamed: {} };

/** The value of a JSON text; `undefined` when it is none. */
function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The store as it is, or `null` when the text is damaged. */
function parseStore(text: string | null): Store | null {
  if (text === null) return EMPTY;
  const value = parse(text);
  if (!isObject(value) || !Array.isArray(value.drawings)) return null;
  const hidden = Array.isArray(value.hidden) ? value.hidden.filter((id) => typeof id === "string") : [];
  const names = isObject(value.renamed) ? Object.entries(value.renamed) : [];
  const renamed = Object.fromEntries(names.filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  return { ...value, drawings: value.drawings, hidden, renamed };
}

const idIs = (id: string) => (record: unknown) => isObject(record) && record.id === id;

/** The old records the visitor has not deleted, under their present names; `null` when the old list is damaged. */
function parseOld(text: string | null, { hidden, renamed }: Store): unknown[] | null {
  const records = text === null ? [] : parse(text);
  if (!Array.isArray(records)) return null;
  return records
    .filter((record) => !(isObject(record) && hidden.includes(String(record.id))))
    .map((record: unknown) => {
      const name = isObject(record) && Object.hasOwn(renamed, String(record.id)) ? renamed[String(record.id)] : undefined;
      return name === undefined ? record : { ...(record as Fields), name };
    });
}

/** Both lists as they are stored; `null` for a damaged one. Throws where the browser gives no storage. */
function readBoth(storage: GetStorage) {
  const from = storage();
  const store = parseStore(from.getItem(DRAWINGS_KEY));
  return { store, old: parseOld(from.getItem(OLD_DRAWINGS_KEY), store ?? EMPTY) };
}

/** The old drawings, then the others, each in the order they were saved. */
export function readDrawings(storage: GetStorage): { drawings: Drawing[]; problem: ReadProblem | null } {
  try {
    const { store, old } = readBoth(storage);
    const drawings = [
      ...(old ?? []).map((record) => readRecord(record, readOldMarks)),
      ...(store?.drawings ?? []).map((record) => readRecord(record, readMarks)),
    ].filter((drawing) => drawing !== null);
    return { drawings, problem: store && old ? null : "damaged" };
  } catch {
    return { drawings: [], problem: "blocked" };
  }
}

/**
 * One drawing as it is stored now, without reading the marks of the others. `null`: there is none; `undefined`: the
 * browser does not let the site look.
 */
export function readDrawing(storage: GetStorage, id: string): Drawing | null | undefined {
  try {
    const { store, old } = readBoth(storage);
    const record = store?.drawings.find(idIs(id));
    return record ? readRecord(record, readMarks) : readRecord(old?.find(idIs(id)), readOldMarks);
  } catch {
    return undefined;
  }
}

// ── writing ──────────────────────────────────────────────────────────────────

const failed = (reason: WriteProblem): Failed => ({ ok: false, reason });

/** Firefox has a name of its own for a full storage. */
function writeProblem(error: unknown): "full" | "blocked" {
  const name = (error as { name?: unknown } | null)?.name;
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" ? "full" : "blocked";
}

/** Copies a damaged text to its backup key, beside what is there already, and returns what takes the copy out again. */
function backUp(to: StudioStorage, damaged: string): () => void {
  const before = to.getItem(DAMAGED_KEY);
  if (before?.includes(damaged)) return () => {};
  to.setItem(DAMAGED_KEY, before === null ? damaged : `${before}\n${damaged}`);
  return () => (before === null ? to.removeItem(DAMAGED_KEY) : to.setItem(DAMAGED_KEY, before));
}

/**
 * Reads the store, lets `edit` change it and writes it back. A damaged store is refused, or, with `replaceDamaged`,
 * backed up and started afresh.
 */
function change(storage: GetStorage, edit: (store: Store, damaged: boolean) => Store | WriteProblem, replaceDamaged = false): Written {
  try {
    const to = storage();
    const text = to.getItem(DRAWINGS_KEY);
    const store = parseStore(text);
    if (!store && !replaceDamaged) return failed("damaged");
    const next = edit(store ?? EMPTY, !store);
    if (typeof next === "string") return failed(next);
    const undoBackUp = store ? null : backUp(to, text!);
    try {
      to.setItem(DRAWINGS_KEY, JSON.stringify(next));
    } catch (error) {
      undoBackUp?.();
      throw error;
    }
    return { ok: true };
  } catch (error) {
    return failed(writeProblem(error));
  }
}

const isOld = (storage: GetStorage, id: string) => !!readBoth(storage).old?.some(idIs(id));

export interface DrawingContent {
  document: DrawingDocument;
  shapes: readonly PlacedShape[];
}

const content = ({ document, shapes }: DrawingContent) => ({ version: RECORD_VERSION, shapeVersion: STATE_VERSION, document, shapes });

/** Adds a drawing. `damagedKept`: the store could not be read, so it was put aside (`DAMAGED_KEY`) and begun again. */
export function createDrawing(
  storage: GetStorage,
  { id, name, document, shapes }: DrawingContent & { id: string; name: string },
  now = Date.now(),
): { ok: true; drawing: Drawing; damagedKept: boolean } | Failed {
  const times = { createdAt: now, updatedAt: now };
  let damagedKept = false;
  const written = change(
    storage,
    (store, damaged) => {
      damagedKept = damaged;
      return { ...store, drawings: [...store.drawings, { id, name, ...content({ document, shapes }), ...times }] };
    },
    true,
  );
  return written.ok ? { ok: true, drawing: { id, name, document, shapes: [...shapes], ...times, unreadable: false }, damagedKept } : written;
}

/**
 * Replaces the marks of a drawing. `seen` is its `updatedAt` as this tab last read or wrote it: when another tab has
 * changed the marks since, nothing is written.
 */
export function updateDrawing(
  storage: GetStorage,
  id: string,
  { document, shapes }: DrawingContent,
  seen: number,
  now = Date.now(),
): { ok: true; drawing: Drawing } | Failed {
  const updatedAt = Math.max(now, seen + 1);
  let record: Fields = {};
  const written = change(storage, (store) => {
    const at = store.drawings.findIndex(idIs(id));
    if (at < 0) return "deleted";
    const before = store.drawings[at] as Fields;
    if (time(before.updatedAt) !== seen) return "changed";
    record = { ...before, ...content({ document, shapes }), updatedAt };
    return { ...store, drawings: store.drawings.map((other, i) => (i === at ? record : other)) };
  });
  if (!written.ok) return written;
  const drawing = { id, name: nameOf(record.name), document, shapes: [...shapes], createdAt: time(record.createdAt), updatedAt, unreadable: false };
  return { ok: true, drawing };
}

/** Renaming is not an edit of the marks: `updatedAt` stays. */
export function renameDrawing(storage: GetStorage, id: string, name: string): Written {
  return change(storage, (store) => {
    if (store.drawings.some(idIs(id))) {
      return { ...store, drawings: store.drawings.map((record) => (idIs(id)(record) ? { ...(record as Fields), name } : record)) };
    }
    return isOld(storage, id) ? { ...store, renamed: { ...store.renamed, [id]: name } } : "deleted";
  });
}

export function deleteDrawing(storage: GetStorage, id: string): { ok: true; deleted: DeletedDrawing } | Failed {
  let deleted: DeletedDrawing = { hidden: id };
  const written = change(storage, (store) => {
    const at = store.drawings.findIndex(idIs(id));
    if (at >= 0) {
      deleted = { record: store.drawings[at], at };
      return { ...store, drawings: store.drawings.filter((_, i) => i !== at) };
    }
    return isOld(storage, id) ? { ...store, hidden: [...store.hidden, id] } : "deleted";
  });
  return written.ok ? { ok: true, deleted } : written;
}

/** Puts a deleted drawing back where it was, exactly as it was. */
export function restoreDrawing(storage: GetStorage, deleted: DeletedDrawing): Written {
  return change(storage, (store) => {
    if ("hidden" in deleted) return { ...store, hidden: store.hidden.filter((id) => id !== deleted.hidden) };
    const { record, at } = deleted;
    if (isObject(record) && store.drawings.some(idIs(String(record.id)))) return store;
    return { ...store, drawings: [...store.drawings.slice(0, at), record, ...store.drawings.slice(at)] };
  });
}

/** Why a drawing was not saved, renamed or deleted, to follow "Not saved: ". */
export function whyNot(reason: WriteProblem, drawing = "the drawing"): string {
  switch (reason) {
    case "full":
      return "no room left in this browser";
    case "blocked":
      return "this browser does not let the site store anything";
    case "damaged":
      return "the saved drawings in this browser can’t be read";
    case "deleted":
      return `${drawing} was deleted`;
    case "changed":
      return `${drawing} was changed in another tab`;
  }
}

// ── the visitor's own files ──────────────────────────────────────────────────

/**
 * Every byte counts, so two versions of one form are two documents. The file is read in pieces: hashing one takes a few
 * milliseconds, and the page goes on between them.
 */
const PIECE = 1 << 20;

/** A 53-bit hash (cyrb53) of the file's bytes, with its size: enough to know a file again, not a proof against forgery. */
export async function fileFingerprint(file: Blob): Promise<string> {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let start = 0; start < file.size; start += PIECE) {
    const bytes = new Uint8Array(await file.slice(start, start + PIECE).arrayBuffer());
    // by index: three times as fast as `for … of`
    for (let i = 0; i < bytes.length; i++) {
      a = Math.imul(a ^ bytes[i]!, 2654435761);
      b = Math.imul(b ^ bytes[i]!, 1597334677);
    }
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${file.size}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}
