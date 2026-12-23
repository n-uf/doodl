"use client";

/**
 * Saved drawings in the studio: opening one on its document, and writing the visitor's edits into the drawing that is
 * open. The controller (use-studio.ts) tells it what is on the page and how to replace it.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStudio } from "@/components/providers";
import { documentKey, isOnWebDocument, type Drawing, type DrawingDocument, type PlacedShape, type WriteProblem } from "@/lib/drawings";
import { createDrawingSession } from "./drawing-session";
import type { OpenOutcome } from "./types";

/** What the controller gives. */
export interface StudioPage {
  /** the document on screen, and its marks */
  document: DrawingDocument;
  marks: readonly PlacedShape[];
  /** its surface can take marks (a PDF has loaded) */
  ready: boolean;
  /** Puts a document on screen. False: a PDF of the visitor's that is not open now. */
  show: (document: DrawingDocument) => boolean;
  /** Replaces the marks on the document on screen, with a fresh undo history, and returns them as the page has them. */
  put: (marks: readonly PlacedShape[]) => PlacedShape[];
  /** The present text of the web document (an old drawing is recognised by it). */
  webText: () => string;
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

  /** The document of a drawing; for an old one that did not record it, the web document when its marks say so. */
  const documentOf = useCallback((drawing: Drawing): DrawingDocument | null => {
    if (drawing.document || drawing.unreadable) return drawing.document;
    return isOnWebDocument(drawing.shapes, latest.current.webText()) ? { kind: "web" } : null;
  }, []);

  // ── edits go into the open drawing ──────────────────────────────────────
  // Leaving its document closes a drawing: its marks stay there, and edits made after coming back are not saved into it.
  useLayoutEffect(() => {
    if (session.open() && session.open()!.key !== key) {
      session.leave();
      setOpenId(null);
    }
    setOpening((o) => (o && o.key !== key ? null : o));
  }, [session, key]);

  // A layout effect, so an edit is written before the next event can change the document.
  const { marks, document } = page;
  useLayoutEffect(() => {
    const open = session.toWrite(key, marks);
    if (!open) return;
    const written = updateDrawing(open.id, { document, shapes: marks }, open.seen);
    if (written.ok) {
      session.follow({ ...open, seen: written.updatedAt }, marks);
      if (told.current) latest.current.toast(`Saved “${open.name}”`);
      told.current = null;
      return;
    }
    if (told.current !== written.reason) latest.current.toast(notSaved(written.reason, open.name));
    told.current = written.reason;
    if (written.reason === "full" || written.reason === "blocked") return; // the next edit tries again
    told.current = null;
    session.drop();
    setOpenId(null);
  }, [session, key, marks, document, updateDrawing]);

  // ── opening ─────────────────────────────────────────────────────────────
  const finish = useCallback(
    ({ id, key: at }: Opening) => {
      const now = latest.current;
      setOpening(null);
      if (id === null) {
        session.leave();
        setOpenId(null);
        now.put(session.takeBack(at, now.marks, isSaved));
        return;
      }
      const drawing = readDrawing(id); // as it is stored now: another tab may have changed it meanwhile
      if (!drawing || drawing.unreadable) return now.toast(notOpened(drawing ? "unreadable" : "missing", ""));
      session.leave(); // before the marks change: they are not an edit of the drawing that was open
      const kept = session.setAside(at, now.marks, drawing.shapes, isSaved);
      const put = now.put(drawing.shapes);
      session.follow({ id, name: drawing.name, key: at, seen: drawing.updatedAt }, put);
      told.current = null;
      setOpenId(id);
      now.toast(`Opened “${drawing.name}”${kept ? ". Your unsaved marks are kept: choose the document again to see them" : ""}`);
    },
    [session, readDrawing, isSaved],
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
      const { show, toast } = latest.current;
      wanted.current = null;
      if (session.open()?.id === id) return "opening";
      const refuse = (outcome: Exclude<OpenOutcome, "opening">, name = ""): OpenOutcome => {
        toast(notOpened(outcome, name));
        return outcome;
      };
      const drawing = readDrawing(id);
      if (!drawing) return refuse("missing");
      if (drawing.unreadable) return refuse("unreadable");
      const target = documentOf(drawing);
      if (!target) return refuse("unknown-document");
      if (!show(target)) {
        if (target.kind !== "file") return refuse("unknown-document");
        wanted.current = id;
        return refuse("needs-file", target.name);
      }
      setOpening({ id, key: documentKey(target) });
      return "opening";
    },
    [session, readDrawing, documentOf],
  );

  // asked for on another page (the gallery)
  useEffect(() => {
    if (!openRequest) return;
    openRequestTaken();
    openDrawing(openRequest);
  }, [openRequest, openRequestTaken, openDrawing]);

  /** The visitor chose a document. One whose own marks were set aside gets them back; a drawing may be waiting for its PDF. */
  const documentChosen = useCallback(
    (chosen: DrawingDocument) => {
      const at = documentKey(chosen);
      const waiting = wanted.current === null ? null : readDrawing(wanted.current);
      wanted.current = null;
      if (waiting?.document && documentKey(waiting.document) === at) setOpening({ id: waiting.id, key: at });
      else setOpening(session.hasAside(at) ? { id: null, key: at } : null);
    },
    [session, readDrawing],
  );

  // ── saving ──────────────────────────────────────────────────────────────
  const saveDrawing = useCallback(
    (name: string) => {
      const now = latest.current;
      const made = createDrawing(name, { document: now.document, shapes: now.marks });
      if (!made.ok) return now.toast(notSaved(made.reason, name));
      session.follow({ id: made.id, name, key: documentKey(now.document), seen: made.updatedAt }, now.marks);
      told.current = null;
      setOpenId(made.id);
      now.toast(`Saved “${name}”${made.damagedKept ? ". Older drawings could not be read and were put aside" : ""}`);
    },
    [session, createDrawing],
  );

  return useMemo(
    () => ({
      saveDrawing,
      openDrawing,
      documentOf,
      documentChosen,
      openDrawingId: openId !== null && drawings.some((d) => d.id === openId) ? openId : null,
    }),
    [saveDrawing, openDrawing, documentOf, documentChosen, openId, drawings],
  );
}

function notSaved(reason: WriteProblem, name: string): string {
  switch (reason) {
    case "full":
      return "Not saved: no room left in this browser";
    case "blocked":
      return "Not saved: this browser does not let the site store anything";
    case "damaged":
      return "Not saved: the saved drawings in this browser can’t be read";
    case "deleted":
      return `Not saved: “${name}” was deleted`;
    case "changed":
      return `Not saved: “${name}” was changed in another tab`;
  }
}

function notOpened(outcome: Exclude<OpenOutcome, "opening">, name: string): string {
  switch (outcome) {
    case "missing":
      return "That drawing is no longer saved in this browser";
    case "unreadable":
      return "This drawing can’t be read. It is kept as it is";
    case "unknown-document":
      return "The document of this drawing is not known. The drawing is kept as it is";
    case "needs-file":
      return `Open “${name}” to see this drawing`;
  }
}
