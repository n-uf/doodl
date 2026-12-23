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

/** Marks are written this long (ms) after the last change. */
export const REST = 300;

const WEB: DrawingDocument = { kind: "web" };

/** What the controller gives. */
export interface StudioPage {
  /** the document on screen */
  document: DrawingDocument;
  /** the document last chosen, which may not be on screen yet */
  chosen: () => DrawingDocument;
  /** The web page and the last PDF shown keep their surfaces while the other is on screen, so both can still change. */
  webMarks: readonly PlacedShape[];
  pdf: DrawingDocument;
  pdfMarks: readonly PlacedShape[];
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
  /** per document: the problem already told, so a full storage is not told again at each stroke */
  const told = useRef(new Map<string, WriteProblem>());
  /** a message from while the page was hidden, for when the visitor is back */
  const unheard = useRef<{ at: string; message: string; failed: boolean } | null>(null);
  const key = documentKey(page.document);

  const latest = useRef(page);
  useLayoutEffect(() => {
    latest.current = page;
  });
  const isSaved = useCallback((id: string) => readDrawing(id) !== null, [readDrawing]);

  // ── edits go into the open drawing ──────────────────────────────────────
  /** Every document's marks as they are now, by key. A PDF that gave its surface to another keeps what it was left with. */
  const surfaces = useRef(new Map<string, { document: DrawingDocument; marks: readonly PlacedShape[] }>());
  const shownKey = useRef(key);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showOpen = useCallback(() => setOpenId(session.open(shownKey.current)?.id ?? null), [session]);

  /** Writes what is not written yet, on whichever document it is. */
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const say = (at: string, message: string, failed: boolean) => {
      if (document.visibilityState !== "hidden") return latest.current.toast(message);
      const kept = unheard.current;
      // a failure gives way to another one, or when that very document is saved after all
      if (failed || !kept?.failed || kept.at === at) unheard.current = { at, message, failed };
    };
    for (const [at, now] of surfaces.current) {
      const open = session.toWrite(at, now.marks);
      if (!open) continue;
      const written = updateDrawing(open.id, { document: now.document, shapes: now.marks }, open.seen);
      if (written.ok) {
        const { name, updatedAt } = written.drawing;
        session.follow(at, { id: open.id, name, seen: updatedAt }, now.marks);
        if (told.current.delete(at)) say(at, `Saved “${name}”`, false);
        continue;
      }
      const { reason } = written;
      if (told.current.get(at) !== reason) say(at, `Not saved: ${whyNot(reason, `“${open.name}”`)}`, true);
      told.current.set(at, reason);
      if (reason === "full" || reason === "blocked") continue; // the next edit tries again
      told.current.delete(at);
      session.end(at);
      showOpen();
    }
  }, [session, updateDrawing, showOpen]);

  /** What was wrong on a document is over: its marks were saved under a name, or others took their place. */
  const forgetProblem = useCallback((at: string) => {
    told.current.delete(at);
    if (unheard.current?.at === at) unheard.current = null;
  }, []);

  // Layout effects: the marks are known before the next event can change them.
  const noteMarks = useCallback(
    (on: DrawingDocument, marks: readonly PlacedShape[]) => {
      surfaces.current.set(documentKey(on), { document: on, marks });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, REST);
    },
    [flush],
  );
  const { webMarks, pdf, pdfMarks, openKeys } = page;
  useLayoutEffect(() => noteMarks(WEB, webMarks), [noteMarks, webMarks]);
  useLayoutEffect(() => noteMarks(pdf, pdfMarks), [noteMarks, pdf, pdfMarks]);
  // another document is on screen, or a PDF was closed
  useLayoutEffect(() => {
    flush();
    shownKey.current = key;
    session.keepOnly(openKeys);
    for (const at of surfaces.current.keys()) if (!openKeys.includes(at)) surfaces.current.delete(at);
    showOpen();
    setOpening((o) => (o && o.key !== key ? null : o));
  }, [session, key, openKeys, flush, showOpen]);
  useLayoutEffect(() => flush, [flush]); // the studio goes: another page of the site
  useLayoutEffect(() => session.rename(drawings), [session, drawings]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") return flush();
      if (unheard.current) latest.current.toast(unheard.current.message);
      unheard.current = null;
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [flush]);

  // ── opening ─────────────────────────────────────────────────────────────
  const finish = useCallback(
    ({ id, key: at }: Opening) => {
      latest.current.settle();
      flush();
      const { document: on, chosen, toast } = latest.current;
      if (documentKey(on) !== at || documentKey(chosen()) !== at) return; // another document came first
      const { marks } = surfaces.current.get(at)!;
      /** The surface has the new marks before React knows: a flush in between must find them, not the ones they replace. */
      const put = (next: readonly PlacedShape[]) => {
        const placed = latest.current.put(next);
        surfaces.current.set(at, { document: on, marks: placed });
        return placed;
      };
      setOpening(null);
      if (id === null) {
        forgetProblem(at);
        put(session.takeBack(at, marks, isSaved));
        showOpen();
        return;
      }
      const drawing = readDrawing(id); // as it is stored now: another tab may have changed it meanwhile
      if (!drawing || drawing.unreadable) return toast(notOpened(drawing ? "unreadable" : "missing"));
      forgetProblem(at);
      const kept = session.setAside(at, marks, drawing.shapes, isSaved);
      session.end(at); // before the marks change: they are not an edit of the drawing that was open
      const placed = put(drawing.shapes);
      if (drawing.document) session.follow(at, { id, name: drawing.name, seen: drawing.updatedAt }, placed);
      else session.copy(at, id, placed);
      showOpen();
      const opened = drawing.document ? `Opened “${drawing.name}”` : "Its document wasn’t recorded, so this is a copy of its marks";
      toast(`${opened}${kept ? ". Choose the document again for your unsaved marks" : ""}`);
    },
    [session, readDrawing, isSaved, flush, forgetProblem, showOpen],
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
      const target: DrawingDocument = drawing.document ?? WEB; // an old one is shown there, as a copy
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
      const { document: on, toast } = latest.current;
      const at = documentKey(on);
      const { marks } = surfaces.current.get(at)!;
      const made = createDrawing(name, { document: on, shapes: marks });
      if (!made.ok) return toast(`Not saved: ${whyNot(made.reason)}`);
      session.follow(at, { id: made.drawing.id, name, seen: made.drawing.updatedAt }, marks);
      forgetProblem(at);
      showOpen();
      toast(`Saved “${name}”${made.damagedKept ? ". Older drawings could not be read and were put aside" : ""}`);
    },
    [session, createDrawing, flush, forgetProblem, showOpen],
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
