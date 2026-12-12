/**
 * Document history: one ordered stack of transactions for the whole document.
 *
 * A transaction is one user action (a gesture, a command, a nudge burst, a
 * programmatic `transact`), even across pages. History lives in the document,
 * so page views mounting, unmounting, zooming or being pooled cannot lose it.
 */

import {
  type DocumentHistoryMode,
  type DocumentHistoryOptions,
  type DocumentHistoryState,
  type DocumentTransaction,
  type PageId,
  type PageIdInput,
  type ShapePatch,
  toPageId,
} from "./types";

export const DEFAULT_MAX_HISTORY_ENTRIES = 100;
export const DEFAULT_COALESCE_MS = 800;

/** Structural equality for plain data (shapes). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return Number.isNaN(a) && Number.isNaN(b);
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (!deepEqual(ao[k], bo[k])) return false;
  }
  return true;
}

const patchKey = (p: Pick<ShapePatch, "pageId" | "id">): string =>
  `${p.pageId}\u0000${p.id}`;

/** Pages touched by patches, in first-seen order. */
export function patchPageIds(patches: readonly ShapePatch[]): PageId[] {
  return [...new Set(patches.map((p) => p.pageId))];
}

/**
 * Merge a later list of patches into an earlier one: per shape, the first
 * `before` and the last `after`. Patches that cancel out are dropped.
 */
export function mergePatches(
  base: readonly ShapePatch[],
  extra: readonly ShapePatch[]
): ShapePatch[] {
  const merged = new Map<string, ShapePatch>();
  for (const p of base) merged.set(patchKey(p), p);
  for (const p of extra) {
    const key = patchKey(p);
    const existing = merged.get(key);
    merged.set(key, existing ? { ...existing, after: p.after } : p);
  }
  return [...merged.values()].filter(
    (p) =>
      !(p.before === null && p.after === null) &&
      !(p.before && p.after && deepEqual(p.before, p.after))
  );
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(b);
  return a.every((id) => set.has(id));
}

/**
 * The ordered undo and redo stacks: what a one-page document needs (the `createDoodl`
 * facade runs on it). One entry per transaction, no merging, undo and redo of the latest
 * entry whatever the page. `DocumentHistory` adds the rest.
 */
export class HistoryStack {
  readonly maxEntries: number;
  /**
   * False for `new HistoryStack(false)`: a history that keeps nothing, for a host
   * that keeps its own undo. Every entry offered is dropped, so it answers as an
   * empty history does, always.
   */
  readonly keeps: boolean;

  protected undoStack: DocumentTransaction[] = [];
  protected redoStack: DocumentTransaction[] = [];

  constructor(options: DocumentHistoryOptions | false = {}) {
    this.keeps = options !== false;
    const max = (options || {}).maxEntries ?? DEFAULT_MAX_HISTORY_ENTRIES;
    this.maxEntries = Math.max(1, Math.floor(max));
  }

  /**
   * Record a new entry. Clears redo. Returns the stored entry; null when this history
   * keeps nothing (`keeps` false), which then changes nothing.
   */
  record(tx: DocumentTransaction): DocumentTransaction | null {
    if (!this.keeps) return null;
    this.redoStack = [];
    this.pushUndo(tx);
    return tx;
  }

  /**
   * Stop the next record from merging into the entry recorded last (a host sync happened
   * in between). Nothing merges here; `DocumentHistory` does.
   */
  breakCoalescing(): void {}

  /** Where the entry to undo or redo is in a stack: the latest one, whatever the page; -1 for none. */
  protected indexFor(stack: readonly DocumentTransaction[], pageId?: PageIdInput | null): number;
  protected indexFor(stack: readonly DocumentTransaction[]): number {
    return stack.length - 1;
  }

  private peek(
    stack: readonly DocumentTransaction[],
    pageId?: PageIdInput | null
  ): DocumentTransaction | null {
    return stack[this.indexFor(stack, pageId)] ?? null;
  }

  private take(
    stack: DocumentTransaction[],
    pageId?: PageIdInput | null
  ): DocumentTransaction | null {
    const i = this.indexFor(stack, pageId);
    return i < 0 ? null : (stack.splice(i, 1)[0] ?? null);
  }

  /** Remove and return the entry to undo (latest; in per-page mode the latest touching `pageId`). */
  takeUndo(pageId?: PageIdInput | null): DocumentTransaction | null {
    return this.take(this.undoStack, pageId);
  }

  takeRedo(pageId?: PageIdInput | null): DocumentTransaction | null {
    return this.take(this.redoStack, pageId);
  }

  /** Put an undone entry on the redo stack. */
  pushRedo(tx: DocumentTransaction): void {
    if (this.keeps) this.redoStack.push(tx);
  }

  /** Put an entry on the undo stack (a redone one too: does not clear redo), the oldest dropped past the limit. */
  pushUndo(tx: DocumentTransaction): void {
    if (!this.keeps) return;
    this.undoStack.push(tx);
    if (this.undoStack.length > this.maxEntries) this.undoStack.shift();
  }

  canUndo(pageId?: PageIdInput | null): boolean {
    return this.peek(this.undoStack, pageId) !== null;
  }

  canRedo(pageId?: PageIdInput | null): boolean {
    return this.peek(this.redoStack, pageId) !== null;
  }

  clear(): boolean {
    const had = this.undoStack.length > 0 || this.redoStack.length > 0;
    this.undoStack = [];
    this.redoStack = [];
    return had;
  }

