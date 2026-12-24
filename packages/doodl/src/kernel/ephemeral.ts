import type { BaseShape, EphemeralEntry, EphemeralStore, PageId } from "../contracts";

export interface Ephemeral<TShape extends BaseShape> {
  readonly store: EphemeralStore<TShape>;
  getSnapshot(pageId?: PageId): readonly EphemeralEntry<TShape>[];
  /** Forgets the entries that `test` is true for. */
  drop(test: (entry: EphemeralEntry<TShape>) => boolean): void;
}

/** What moves with the pointer. It knows nothing of the document, so nothing here can change its snapshot. */
export function createEphemeral<TShape extends BaseShape>(tell: () => void): Ephemeral<TShape> {
  const entries = new Map<string, EphemeralEntry<TShape>>();
  /** By page; `undefined`: all pages. */
  const snapshots = new Map<PageId | undefined, readonly EphemeralEntry<TShape>[]>();
  const keyOf = (actorId: string, pageId: PageId): string => JSON.stringify([actorId, pageId]);
  const changed = (pageId: PageId): void => {
    snapshots.delete(pageId);
    snapshots.delete(undefined);
  };
  const drop: Ephemeral<TShape>["drop"] = (test) => {
    const dropped = [...entries].filter(([, entry]) => test(entry));
    for (const [key, { pageId }] of dropped) {
      entries.delete(key);
      changed(pageId);
    }
    if (dropped.length) tell();
  };
  return {
    store: {
      set(entry) {
        const key = keyOf(entry.actorId, entry.pageId);
        if (entries.get(key) === entry) return;
        entries.set(key, entry);
        changed(entry.pageId);
        tell();
      },
      get: (actorId, pageId) => entries.get(keyOf(actorId, pageId)),
      clear: (actorId, pageId) => drop((entry) => entry.actorId === actorId && (pageId === undefined || entry.pageId === pageId)),
    },
    getSnapshot(pageId) {
      let snapshot = snapshots.get(pageId);
      if (!snapshot) snapshots.set(pageId, (snapshot = [...entries.values()].filter((entry) => pageId === undefined || entry.pageId === pageId)));
      return snapshot;
    },
    drop,
  };
}
