"use client";

/**
 * Saved drawings in the studio: opening one on its document, and writing the visitor's edits into the drawing that is
 * open. The controller (use-studio.ts) tells it what is on the page and how to replace it.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStudio } from "@/components/providers";
import { documentKey, whyNot, type DrawingDocument, type PlacedShape, type WriteProblem } from "@/lib/drawings";
import { createDrawingSession } from "./drawing-session";
import type { OpenOutcome } from "./types";

/** Marks are written this long (ms) after the last change, and never while a pointer is down. */
export const REST = 300;

/** What the controller gives. */
export interface StudioPage {
  /** the document on screen, and its marks */
  document: DrawingDocument;
  marks: readonly PlacedShape[];
  /** `documentKey` of every document in the list */
  openKeys: readonly string[];
  /** its surface can take marks (a PDF has loaded) */
  ready: boolean;
  /** Puts a document on screen. False: a PDF of the visitor's that is not open now. */
  show: (document: DrawingDocument) => boolean;
  /** Replaces the marks on the document on screen, with a fresh undo history, and returns them as the page has them. */
  put: (marks: readonly PlacedShape[]) => PlacedShape[];
  /** Commits a text still being typed, so it is among the marks when this returns. */
  settle: () => void;
  toast: (message: string) => void;
}

/** Something to put on a document once it can take marks: a drawing, or (`null`) the document's own marks set aside. */
interface Opening {
  id: string | null;
  key: string;
}