  /** Labels and pages of the next undo and redo. */
  state(pageId?: PageIdInput | null): DocumentHistoryState {
    const u = this.peek(this.undoStack, pageId);
    const r = this.peek(this.redoStack, pageId);
    return {
      canUndo: u !== null,
      canRedo: r !== null,
      undoLabel: u?.label ?? null,
      redoLabel: r?.label ?? null,
      undoPageIds: u ? [...u.pageIds] : [],
      redoPageIds: r ? [...r.pageIds] : [],
    };
  }

  /** Whether two states say the same thing (the document then keeps returning the old object). */
  static sameState(a: DocumentHistoryState, b: DocumentHistoryState): boolean {
    const same = (x: readonly PageId[], y: readonly PageId[]) =>
      x.length === y.length && x.every((id, i) => id === y[i]);
    return (
      a.canUndo === b.canUndo &&
      a.canRedo === b.canRedo &&
      a.undoLabel === b.undoLabel &&
      a.redoLabel === b.redoLabel &&
      same(a.undoPageIds, b.undoPageIds) &&
      same(a.redoPageIds, b.redoPageIds)
    );
  }
}

/**
 * The history of a whole document: `HistoryStack` with the per-page mode, the merging of
 * entries with one coalesce key (a nudge burst), amended entries and forgotten pages.
 */
export class DocumentHistory extends HistoryStack {
  readonly mode: DocumentHistoryMode;
  readonly coalesceMs: number;
  /** Id of the entry recorded last, while nothing else touched the stacks. */
  private lastRecordedId: number | null = null;

  constructor(options: DocumentHistoryOptions | false = {}) {
    super(options);
    const o = options || {};
    this.mode = o.mode ?? "document";
    this.coalesceMs = o.coalesceMs ?? DEFAULT_COALESCE_MS;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  /**
   * Record a new entry. Clears redo. An entry with the same `coalesceKey` as the
   * one just recorded, within the coalesce window, merges into it (the merged
   * entry takes the newer id). Returns the stored entry; null when this history
   * keeps nothing (`keeps` false), which then changes nothing.
   */
  override record(tx: DocumentTransaction): DocumentTransaction | null {
    const top = this.topUndo();
    if (
      top &&
      tx.coalesceKey !== undefined &&
      top.coalesceKey === tx.coalesceKey &&
      this.lastRecordedId === top.id &&
      tx.time - top.time <= this.coalesceMs &&
      // the selection did not change in between (a click, a host change)
      sameIds(tx.selectionBefore, top.selectionAfter)
    ) {
      this.redoStack = [];
      const patches = mergePatches(top.patches, tx.patches);
      this.undoStack.pop();
      if (patches.length === 0) {
        this.lastRecordedId = null;
        return { ...tx, patches };
      }
      const merged: DocumentTransaction = {
        ...top,
        id: tx.id,
        patches,
        pageIds: patchPageIds(patches),
        selectionAfter: tx.selectionAfter,
        time: tx.time,
      };
      this.undoStack.push(merged);
      this.lastRecordedId = merged.id;
      return merged;
    }
    const stored = super.record(tx);
    if (stored) this.lastRecordedId = stored.id;
    return stored;
  }

  /** Stop the next record from merging into the entry recorded last (a host sync happened in between). */
  override breakCoalescing(): void {
    this.lastRecordedId = null;
  }

  /**
   * Forget everything the history knows about one page: its patches leave every
   * entry, and entries left with no patches are dropped. Returns whether anything changed.
   */
  dropPage(pageId: PageId): boolean {
    let changed = false;
    const strip = (stack: DocumentTransaction[]): DocumentTransaction[] => {
      const next: DocumentTransaction[] = [];
      for (const tx of stack) {
        if (!tx.pageIds.includes(pageId)) {
          next.push(tx);
          continue;
        }
        changed = true;
        const patches = tx.patches.filter((p) => p.pageId !== pageId);
        if (patches.length > 0) next.push({ ...tx, patches, pageIds: patchPageIds(patches) });
      }
      return next;
    };
    this.undoStack = strip(this.undoStack);
    this.redoStack = strip(this.redoStack);
    if (changed) this.lastRecordedId = null;
    return changed;
  }

  /** The latest undo entry. */
  topUndo(): DocumentTransaction | null {
    return this.undoStack[this.undoStack.length - 1] ?? null;
  }

  /**
   * Add patches to the latest entry, if it is `id`. Refused (false) for any other
   * id, including an entry already undone.
   */
  amendLatest(
    id: number,
    patches: readonly ShapePatch[],
    selectionAfter?: string[]
  ): boolean {
    const top = this.topUndo();
    if (!top || top.id !== id) return false;
    const merged = mergePatches(top.patches, patches);
    this.undoStack[this.undoStack.length - 1] = {
      ...top,
      patches: merged,
      pageIds: patchPageIds(merged),
      selectionAfter: selectionAfter ?? top.selectionAfter,
    };
    return true;
  }

  override takeUndo(pageId?: PageIdInput | null): DocumentTransaction | null {
    const tx = super.takeUndo(pageId);
    if (tx) this.lastRecordedId = null;
    return tx;
  }

  override takeRedo(pageId?: PageIdInput | null): DocumentTransaction | null {
    const tx = super.takeRedo(pageId);
    if (tx) this.lastRecordedId = null;
    return tx;
  }

  override clear(): boolean {
    this.lastRecordedId = null;
    return super.clear();
  }

  /** In per-page mode, the latest entry that touches `pageId`. */
  protected override indexFor(
    stack: readonly DocumentTransaction[],
    pageId?: PageIdInput | null
  ): number {
    if (this.mode !== "per-page" || pageId === undefined || pageId === null) {
      return super.indexFor(stack);
    }
    const pid = toPageId(pageId);
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i]?.pageIds.includes(pid)) return i;
    }
    return -1;
  }
}
