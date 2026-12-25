/**
 * Undo of what changes several pages at once, over a document with an undo for each page.
 *
 * Such a change (an import, "clear the document") is no step of the document's own undo. It is kept here, with the number
 * of its transaction, and goes back as a whole: but only while nothing newer stands on one of its pages, so that a later
 * edit is never overwritten. Everything else stays with the document. The two are put in one order by the numbers of the
 * transactions, which only go up.
 */
import { resolveBehavior, type DocumentSnapshot, type DocumentTransaction, type DoodlDocument, type PageId, type ShapeId } from "@n-uf/doodl";
import type { AnnotationShape } from "@n-uf/doodl-react";
import type { SerializedDocument } from "@n-uf/doodl/state";

type Doc = DoodlDocument<AnnotationShape>;
type History = DocumentSnapshot["history"];
type Change = Parameters<Doc["transact"]>[1];

interface Step {
  readonly id: number;
  readonly pageIds: readonly PageId[];
  /** Not set: it is a step of the document's own undo. */
  readonly macro?: Pick<DocumentTransaction<AnnotationShape>, "label" | "patches" | "selectionBefore" | "selectionAfter">;
  /** What was before it cannot be undone, nor it: another drawing was loaded. */
  readonly isBarrier?: boolean;
  /** Of a macro. */
  isUndone?: boolean;
  /** A step of the document's undo that was undone when a macro was made on its page: redo leaves it out. */
  isDead?: boolean;
}

export interface MacroOptions {
  /** Default `"user"`. */
  readonly origin?: string;
  /** `false`: undo ends at this change on its pages. Nothing is wiped: other pages keep their undo. Default `true`. */
  readonly recordHistory?: boolean;
}

export interface MacroUndo {
  /** Makes a change of several pages as one step. `null`: nothing changed. A document without undo makes a plain transaction. */
  recordMacro(label: string, change: Change, options?: MacroOptions): DocumentTransaction<AnnotationShape> | null;
  /** The newest change: a macro, else the page's own step (default: the active page). `false`: there is none, or it has to wait for another page's. */
  undo(pageId?: PageId): boolean;
  redo(pageId?: PageId): boolean;
  /** These four are of the active page. */
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
  /** Forgets the macros that were undone. */
  clearRedo(): void;
  /** The same object until something in it changes. */
  getState(): History;
  subscribe(listener: () => void): () => void;
}

/** The document's own next step. */
const OWN = "own";

const noChange = (): void => {};

