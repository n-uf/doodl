/**
 * The changes of one transaction, beside the document until they are applied, and the patches that
 * take them back.
 *
 * The patches of a transaction are steps: each one's places in the order (`beforePrevId`, `afterPrevId`)
 * are as the patches before it left them. So playing them from first to last redoes the transaction,
 * from last to first undoes it, and the same goes for the patches of several transactions in a row.
 */
import type { BaseShape, PageId, ShapeId, ShapePatch, TransactionBuilder } from "../contracts";
import { resolveBehavior, sortByTier, tierOf } from "./behavior";

/** A shape and the page it is on. */
export interface Entry<TShape> {
  readonly pageId: PageId;
  readonly shape: TShape;
}

/** What a transaction reads of its document. */
export interface TransactionSource<TShape> {
  entry(id: ShapeId): Entry<TShape> | undefined;
  /** In paint order. `undefined`: there is no such page. */
  page(pageId: PageId): readonly TShape[] | undefined;
}

export interface TransactionResult<TShape extends BaseShape> {
  /** The new list of each page that changed. */
  readonly lists: ReadonlyMap<PageId, readonly TShape[]>;
  /** The changed shapes. `null`: removed. */
  readonly changed: ReadonlyMap<ShapeId, Entry<TShape> | null>;
  /** Of the tracked shapes only. */
  readonly patches: readonly ShapePatch<TShape>[];
}

export interface Transaction<TShape extends BaseShape> extends TransactionBuilder<TShape> {
  /** The ids given to `select`, or `null`. */
  readonly selected: readonly ShapeId[] | null;
  /** The shape with its page, as changed so far. */
  entry(id: ShapeId): Entry<TShape> | null | undefined;
  /** Puts the shapes of a page in the order `arrange` gives them. `moved` are those the change is about. */
  arrange(pageId: PageId, moved: Iterable<TShape>, arrange: (shapes: readonly TShape[]) => readonly TShape[]): void;
  /** Plays one patch. A shape that is not there is not brought back by a change of it, and one that is there is not added twice. */
  replay(patch: ShapePatch<TShape>, direction: "undo" | "redo"): void;
  finish(): TransactionResult<TShape>;
}

const isTracked = (shape: BaseShape): boolean => resolveBehavior(shape.behavior).tracked;

/** Whether two values of shape data are the same. */
export function isSame(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a) as never[];
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && isSame(a[key], b[key]));
}

/** `current` with what differs between `from` and `to`, so that a change made in between elsewhere stays (`reprojectPage`). */
function overlay<TShape extends BaseShape>(current: TShape, from: TShape, to: TShape): TShape {
  if (current === from) return to;
  const result = { ...current };
  for (const key of Object.keys({ ...from, ...to }) as (keyof TShape)[]) {
    if (isSame(from[key], to[key])) continue;
    if (key in to) result[key] = to[key];
    else delete result[key];
  }
  return result;
}

