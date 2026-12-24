import type {
  BaseShape,
  DocumentTransaction,
  DoodlDocument,
  HistoryController,
  HistoryOptions,
  HistoryPlugin,
  HistorySnapshot,
  PageId,
  ShapeId,
  ShapePatch,
} from "../contracts";
import { isSameList } from "../kernel/same-list";

/** What one undo takes back: one transaction, or several that were joined. */
interface Step<TShape extends BaseShape> {
  readonly ids: number[];
  readonly label: string;
  /**
   * In the order they were made, those of joined transactions one after the other. Each patch gives its
   * places in the order as the patches before it left them, so two of one shape are never made into one.
   */
  readonly patches: ShapePatch<TShape>[];
  /** Replaced, never changed: a snapshot may hold it. */
  pageIds: readonly PageId[];
  readonly selectionBefore: readonly ShapeId[];
  selectionAfter: readonly ShapeId[];
  readonly coalesceKey: string | undefined;
  time: number;
}

const NO_PAGES: readonly PageId[] = [];

/** Adds patches at the end of a step. */
function append<TShape extends BaseShape>(step: Step<TShape>, patches: readonly ShapePatch<TShape>[]): void {
  const pageIds = new Set(step.pageIds);
  for (const patch of patches) {
    step.patches.push(patch);
    pageIds.add(patch.pageId);
  }
  if (pageIds.size > step.pageIds.length) step.pageIds = [...pageIds];
}

function createController<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  { mode = "document", maxEntries = 100, coalesceMs = 800 }: HistoryOptions
): HistoryController<TShape> {
  type Stack = Step<TShape>[];
  const isPerPage = mode === "per-page";
  /** The next one to undo, and to redo, is the last. */
  let done: Stack = [];
  let undone: Stack = [];
  /** The step the next transaction may join. Undo and redo close it. */
  let open: Step<TShape> | null = null;
  const states = new Map<PageId | undefined, HistorySnapshot>();

  /** Whether a step belongs to one of the pages. A step of several pages is in the undo of each, and goes back as a whole. */
  const isOn = (step: Step<TShape>, pageIds: ReadonlySet<PageId>): boolean => !isPerPage || step.pageIds.some((id) => pageIds.has(id));

  /**
   * The step that undo or redo would take. One whose pages are all gone has nothing left to change, and is passed over.
   * So are those of other pages; but where the page's own step is on one of their pages too, it has to wait for them,
   * and there is none: they were made on what it left, and taken out of their order they would bring back or lose shapes.
   */
  const next = (stack: Stack, pageId: PageId | undefined): Step<TShape> | undefined => {
    const wanted = pageId === undefined ? null : new Set([pageId]);
    const there = new Set(doc.pageIds);
    const blocked = new Set<PageId>();
    for (const step of [...stack].reverse()) {
      const pageIds = step.pageIds.filter((id) => there.has(id));
      if (!pageIds.length) continue;
      if (!wanted || isOn(step, wanted)) return pageIds.some((id) => blocked.has(id)) ? undefined : step;
      for (const id of pageIds) blocked.add(id);
    }
    return undefined;
  };

  /**
   * The stack without the steps of these pages, from `end` down. A step that shares a page with one
   * that is dropped above it goes too: it could only be played after that one.
   */
  const drop = (stack: Stack, pageIds: Iterable<PageId>, end = stack.length): Stack => {
    const pages = new Set(pageIds);
    const dropped = new Set<Step<TShape>>();
    for (const step of stack.slice(0, end).reverse()) {
      if (!isOn(step, pages)) continue;
      dropped.add(step);
      for (const id of step.pageIds) pages.add(id);
    }
    return dropped.size ? stack.filter((step) => !dropped.has(step)) : stack;
  };

  /** Drops what is older than the last `maxEntries` steps, in `"per-page"` mode those of each page. */
  const trim = (pageIds: readonly PageId[]): void => {
    for (const pageId of pageIds) {
      const page = new Set([pageId]);
      const steps = done.filter((step) => isOn(step, page));
      const old = steps[steps.length - maxEntries - 1];
      if (old) done = drop(done, page, done.indexOf(old) + 1);
    }
  };

  const travel = (direction: "undo" | "redo", pageId: PageId | undefined): boolean => {
    const isUndo = direction === "undo";
    const step = next(isUndo ? done : undone, pageId);
    if (!step) return false;
    open = null;
    const without = (stack: Stack): Stack => stack.filter((other) => other !== step);
    done = isUndo ? without(done) : [...done, step];
    undone = isUndo ? [...undone, step] : without(undone);
    doc.applyPatches(step.patches, direction, { selection: isUndo ? step.selectionBefore : step.selectionAfter });
    return true;
  };

  const joins = (step: Step<TShape>, { coalesceKey, time }: DocumentTransaction<TShape>): boolean =>
    coalesceKey !== undefined && step.coalesceKey === coalesceKey && Math.abs(time - step.time) <= coalesceMs;

  return {
    record(transaction) {
      const { id, label, origin, patches, selectionBefore, selectionAfter, coalesceKey, time } = transaction;
      if (!patches.length || origin === "undo" || origin === "redo") return;
      if (!open || !joins(open, transaction)) {
        open = { ids: [], label, patches: [], pageIds: NO_PAGES, selectionBefore, selectionAfter, coalesceKey, time };
        done = [...done, open];
      }
      append(open, patches);
      open.ids.push(id);
      open.selectionAfter = selectionAfter;
      open.time = time;
      undone = drop(undone, open.pageIds);
      trim(open.pageIds);
    },
    undo: (pageId) => travel("undo", pageId),
    redo: (pageId) => travel("redo", pageId),
    getState(pageId) {
      const undo = next(done, pageId);
      const redo = next(undone, pageId);
      const state: HistorySnapshot = {
        canUndo: !!undo,
        canRedo: !!redo,
        undoLabel: undo?.label ?? null,
        redoLabel: redo?.label ?? null,
        undoPageIds: undo?.pageIds ?? NO_PAGES,
        redoPageIds: redo?.pageIds ?? NO_PAGES,
      };
      const key = isPerPage ? pageId : undefined;
      const last = states.get(key);
      if (
        last &&
        last.canUndo === state.canUndo &&
        last.canRedo === state.canRedo &&
        last.undoLabel === state.undoLabel &&
        last.redoLabel === state.redoLabel &&
        isSameList(last.undoPageIds, state.undoPageIds) &&
        isSameList(last.redoPageIds, state.redoPageIds)
      ) {
        return last;
      }
      states.set(key, state);
      return state;
    },
    amend(transactionId, commit) {
      const step = done.find(({ ids }) => ids.includes(transactionId));
      if (!step) return false;
      append(step, commit());
      return true;
    },
    clear(pageId) {
      open = null;
      const pageIds = pageId === undefined ? null : [pageId];
      done = pageIds ? drop(done, pageIds) : [];
      undone = pageIds ? drop(undone, pageIds) : [];
    },
  };
}

/** Undo and redo for `createDocument({ history })`. */
export const createHistory = (options: HistoryOptions = {}): HistoryPlugin => ({
  name: "history",
  attach: (doc) => ({ history: createController(doc, options) }),
});