function createMacroUndo(doc: Doc): MacroUndo {
  /** Every step that can be undone or redone, oldest first. */
  let steps: Step[] = [];
  let lastKey: string | undefined;
  let state: History | null = null;
  let stateKey = "";
  const listeners = new Set<() => void>();
  const notify = (): void => listeners.forEach((listener) => listener());

  // (an amendment of nothing changes nothing and tells nobody, and its result says whether undo still holds the step;
  // so this is right also after an undo by the document itself, for joined steps, and for those that were dropped)
  const isDone = (step: Step): boolean => (step.macro ? !step.isUndone : doc.amendTransaction(step.id, noChange));
  // (a listener that makes a change of its own is told of the first one after that)
  const add = (step: Step): void => void (steps = [...steps, step].sort((a, b) => a.id - b.id));
  const activePage = (): PageId => doc.getSnapshot().activePageId;

  doc.on("change", ({ id, recordHistory, patches, pageIds, coalesceKey }) => {
    if (!doc.hasHistory || !recordHistory || !patches.length) {
      // (undo and redo end the joining)
      lastKey = undefined;
      return;
    }
    // (one that joins the step before it finds nothing left to forget)
    if (coalesceKey === undefined || coalesceKey !== lastKey) {
      // A new step ends the redo of its pages, and of every page a dropped step is on too, as in the document's undo.
      const pages = new Set(pageIds);
      steps = steps.filter((step) => {
        if (step.id === id || isDone(step)) return true;
        if (step.macro) return false;
        if (!step.pageIds.some((pageId) => pages.has(pageId))) return true;
        step.pageIds.forEach((pageId) => pages.add(pageId));
        return false;
      });
    }
    lastKey = coalesceKey;
    add({ id, pageIds });
    notify();
  });

  /**
   * The next step for a page, or `null`. A step waits for those that were made after it on one of its pages (for redo:
   * before it). The document's steps count for their own pages; a macro for every page, as it is of the whole document.
   */
  const find = (direction: "undo" | "redo", pageId: PageId): Step | typeof OWN | null => {
    // (as it is for most documents, always)
    if (!steps.some((step) => step.macro || step.isDead)) return OWN;
    const isUndo = direction === "undo";
    const there = new Set(doc.pageIds);
    const blocked = new Set<PageId>();
    let isDead = false;
    for (const step of isUndo ? [...steps].reverse() : steps) {
      const pageIds = step.pageIds.filter((id) => there.has(id));
      if (!pageIds.length || isDone(step) !== isUndo) continue;
      const isOn = pageIds.includes(pageId);
      const isBlocked = pageIds.some((id) => blocked.has(id));
      if (!isUndo && step.isDead) {
        isDead ||= isOn;
        continue;
      }
      if (step.macro) {
        if (!isBlocked && !step.isBarrier) return step;
        if (isOn) return null;
      } else {
        // (gone from the document's undo without a word: `clearHistory`, or too old)
        if (!isUndo && !pageIds.some((id) => doc.historyState(id).canRedo)) continue;
        if (isOn) return isBlocked ? null : OWN;
      }
      pageIds.forEach((id) => blocked.add(id));
    }
    // What the document did before it came here is older than all of these.
    const { undoPageIds, redoPageIds } = doc.historyState(pageId);
    return isDead || (isUndo ? undoPageIds : redoPageIds).some((id) => blocked.has(id)) ? null : OWN;
  };

  const travel = (direction: "undo" | "redo", pageId = activePage()): boolean => {
    // (an open gesture takes back its last point)
    if (doc.hasGesture) return doc[direction](pageId);
    if (doc.getSnapshot().readOnly) return false;
    const step = find(direction, pageId);
    if (!step) return false;
    if (step === OWN) {
      const isDone = doc[direction](pageId);
      notify();
      return isDone;
    }
    const { patches, selectionBefore, selectionAfter } = step.macro!;
    step.isUndone = direction === "undo";
    lastKey = undefined;
    doc.applyPatches(patches, direction, { origin: "host-undo", selection: step.isUndone ? selectionBefore : selectionAfter });
    notify();
    return true;
  };

  const getState = (): History => {
    const pageId = activePage();
    const own = doc.historyState(pageId);
    const { readOnly } = doc.getSnapshot();
    const [undo, redo] = [find("undo", pageId), find("redo", pageId)];
    const next: History = {
      canUndo: undo === OWN ? doc.canUndo(pageId) : !!undo && !readOnly,
      canRedo: redo === OWN ? doc.canRedo(pageId) : !!redo && !readOnly && !doc.hasGesture,
      undoLabel: undo === OWN ? own.undoLabel : (undo?.macro!.label ?? null),
      redoLabel: redo === OWN ? own.redoLabel : (redo?.macro!.label ?? null),
      undoPageIds: undo === OWN ? own.undoPageIds : (undo?.pageIds ?? []),
      redoPageIds: redo === OWN ? own.redoPageIds : (redo?.pageIds ?? []),
    };
    const key = JSON.stringify(next);
    if (!state || key !== stateKey) [state, stateKey] = [next, key];
    return state;
  };

  return {
    recordMacro(label, change, { origin = "user", recordHistory = true } = {}) {
      if (!doc.hasHistory) return doc.transact(label, change, { origin, recordHistory });
      const transaction = doc.transact(label, change, { origin, recordHistory: false });
      if (!transaction?.patches.length) return transaction;
      const { id, pageIds, patches, selectionBefore, selectionAfter } = transaction;
      steps = steps.filter((step) => {
        if (step.macro) return !step.isUndone;
        if (!isDone(step) && step.pageIds.some((pageId) => pageIds.includes(pageId))) step.isDead = true;
        return true;
      });
      add({ id, pageIds, isBarrier: !recordHistory, macro: { label, patches: recordHistory ? patches : [], selectionBefore, selectionAfter } });
      lastKey = undefined;
      notify();
      return transaction;
    },
    undo: (pageId) => travel("undo", pageId),
    redo: (pageId) => travel("redo", pageId),
    get canUndo() {
      return getState().canUndo;
    },
    get canRedo() {
      return getState().canRedo;
    },
    get undoLabel() {
      return getState().undoLabel;
    },
    get redoLabel() {
      return getState().redoLabel;
    },
    clearRedo() {
      steps = steps.filter((step) => !step.isUndone);
      notify();
    },
    getState,
    subscribe(listener) {
      const off = doc.subscribe(listener);
      listeners.add(listener);
      return () => {
        off();
        listeners.delete(listener);
      };
    },
  };
}