export function useSavedDrawings(page: StudioPage) {
  const store = useStudio();
  const { drawings, readDrawing, createDrawing, updateDrawing, openRequest, openRequestTaken } = store;
  const [session] = useState(createDrawingSession);
  const [openId, setOpenId] = useState<string | null>(null);
  const [opening, setOpening] = useState<Opening | null>(null);
  /** a drawing whose PDF has to be chosen first */
  const wanted = useRef<string | null>(null);
  /** the problem already told, so a full storage is not told again at each stroke */
  const told = useRef<WriteProblem | null>(null);
  const key = documentKey(page.document);

  const latest = useRef(page);
  useLayoutEffect(() => {
    latest.current = page;
  });
  const isSaved = useCallback((id: string) => readDrawing(id) !== null, [readDrawing]);

  // ── edits go into the open drawing ──────────────────────────────────────
  const { marks, document: shownDocument, openKeys } = page;
  /** what is on screen */
  const shown = useRef({ key, document: shownDocument, marks });
  /** the same without what a pointer still down is doing: a drag shows each step, and Escape takes them all back */
  const rested = useRef<typeof shown.current | null>(null);
  const pointers = useRef(new Set<number>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showOpen = useCallback(() => setOpenId(session.open(shown.current.key)?.id ?? null), [session]);

  /** Writes what is not written yet. */
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!pointers.current.size || !rested.current) rested.current = shown.current;
    const now = rested.current;
    const open = session.toWrite(now.key, now.marks);
    if (!open) return;
    const written = updateDrawing(open.id, { document: now.document, shapes: now.marks }, open.seen);
    if (written.ok) {
      const { name, updatedAt } = written.drawing;
      session.follow(now.key, { id: open.id, name, seen: updatedAt }, now.marks);
      if (told.current) latest.current.toast(`Saved “${name}”`);
      told.current = null;
      return;
    }
    const { reason } = written;
    if (told.current !== reason) latest.current.toast(`Not saved: ${whyNot(reason, `“${open.name}”`)}`);
    told.current = reason;
    if (reason === "full" || reason === "blocked") return; // the next edit tries again
    told.current = null;
    session.end(now.key);
    showOpen();
  }, [session, updateDrawing, showOpen]);
  const writeSoon = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, REST);
  }, [flush]);

  // Layout effects: what is shown is known before the next event can change it.
  useLayoutEffect(() => {
    const before = shown.current;
    const left = before.key !== key;
    if (left) flush();
    shown.current = { key, document: shownDocument, marks };
    session.keepOnly(openKeys);
    if (left) {
      showOpen();
      setOpening((o) => (o && o.key !== key ? null : o));
    }
    if (before.marks !== marks && !pointers.current.size) writeSoon();
  }, [session, key, marks, shownDocument, openKeys, flush, showOpen, writeSoon]);
  useLayoutEffect(() => flush, [flush]); // the studio goes: another page of the site
  useLayoutEffect(() => session.rename(drawings), [session, drawings]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!pointers.current.size) rested.current = shown.current;
      pointers.current.add(e.pointerId);
    };
    const up = (e: PointerEvent) => {
      if (pointers.current.delete(e.pointerId) && !pointers.current.size) writeSoon();
    };
    // a release the page was not told of (a context menu took it)
    const move = (e: PointerEvent) => {
      if (e.buttons === 0) up(e);
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, { capture: true, passive: true });
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [flush, writeSoon]);

  // ── opening ─────────────────────────────────────────────────────────────
  const finish = useCallback(
    ({ id, key: at }: Opening) => {
      latest.current.settle();
      flush();
      const now = latest.current;
      rested.current = null; // of the marks that go now
      setOpening(null);
      if (id === null) {
        now.put(session.takeBack(at, now.marks, isSaved));
        showOpen();
        return;
      }
      const drawing = readDrawing(id); // as it is stored now: another tab may have changed it meanwhile
      if (!drawing || drawing.unreadable) return now.toast(notOpened(drawing ? "unreadable" : "missing"));
      const kept = session.setAside(at, now.marks, drawing.shapes, isSaved);
      session.end(at); // before the marks change: they are not an edit of the drawing that was open
      const put = now.put(drawing.shapes);
      if (drawing.document) session.follow(at, { id, name: drawing.name, seen: drawing.updatedAt }, put);
      else session.copy(at, id, put);
      told.current = null;
      showOpen();
      const opened = drawing.document
        ? `Opened “${drawing.name}”`
        : "Its document wasn’t recorded, so its marks are shown here. The saved drawing stays as it is";
      now.toast(`${opened}${kept ? ". Your unsaved marks are kept: choose the document again to see them" : ""}`);
    },
    [session, readDrawing, isSaved, flush, showOpen],
  );
  const { ready } = page;
  useEffect(() => {
    if (!opening || opening.key !== key || !ready) return;
    // not inside the effect: the canvas draws synchronously when its marks change
    const timer = setTimeout(() => finish(opening), 0);
    return () => clearTimeout(timer);
  }, [opening, key, ready, finish]);

  const openDrawing = useCallback(
    (id: string): OpenOutcome => {
      const { settle, show, toast } = latest.current;
      settle();
      flush();
      wanted.current = null;
      const refuse = (outcome: Exclude<OpenOutcome, "opening">, name?: string): OpenOutcome => {
        toast(notOpened(outcome, name));
        return outcome;
      };
      const drawing = readDrawing(id);
      if (!drawing) return refuse("missing");
      if (drawing.unreadable) return refuse("unreadable");
      const target: DrawingDocument = drawing.document ?? { kind: "web" }; // an old one is shown there, as a copy
      if (!show(target)) {
        if (target.kind !== "file") return refuse("unknown-document");
        wanted.current = id;
        return refuse("needs-file", target.name);
      }
      const at = documentKey(target);
      const open = session.open(at);
      // it is open there already, as it is stored
      setOpening(open?.id === id && open.seen === drawing.updatedAt ? null : { id, key: at });
      return "opening";
    },
    [session, readDrawing, flush],
  );

  // asked for on another page (the gallery)
  useEffect(() => {
    if (!openRequest) return;
    openRequestTaken();
    openDrawing(openRequest);
  }, [openRequest, openRequestTaken, openDrawing]);

  /** The visitor chose a document from the list. One whose own marks were set aside gets them back. */
  const documentChosen = useCallback(
    (chosen: DrawingDocument) => {
      const at = documentKey(chosen);
      wanted.current = null;
      setOpening(session.hasAside(at) ? { id: null, key: at } : null);
    },
    [session],
  );

  /** The visitor chose a file. A drawing may be waiting for it; with another one it goes on waiting. */
  const fileChosen = useCallback(
    (chosen: DrawingDocument) => {
      const id = wanted.current;
      const waiting = id === null ? null : readDrawing(id);
      documentChosen(chosen);
      if (waiting?.document?.kind !== "file") return;
      if (documentKey(waiting.document) === documentKey(chosen)) return setOpening({ id: waiting.id, key: documentKey(chosen) });
      wanted.current = id;
      latest.current.toast(`That is not the “${waiting.document.name}” this drawing was made on`);
    },
    [documentChosen, readDrawing],
  );

  // ── saving ──────────────────────────────────────────────────────────────
  const saveDrawing = useCallback(
    (name: string) => {
      latest.current.settle();
      flush(); // the last edits of the drawing that was open are its own
      const now = latest.current;
      const made = createDrawing(name, { document: now.document, shapes: now.marks });
      if (!made.ok) return now.toast(`Not saved: ${whyNot(made.reason)}`);
      rested.current = null;
      session.follow(documentKey(now.document), { id: made.drawing.id, name, seen: made.drawing.updatedAt }, now.marks);
      told.current = null;
      showOpen();
      now.toast(`Saved “${name}”${made.damagedKept ? ". Older drawings could not be read and were put aside" : ""}`);
    },
    [session, createDrawing, flush, showOpen],
  );

  return useMemo(
    () => ({
      saveDrawing,
      openDrawing,
      documentChosen,
      fileChosen,
      openDrawingId: openId !== null && drawings.some((d) => d.id === openId) ? openId : null,
    }),
    [saveDrawing, openDrawing, documentChosen, fileChosen, openId, drawings],
  );
}

function notOpened(outcome: Exclude<OpenOutcome, "opening">, name = "the PDF"): string {
  switch (outcome) {
    case "missing":
      return "That drawing is no longer saved in this browser";
    case "unreadable":
      return "This drawing can’t be read. It is kept as it is";
    case "unknown-document":
      return "The document of this drawing is no longer on this site. The drawing is kept as it is";
    case "needs-file":
      return `Open “${name}” to see this drawing`;
  }
}
