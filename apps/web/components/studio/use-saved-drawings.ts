"use client";

/**
 * Saved drawings in the studio: opening one on its document, and writing the visitor's edits into the drawing that is
 * open. The controller (use-studio.ts) tells it what is on the page and how to replace it.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStudio } from "@/components/providers";
import { documentKey, whyNot, type DrawingDocument, type PlacedShape } from "@/lib/drawings";
import { nameFor } from "./documents-rows";
import { createDrawingSession } from "./drawing-session";
import type { OpenOutcome, RemovedDrawing } from "./types";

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
  /** `keep`: the marks on screen are saved nowhere, so the message offers another way to keep them */
  toast: (message: string, keep?: boolean) => void;
  /** Takes back a message that offers to keep the marks on screen: they are saved after all, or no longer on screen. */
  dropOffer: () => void;
}

/** What the studio shows of the session: made of it alone, each time something may have changed. */
interface View {
  openId: string | null;
  openName: string | null;
  /** the marks on screen are in the open drawing, or will be in a moment */
  kept: boolean;
  /** Save has something to do */
  canSave: boolean;
  /** the documents with unsaved marks */
  unsaved: string[];
  /** the drawings that could not take the last edit */
  failing: string[];
}
const NOTHING: View = { openId: null, openName: null, kept: false, canSave: false, unsaved: [], failing: [] };

/** Something to put on a document once it can take marks: a drawing, or (`null`) the document's own marks set aside. */
interface Opening {
  id: string | null;
  key: string;
}