const macros = new WeakMap<Doc, MacroUndo>();

/** The one macro undo of a document. It lives as long as the document, and holds it by nothing but its own events. */
export function getMacroUndo(doc: Doc): MacroUndo {
  let macro = macros.get(doc);
  if (!macro) macros.set(doc, (macro = createMacroUndo(doc)));
  return macro;
}

/** A change of the active page alone is its own step of undo; one that reaches another page is a macro. */
function changePages(doc: Doc, label: string, pageIds: readonly PageId[], change: Change, recordHistory = true): boolean {
  const { activePageId } = doc.getSnapshot();
  const transaction =
    recordHistory && pageIds.every((pageId) => pageId === activePageId)
      ? doc.transact(label, change, { origin: "user" })
      : getMacroUndo(doc).recordMacro(label, change, recordHistory ? {} : { origin: "host", recordHistory });
  return transaction !== null;
}

/**
 * Makes the document hold the pages of a saved one: also those it has and the saved one does not are emptied. Shapes that
 * are never saved (search hits, a suggestion) stay. `false`: that is what it held.
 */
export function replacePages(doc: Doc, { pages }: Pick<SerializedDocument<AnnotationShape>, "pages">, recordHistory: boolean): boolean {
  for (const { id, size } of pages) if (!doc.pageIds.includes(id)) doc.setPage(id, size);
  const target = new Map<ShapeId, PageId>(pages.flatMap(({ id: pageId, shapes }) => shapes.map(({ id }) => [id, pageId] as const)));
  const shapesOn = (pageId: PageId): readonly AnnotationShape[] => doc.getPageSnapshot(pageId).filter((shape) => target.has(shape.id) || resolveBehavior(shape.behavior).persisted);
  const touched = doc.pageIds.filter((pageId) => shapesOn(pageId).length || pages.some(({ id, shapes }) => id === pageId && shapes.length));
  return changePages(
    doc,
    "Import",
    touched,
    (tx) => {
      // (first all that goes: a shape may come back on another page)
      for (const pageId of touched) for (const { id } of shapesOn(pageId)) if (target.get(id) !== pageId) tx.remove(id);
      for (const { id: pageId, shapes } of pages) {
        for (const shape of shapes) tx.add(pageId, shape);
        tx.reorder(shapes.map(({ id }) => id), null);
      }
    },
    recordHistory
  );
}

/** Takes away what a person may delete, on the active page or on all. One step of undo. */
export function clearPages(doc: Doc, scope: "page" | "document"): boolean {
  const marksOn = (pageId: PageId): readonly AnnotationShape[] => doc.getPageSnapshot(pageId).filter((shape) => !shape.locked && resolveBehavior(shape.behavior).deletable);
  const pageIds = (scope === "page" ? [doc.getSnapshot().activePageId] : doc.pageIds).filter((pageId) => marksOn(pageId).length);
  return changePages(doc, scope === "page" ? "Clear page" : "Clear document", pageIds, (tx) => {
    for (const pageId of pageIds) for (const { id } of marksOn(pageId)) tx.remove(id);
  });
}