export function createTransaction<TShape extends BaseShape>(source: TransactionSource<TShape>): Transaction<TShape> {
  const changed = new Map<ShapeId, Entry<TShape> | null>();
  /** The ids of a page that was touched. Only the order inside a tier counts; `finish` sorts the tiers. */
  const orders = new Map<PageId, ShapeId[]>();
  /** Shapes that may have another place in their tier. */
  const moved = new Set<ShapeId>();
  const splits = new Map<ShapeId, ShapeId>();
  let selected: readonly ShapeId[] | null = null;

  const entry = (id: ShapeId): Entry<TShape> | null | undefined => (changed.has(id) ? changed.get(id) : source.entry(id));
  const orderOf = (pageId: PageId): ShapeId[] => {
    let order = orders.get(pageId);
    if (!order) {
      const shapes = source.page(pageId);
      if (!shapes) throw new Error(`doodl: there is no page "${pageId}"`);
      orders.set(pageId, (order = shapes.map((shape) => shape.id)));
    }
    return order;
  };
  const shapesOf = (pageId: PageId): TShape[] => sortByTier(orderOf(pageId).map((id) => entry(id)!.shape));

  /** Right above a shape, at the bottom with `null`, else on top (also when that shape is gone). */
  const place = (pageId: PageId, id: ShapeId, above?: ShapeId | null): void => {
    const order = orderOf(pageId);
    // (from the end: that is where most changes are)
    const from = order.lastIndexOf(id);
    if (from >= 0) order.splice(from, 1);
    const below = above ? order.lastIndexOf(above) : -1;
    order.splice(above === null ? 0 : below < 0 ? order.length : below + 1, 0, id);
    moved.add(id);
  };
  const add = (pageId: PageId, shape: TShape, above?: ShapeId | null, splitFromId?: ShapeId): void => {
    place(pageId, shape.id, above);
    changed.set(shape.id, { pageId, shape });
    if (splitFromId !== undefined) splits.set(shape.id, splitFromId);
  };
  const replace = ({ pageId, shape }: Entry<TShape>, next: TShape): void => {
    if (isSame(shape, next)) return;
    orderOf(pageId);
    changed.set(shape.id, { pageId, shape: next });
    if (tierOf(shape) !== tierOf(next)) place(pageId, shape.id);
  };
  const remove = (id: ShapeId): void => {
    const found = entry(id);
    if (!found) return;
    const order = orderOf(found.pageId);
    order.splice(order.lastIndexOf(id), 1);
    changed.set(id, null);
  };

  /** The patches of one page: first of what goes, from the top down, then of the rest from the bottom up. */
  const diff = (pageId: PageId, old: readonly TShape[], now: readonly TShape[]): ShapePatch<TShape>[] => {
    const patches: ShapePatch<TShape>[] = [];
    // The tracked shapes as the patches so far leave them: a ring of neighbours for each tier, closed by the tier's number.
    const above = new Map<ShapeId | number, ShapeId | number>();
    const below = new Map<ShapeId | number, ShapeId | number>();
    const join = (under: ShapeId | number, over: ShapeId | number): void => {
      above.set(under, over);
      below.set(over, under);
    };
    for (const shape of old) {
      const tier = tierOf(shape);
      const top = below.get(tier) ?? tier;
      if (isTracked(shape)) {
        join(top, shape.id);
        join(shape.id, tier);
      } else below.set(shape.id, top);
    }
    /** The highest tracked shape so far in each tier of `now`. */
    const tops = new Map<number, ShapeId>();
    const onPage = (found: Entry<TShape> | null | undefined): TShape | null => (found?.pageId === pageId ? found.shape : null);
    const gone = old.filter(({ id }) => !onPage(entry(id))).reverse();
    for (const { id } of [...gone, ...now]) {
      const before = onPage(source.entry(id));
      const after = onPage(entry(id));
      const wasTracked = before && isTracked(before);
      const tracked = after && isTracked(after);
      const tier = after ? tierOf(after) : 0;
      const under = below.get(id);
      const beforePrevId = before ? (typeof under === "string" ? under : null) : undefined;
      const afterPrevId = after ? (tops.get(tier) ?? null) : undefined;
      if (tracked) tops.set(tier, id);
      if ((before === after && (!moved.has(id) || beforePrevId === afterPrevId)) || !(tracked || wasTracked)) continue;
      patches.push({ pageId, id, before, after, beforePrevId, afterPrevId, splitFromId: splits.get(id) });
      if (wasTracked) join(under!, above.get(id)!);
      if (tracked) {
        const next = above.get(afterPrevId ?? tier) ?? tier;
        join(afterPrevId ?? tier, id);
        join(id, next);
      }
    }
    return patches;
  };

  return {
    get selected() {
      return selected;
    },
    entry,
    get: (id) => entry(id)?.shape,
    add(pageId, shape, options) {
      const found = entry(shape.id);
      if (found) replace(found, shape);
      else add(pageId, shape, undefined, options?.splitFromId);
    },
    update(id, changes) {
      const found = entry(id);
      if (!found) return;
      const { shape } = found;
      const next: TShape = typeof changes === "function" ? changes(shape) : { ...shape, ...changes };
      // (the id and the type stay, whatever `changes` says)
      replace(found, next.id === id && next.type === shape.type ? next : { ...next, id, type: shape.type });
    },
    remove,
    reorder(ids, target) {
      const page = target === null ? null : entry(target)?.pageId;
      /** The one placed last on each page: the next goes on it, so they keep the order they are given in. */
      const last = new Map<PageId, ShapeId>();
      for (const id of new Set(ids)) {
        const found = entry(id);
        if (!found || id === target || (target !== null && found.pageId !== page)) continue;
        place(found.pageId, id, last.get(found.pageId) ?? target);
        last.set(found.pageId, id);
      }
    },
    select(ids) {
      selected = [...ids];
    },
    arrange(pageId, shapes, arrange) {
      orders.set(pageId, arrange(shapesOf(pageId)).map((shape) => shape.id));
      for (const { id } of shapes) moved.add(id);
    },
    replay(patch, direction) {
      const { pageId, id, splitFromId } = patch;
      const undo = direction === "undo";
      const from = undo ? patch.after : patch.before;
      const to = undo ? patch.before : patch.after;
      const above = undo ? patch.beforePrevId : patch.afterPrevId;
      const found = entry(id);
      if (!found) {
        if (!from && to && source.page(pageId)) add(pageId, to, above, splitFromId);
      } else if (from && found.pageId === pageId) {
        if (!to) return remove(id);
        replace(found, overlay(found.shape, from, to));
        const moves = above !== (undo ? patch.afterPrevId : patch.beforePrevId) || tierOf(from) !== tierOf(to) || !isTracked(from);
        if (moves) place(pageId, id, above);
      }
    },
    finish() {
      const lists = new Map<PageId, readonly TShape[]>();
      let patches: ShapePatch<TShape>[] = [];
      for (const pageId of orders.keys()) {
        const old = source.page(pageId)!;
        const now = shapesOf(pageId);
        if (now.length === old.length && now.every((shape, i) => shape === old[i])) continue;
        lists.set(pageId, now);
        patches = patches.concat(diff(pageId, old, now));
      }
      // (what goes is first over all pages, so that a shape can go to another page)
      return { lists, changed, patches: patches.sort((a, b) => Number(!!a.after) - Number(!!b.after)) };
    },
  };
}