export function useSavedDrawings(page: StudioPage) {
  const store = useStudio();
  const { drawings, readDrawing, createDrawing, updateDrawing, deleteDrawing, restoreDrawing } = store;
  const [session] = useState(createDrawingSession);
  const [view, setView] = useState(NOTHING);
  const [opening, setOpening] = useState<Opening | null>(null);
  /** The same, known before React has drawn it. */
  const queued = useRef<Opening | null>(null);
  const queue = useCallback((next: Opening | null) => {
    queued.current = next;
    setOpening(next);
  }, []);
  /** a drawing whose PDF has to be chosen first */
  const wanted = useRef<string | null>(null);
  /** a message from while the page was hidden, for when the visitor is back */
  const unheard = useRef<{ at: string; message: string; failed: boolean; keep: boolean } | null>(null);
  const key = documentKey(page.document);

  const latest = useRef(page);
  useLayoutEffect(() => {
    latest.current = page;
  });

  // ── edits go into the open drawing ──────────────────────────────────────
  const shownKey = useRef(key);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** What was said of a problem on a document is over. */
  const unsay = useCallback((at: string) => {
    if (unheard.current?.at === at) unheard.current = null;
    if (at === shownKey.current) latest.current.dropOffer();
  }, []);

  /** Shows what the session says now. */
  const show = useCallback(() => {
    const next: View = { ...NOTHING, unsaved: [], failing: [] };
    for (const at of session.keys()) {
      if (session.recovered(at)) unsay(at);
      const { open, problem, unsaved, toSave } = session.state(at);
      if (unsaved) next.unsaved.push(at);
      if (open && problem) next.failing.push(open.id);
      if (at === shownKey.current) Object.assign(next, { openId: open?.id ?? null, openName: open?.name ?? null, kept: !!open && !problem, canSave: toSave !== null });
    }
    setView((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
  }, [session, unsay]);

  /** Writes what is not written yet, on whichever document it is. */
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const say = (at: string, message: string, failed: boolean) => {
      const keep = failed && at === shownKey.current;
      if (document.visibilityState !== "hidden") return latest.current.toast(message, keep);
      const kept = unheard.current;
      // a failure gives way to another one, or when that very document is saved after all
      if (failed || !kept?.failed || kept.at === at) unheard.current = { at, message, failed, keep };
    };
    for (const at of session.keys()) {
      const { document: on, marks, open, edited, problem } = session.state(at);
      if (!open || !edited) continue;
      const written = updateDrawing(open.id, { document: on, shapes: marks }, open.seen);
      if (written.ok) {
        const { name, updatedAt } = written.drawing;
        session.follow(at, { id: open.id, name, seen: updatedAt });
        if (problem) say(at, `Saved “${name}”`, false);
      } else if (session.failed(at, written.reason)) {
        // told once, not again at each stroke
        say(at, `Not saved: ${whyNot(written.reason, `“${open.name}”`)}`, true);
      }
    }
    show();
  }, [session, updateDrawing, show]);

  /** Looks up what is stored now: another tab may have changed it, and this one may not have been told yet. */
  const check = useCallback(() => session.check(readDrawing), [session, readDrawing]);

  // Layout effects: the marks are known before the next event can change them.
  const noteMarks = useCallback(
    (on: DrawingDocument, marks: readonly PlacedShape[]) => {
      session.note(on, marks);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, REST);
      show();
    },
    [session, flush, show],
  );
  const { webMarks, pdf, pdfMarks, openKeys } = page;
  useLayoutEffect(() => noteMarks(WEB, webMarks), [noteMarks, webMarks]);
  useLayoutEffect(() => noteMarks(pdf, pdfMarks), [noteMarks, pdf, pdfMarks]);
  // another document is on screen, or a PDF was closed
  useLayoutEffect(() => {
    if (shownKey.current !== key) latest.current.dropOffer();
    shownKey.current = key;
    flush();
    session.keepOnly(openKeys);
    show();
    if (queued.current && queued.current.key !== key) queue(null);
  }, [session, key, openKeys, flush, show, queue]);
  useLayoutEffect(() => flush, [flush]); // the studio goes: another page of the site
  // A drawing was renamed, changed or deleted, here or in another tab. The list may be a write behind the session, so where
  // they differ the storage is asked.
  useLayoutEffect(() => {
    session.check((id, seen) => drawings.find((d) => d.id === id && d.updatedAt === seen) ?? readDrawing(id));
    show();
  }, [session, drawings, readDrawing, show]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") return flush();
      if (unheard.current) latest.current.toast(unheard.current.message, unheard.current.keep);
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
  /** The key of the document on screen; `null` while another one is on its way there. */
  const onScreen = useCallback(() => {
    const { document: on, chosen } = latest.current;
    return documentKey(on) === documentKey(chosen()) ? documentKey(on) : null;
  }, []);

  /** Puts marks on the document on screen. The session has them before React knows: a flush in between must not find the ones they replace. */
  const put = useCallback((marks: readonly PlacedShape[]) => session.note(latest.current.document, latest.current.put(marks)), [session]);

  /** The document on screen shows its own marks. */
  const uncover = useCallback(
    (at: string) => {
      put(session.takeBack(at));
      unsay(at);
      show();
    },
    [session, put, unsay, show],
  );

  const finish = useCallback(
    (next: Opening) => {
      if (queued.current !== next) return; // something else was asked for since
      const { id, key: at } = next;
      latest.current.settle();
      flush();
      if (onScreen() !== at) return; // another document came first
      const { toast } = latest.current;
      check();
      queue(null);
      if (id === null) return uncover(at);
      const drawing = readDrawing(id); // as it is stored now: another tab may have changed it meanwhile
      if (!drawing || drawing.unreadable) {
        show();
        return toast(drawing === undefined ? BLOCKED : notOpened(drawing ? "unreadable" : "missing"));
      }
      const kept = session.setAside(at, drawing.shapes);
      put(drawing.shapes);
      if (drawing.document) session.follow(at, { id, name: drawing.name, seen: drawing.updatedAt });
      else session.copy(at, id, drawing.updatedAt);
      unsay(at);
      show();
      // the list shows what is open; only what it does not show is said
      if (drawing.document && !kept) return;
      const opened = drawing.document ? `Opened “${drawing.name}”` : "Its document wasn’t recorded, so this is a copy of its marks";
      toast(`${opened}${kept ? ". Choose the document again for your unsaved marks" : ""}`);
    },
    [session, readDrawing, flush, check, queue, onScreen, put, uncover, unsay, show],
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
      const { settle, show: putOnScreen, toast } = latest.current;
      settle();
      flush();
      wanted.current = null;
      const refuse = (outcome: Exclude<OpenOutcome, "opening">, message = notOpened(outcome)): OpenOutcome => {
        toast(message);
        return outcome;
      };
      const drawing = readDrawing(id);
      if (!drawing) return drawing === undefined ? refuse("missing", BLOCKED) : refuse("missing");
      if (drawing.unreadable) return refuse("unreadable");
      const target: DrawingDocument = drawing.document ?? WEB; // an old one is shown there, as a copy
      if (!putOnScreen(target)) {
        if (target.kind !== "file") return refuse("unknown-document");
        wanted.current = id;
        return refuse("needs-file", notOpened("needs-file", target.name));
      }
      const at = documentKey(target);
      const open = session.keys().includes(at) ? session.state(at).open : null;
      // it is open there already, as it is stored
      queue(open?.id === id && open.seen === drawing.updatedAt ? null : { id, key: at });
      return "opening";
    },
    [session, readDrawing, flush, queue],
  );

  /** The visitor chose a document from the list: it shows its own marks, and the drawing that was open on it closes. */
  const documentChosen = useCallback(
    (chosen: DrawingDocument) => {
      const at = documentKey(chosen);
      wanted.current = null;
      queue(session.keys().includes(at) && session.state(at).covered ? { id: null, key: at } : null);
    },
    [session, queue],
  );

  /** The file picker opens for any PDF: no drawing waits for one any more. */
  const anyFile = useCallback(() => void (wanted.current = null), []);
  /** The drawing that waits for its PDF now: asked when a file is chosen, since reading it takes a while. */
  const waitingFor = useCallback(() => wanted.current, []);

  /** The visitor chose a file, for the drawing that waited then. False: it is not that drawing's PDF. */
  const fileChosen = useCallback(
    (chosen: DrawingDocument, waitingId: string | null): boolean => {
      const waiting = waitingId === null ? null : readDrawing(waitingId);
      if (waiting?.document?.kind !== "file") {
        documentChosen(chosen);
        return true;
      }
      if (documentKey(waiting.document) !== documentKey(chosen)) {
        latest.current.toast(`That is not the “${waiting.document.name}” this drawing was made on`);
        return false;
      }
      wanted.current = null;
      queue({ id: waiting.id, key: documentKey(chosen) });
      return true;
    },
    [documentChosen, readDrawing, queue],
  );

  // ── saving ──────────────────────────────────────────────────────────────
  /**
   * Saves the marks on screen as a new drawing, named after them unless a name is given. Returns its id; `null`: not saved.
   * `tell`: the list will not show it, so a message does.
   */
  const saveDrawing = useCallback(
    (given?: string, tell = false): string | null => {
      latest.current.settle();
      flush(); // the last edits of the drawing that was open are its own
      const { document: on, toast } = latest.current;
      const at = documentKey(on);
      const { marks } = session.state(at);
      if (!marks.length) return null;
      const name = given ?? nameFor(marks, drawings.length + 1);
      const made = createDrawing(name, { document: on, shapes: marks });
      if (!made.ok) {
        toast(`Not saved: ${whyNot(made.reason)}`, true);
        return null;
      }
      session.follow(at, { id: made.drawing.id, name, seen: made.drawing.updatedAt });
      if (queued.current?.id === null) queue(null); // the document's own marks were to take the place of these
      unsay(at);
      show();
      const said = [...(tell ? [`Saved “${name}”`] : []), ...(made.damagedKept ? ["Older drawings could not be read and were put aside"] : [])];
      if (said.length) toast(said.join(". "));
      return made.drawing.id;
    },
    [session, drawings.length, createDrawing, flush, queue, unsay, show],
  );

  /**
   * The Save button, which can be pressed while the session has something to save (`canSave`): it writes, or says why it
   * does not. A drawing that is open keeps saving by itself, and one that could not is tried again. Returns the id of a new
   * drawing.
   */
  const save = useCallback(
    (tell = false): string | null => {
      latest.current.settle();
      flush(); // (tries again)
      check();
      const { toSave, problem } = session.state(documentKey(latest.current.document));
      if (toSave === "new") return saveDrawing(undefined, tell);
      if (problem) latest.current.toast(`Not saved: ${whyNot(problem)}`, true);
      show();
      return null;
    },
    [session, flush, check, saveDrawing, show],
  );

  // ── deleting ────────────────────────────────────────────────────────────
  /**
   * Deletes a drawing. One that is open on screen leaves the page at once, with nothing left to do later that could cross
   * an Undo; the document's own marks take its place. On another document its marks stay, unsaved.
   */
  const removeDrawing = useCallback(
    (id: string): RemovedDrawing | null => {
      latest.current.settle();
      flush();
      check(); // marks that another tab took out of it do not go with it
      const gone = deleteDrawing(id);
      if (!gone.ok) {
        if (gone.reason !== "deleted") latest.current.toast(`Not deleted: ${whyNot(gone.reason)}`);
        return null;
      }
      const at = onScreen();
      const closedOn = session.remove(id, at ?? "");
      if (queued.current?.id === id) queue(null);
      if (closedOn.some((one) => one.key === at && one.open)) {
        uncover(at!);
        if (queued.current?.id === null) queue(null); // the document was chosen, and shows its own marks now
      }
      show();
      return { id, deleted: gone.deleted, closedOn };
    },
    [session, deleteDrawing, flush, check, queue, onScreen, uncover, show],
  );

  /** Brings a deleted drawing back, onto the page too if it was there and nothing else has been opened since. */
  const bringBack = useCallback(
    ({ id, deleted: gone, closedOn }: RemovedDrawing): boolean => {
      const back = restoreDrawing(gone);
      if (!back.ok) {
        latest.current.toast(`Not brought back: ${whyNot(back.reason)}`);
        return false;
      }
      const drawing = readDrawing(id);
      if (drawing) session.bringBack(id, drawing.updatedAt, closedOn);
      const at = onScreen();
      const wasHere = closedOn.some((one) => one.key === at && one.open);
      if (wasHere && !queued.current && !session.state(at!).open) openDrawing(id);
      show();
      return true;
    },
    [session, readDrawing, restoreDrawing, onScreen, openDrawing, show],
  );

  const unsavedKeys = useMemo(() => new Set(view.unsaved), [view]);
  const failingIds = useMemo(() => new Set(view.failing), [view]);
  return {
    save,
    saveDrawing,
    openDrawing,
    removeDrawing,
    bringBack,
    documentChosen,
    anyFile,
    waitingFor,
    fileChosen,
    openDrawingId: view.openId,
    openDrawingName: view.openName,
    kept: view.kept,
    canSave: view.canSave,
    /** what the name on screen stands for, the drawing or the document, has marks that are not saved */
    unsavedHere: view.openId ? failingIds.has(view.openId) : unsavedKeys.has(key),
    unsavedKeys,
    failingIds,
  };
}

const BLOCKED = `Not opened: ${whyNot("blocked")}`;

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
