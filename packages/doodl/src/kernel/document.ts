import type {
  ActiveGesture,
  BaseShape,
  DocumentEvents,
  DocumentOptions,
  DocumentSelection,
  DocumentSnapshot,
  DocumentTransaction,
  DoodlDocument,
  EffectsController,
  HistoryController,
  HistorySnapshot,
  ModelSchema,
  PageId,
  PluginHandle,
  RenderConfig,
  Schema,
  SelectionOptions,
  ShapeId,
  ShapeStyle,
  Size,
  TextStyle,
  ToolId,
  TransactionBuilder,
  TransactOptions,
} from "../contracts";
import { resolveBehavior, sortByTier, tierOf } from "./behavior";
import { createChannels } from "./channel";
import { createEphemeral } from "./ephemeral";
import { unionBounds } from "./geometry";
import { DEFAULT_STYLE } from "./styles";
import { createTransaction, type Entry, isSame, type Transaction } from "./transaction";
import { type ClickSink, SHAPE_CLICK } from "./view-signal";

interface Page<TShape> {
  size: Size | null;
  /** In paint order. Replaced, never changed. */
  shapes: readonly TShape[];
}

/** The document's events, and the two calls that carry nothing. */
interface Events<TShape extends BaseShape> extends DocumentEvents<TShape> {
  readonly snapshot: void;
  readonly ephemeral: void;
}
type Move = "front" | "back" | "forward" | "backward";

const NO_SHAPES: readonly never[] = [];

const NO_HISTORY: HistorySnapshot = {
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
  undoPageIds: [],
  redoPageIds: [],
};

const DEFAULT_TEXT_STYLE: TextStyle = {
  fontFamily: "sans-serif",
  fontSize: 16,
  fontWeight: "normal",
  fontStyle: "normal",
  textAlign: "left",
  opacity: 1,
};

/** `changes` over `style`. A field that is `undefined` is left as it is, but no `color` is a choice. */
const mergeTextStyle = (style: TextStyle, changes: Partial<TextStyle> = {}): TextStyle => ({
  ...style,
  ...Object.fromEntries(Object.entries(changes).filter(([key, value]) => value !== undefined || key === "color")),
});

/** Moves each picked shape one place up in its tier, over a whole group if that is what lies there. */
function moveUp<TShape extends BaseShape>(shapes: readonly TShape[], picked: ReadonlySet<TShape>): readonly TShape[] {
  const order = [...shapes];
  for (let i = order.length - 2; i >= 0; i--) {
    const shape = order[i]!;
    const over = order[i + 1]!;
    const isPassed = (next: TShape | undefined): boolean => next !== undefined && !picked.has(next) && tierOf(next) === tierOf(shape);
    if (!picked.has(shape) || !isPassed(over)) continue;
    let to = i + 1;
    while (over.groupId !== undefined && isPassed(order[to + 1]) && order[to + 1]!.groupId === over.groupId) to++;
    order.splice(i, 1);
    order.splice(to, 0, shape);
  }
  return order;
}

function rearrange<TShape extends BaseShape>(shapes: readonly TShape[], picked: ReadonlySet<TShape>, move: Move): readonly TShape[] {
  if (move === "forward") return moveUp(shapes, picked);
  if (move === "backward") return [...moveUp([...shapes].reverse(), picked)].reverse();
  const moved = shapes.filter((shape) => picked.has(shape));
  const others = shapes.filter((shape) => !picked.has(shape));
  return move === "front" ? [...others, ...moved] : [...moved, ...others];
}

/** How far a stretch from `start` to `end` may move by `delta` on a page of `size`. One that is outside may only come back. */
const clamp = (delta: number, start: number, end: number, size: number): number =>
  Math.min(Math.max(delta, Math.min(-start, 0)), Math.max(size - end, 0));

/**
 * A document of one or many pages. With a schema of `createModelSchema` it works as any other, and no view can show it.
 * (The shapes are read off the schema by its second mention: a type parameter's own bound infers nothing.)
 */
export function createDocument<TShape extends BaseShape, TSchema extends ModelSchema<TShape> = Schema<TShape>>(
  options: DocumentOptions<TShape, TSchema> & { readonly schema: ModelSchema<TShape> }
): DoodlDocument<TShape, TSchema> {
  const { schema, tools = [] } = options;
  const pages = new Map<PageId, Page<TShape>>();
  const index = new Map<ShapeId, Entry<TShape>>();
  const channels = createChannels<Events<TShape>>();
  const ephemeral = createEphemeral<TShape>(() => channels.emit("ephemeral", undefined));
  const source = {
    entry: (id: ShapeId) => index.get(id),
    page: (pageId: PageId) => pages.get(pageId)?.shapes,
  };

  let selection: DocumentSelection = { ids: [], byPage: new Map() };
  let tool: ToolId | null = options.tool ?? tools[0]?.id ?? null;
  let style: ShapeStyle = options.style ?? DEFAULT_STYLE;
  let textStyle = mergeTextStyle(DEFAULT_TEXT_STYLE, options.textStyle);
  let readOnly = options.readOnly ?? false;
  let renderConfig: RenderConfig = options.renderConfig ?? {};
  let activePageId: PageId = "";
  let gesture: ActiveGesture | null = null;
  let history: HistoryController<TShape> | null = null;
  let effects: EffectsController | null = null;
  let historyState = NO_HISTORY;
  let transactionId = 0;
  /** The transaction whose function runs. */
  let running: Transaction<TShape> | null = null;

  // ---------------------------------------------------------------------------
  // Telling: what is told waits until the change is whole
  // ---------------------------------------------------------------------------

  const queue: (() => void)[] = [];
  let version = 0;
  let snapshot: DocumentSnapshot<TShape> | null = null;
  let pageSnapshots: ReadonlyMap<PageId, readonly TShape[]> | null = null;
  let depth = 0;
  let isTelling = false;
  let isStale = false;

  const emit = <TName extends keyof DocumentEvents>(name: TName, event: DocumentEvents<TShape>[TName]): void => {
    queue.push(() => channels.emit(name, event as Events<TShape>[TName]));
  };
  /** The snapshot is out of date. */
  const touch = (): void => {
    version++;
    snapshot = null;
    isStale = true;
  };
  /**
   * Runs a change and then tells of it. A change that a listener makes is made at once, and told after
   * what is being told, so nobody hears of two changes in the wrong order.
   */
  const batch = <T>(change: () => T): T => {
    depth++;
    try {
      return change();
    } finally {
      if (--depth === 0 && !isTelling) {
        isTelling = true;
        while (queue.length || isStale) {
          if (queue.length) queue.shift()!();
          else {
            isStale = false;
            channels.emit("snapshot", undefined);
          }
        }
        isTelling = false;
      }
    }
  };
  /** A setting changed. */
  const tell = <TName extends keyof DocumentEvents>(name: TName, event: DocumentEvents<TShape>[TName]): void =>
    batch(() => {
      touch();
      emit(name, event);
    });
  const tellPages = (): void => tell("pagesChange", { pageIds: [...pages.keys()], activePageId });
  const syncHistory = (): void => {
    const next = history?.getState(activePageId) ?? NO_HISTORY;
    if (next === historyState) return;
    historyState = next;
    tell("historyChange", next);
  };

  // ---------------------------------------------------------------------------
  // Selection
  // ---------------------------------------------------------------------------

  const isSelectable = (shape: TShape): boolean =>
    !shape.hidden && resolveBehavior(shape.behavior).selectable && schema.getDef(shape.type) !== undefined;

  /** The ids with the others of their groups. */
  const withGroups = (ids: readonly ShapeId[]): ShapeId[] => {
    const result = new Set<ShapeId>();
    for (const id of ids) {
      result.add(id);
      const groupId = index.get(id)?.shape.groupId;
      if (groupId === undefined) continue;
      for (const { shapes } of pages.values()) for (const shape of shapes) if (shape.groupId === groupId) result.add(shape.id);
    }
    return [...result];
  };
  /** Selects those of `ids` that can be. `false`: it was the selection already. */
  const applySelection = (ids: readonly ShapeId[]): boolean => {
    const byPage = new Map<PageId, ShapeId[]>();
    const next = [...new Set(ids)].filter((id) => {
      const entry = index.get(id);
      if (!entry || !isSelectable(entry.shape)) return false;
      const onPage = byPage.get(entry.pageId);
      if (onPage) onPage.push(id);
      else byPage.set(entry.pageId, [id]);
      return true;
    });
    // (a shape that went to another page is selected there now)
    if (isSame(next, selection.ids) && isSame([...byPage], [...selection.byPage])) return false;
    selection = { ids: next, byPage };
    return true;
  };
  const tellSelection = (origin: string): void => tell("selectionChange", { ...selection, origin });
  const setSelection = (ids: readonly ShapeId[], { origin = "host" }: SelectionOptions = {}): boolean => {
    running?.select(ids);
    if (running || !applySelection(ids)) return false;
    tellSelection(origin);
    return true;
  };
  /** The selected shapes the user may delete or change. */
  const selectedFor = (use: "deletable" | "editable"): TShape[] =>
    selection.ids.map((id) => index.get(id)!.shape).filter((shape) => !readOnly && !shape.locked && resolveBehavior(shape.behavior)[use]);

  // ---------------------------------------------------------------------------
  // Transactions
  // ---------------------------------------------------------------------------

  const applyChanges = ({ lists, changed }: ReturnType<Transaction<TShape>["finish"]>): void => {
    for (const [pageId, shapes] of lists) pages.get(pageId)!.shapes = shapes;
    for (const [id, entry] of changed) {
      if (entry) index.set(id, entry);
      else index.delete(id);
    }
    pageSnapshots = null;
  };

  const run = (
    label: string,
    fn: (tx: Transaction<TShape>) => void,
    how: TransactOptions = {},
    exactSelection = false
  ): DocumentTransaction<TShape> | null => {
    const { origin = "host", coalesceKey } = how;
    const recordHistory = how.recordHistory ?? (origin !== "undo" && origin !== "redo" && origin !== "host-undo" && origin !== "sync");
    if (readOnly && origin === "user") return null;
    // (a transaction in a transaction is a part of it)
    if (running) {
      fn(running);
      return null;
    }
    return batch(() => {
      const tx = (running = createTransaction(source));
      try {
        fn(tx);
      } finally {
        running = null;
      }
      const selectionBefore = selection.ids;
      const result = tx.finish();
      const { lists, patches } = result;
      if (lists.size) {
        applyChanges(result);
        touch();
      }
      const { selected } = tx;
      const isSelectionNew = applySelection(selected ? (exactSelection ? selected : withGroups(selected)) : selectionBefore);
      let transaction: DocumentTransaction<TShape> | null = null;
      if (lists.size) {
        transaction = {
          id: ++transactionId,
          label,
          origin,
          recordHistory,
          pageIds: [...lists.keys()],
          patches,
          selectionBefore,
          selectionAfter: selection.ids,
          time: Date.now(),
          coalesceKey,
        };
        emit("change", transaction);
      }
      if (isSelectionNew) tellSelection(origin);
      if (transaction && recordHistory && patches.length) {
        history?.record(transaction);
        syncHistory();
      }
      return transaction;
    });
  };

  /** A change that would pull the ground from under a transaction that is being made. */
  const outside = (): void => {
    if (running) throw new Error("doodl: not possible inside a transaction");
  };

  const reorder = (label: string, ids: readonly ShapeId[], move: Move): void => {
    run(
      label,
      (tx) => {
        const picked = withGroups(ids).flatMap((id) => {
          const entry = tx.entry(id);
          return entry && !entry.shape.locked ? [entry] : [];
        });
        const shapes = new Set(picked.map(({ shape }) => shape));
        for (const pageId of new Set(picked.map((entry) => entry.pageId))) tx.arrange(pageId, shapes, (all) => rearrange(all, shapes, move));
      },
      { origin: "user" }
    );
  };

  const cancelGesture = (): boolean => {
    const open = gesture;
    gesture = null;
    open?.cancel();
    return open !== null;
  };

  const travel = (direction: "undo" | "redo", pageId = activePageId): boolean => {
    if (!history || readOnly || running) return false;
    if (gesture) {
      if (direction === "redo" || !gesture.takeBack) return false;
      if (!gesture.takeBack()) cancelGesture();
      return true;
    }
    return batch(() => {
      const isDone = history![direction](pageId);
      syncHistory();
      return isDone;
    });
  };

  const doc: DoodlDocument<TShape, TSchema> & ClickSink<TShape> = {
    schema,
    tools,
    [SHAPE_CLICK]: (event) => batch(() => emit("shapeClick", event)),
    get hasHistory() {
      return history !== null;
    },
    get effects() {
      return effects;
    },
    ephemeral: ephemeral.store,

    get pageIds() {
      return [...pages.keys()];
    },
    getPageSize: (pageId) => pages.get(pageId)?.size ?? null,
    setPage(pageId, size) {
      const page = pages.get(pageId);
      if (page && (!size || isSame(page.size, size))) return;
      if (page) page.size = size!;
      else {
        pages.set(pageId, { size: size ?? null, shapes: NO_SHAPES });
        pageSnapshots = null;
        if (!pages.has(activePageId)) activePageId = pageId;
      }
      tellPages();
    },
    removePage(pageId) {
      outside();
      const page = pages.get(pageId);
      if (!page) return;
      batch(() => {
        if (gesture?.pageId === pageId) cancelGesture();
        const ids = doc.pageIds;
        const at = ids.indexOf(pageId);
        if (activePageId === pageId) activePageId = ids[at + 1] ?? ids[at - 1] ?? "";
        pages.delete(pageId);
        for (const { id } of page.shapes) index.delete(id);
        pageSnapshots = null;
        ephemeral.drop((entry) => entry.pageId === pageId);
        tellPages();
        setSelection(selection.ids);
        syncHistory();
      });
    },
    setActivePage(pageId) {
      if (pageId === activePageId || !pages.has(pageId)) return;
      batch(() => {
        activePageId = pageId;
        tellPages();
        syncHistory();
      });
    },

    getShape: (id) => index.get(id)?.shape,
    getPageOf: (id) => index.get(id)?.pageId,
    getPageSnapshot: (pageId) => pages.get(pageId)?.shapes ?? NO_SHAPES,
    transact: (label, fn, transactOptions) => run(label, fn, transactOptions),
    amendTransaction(id, fn: (tx: TransactionBuilder<TShape>) => void) {
      outside();
      if (!history) return false;
      return batch(() => {
        const isDone = history!.amend(id, () => run("Amend", fn, { recordHistory: false })?.patches ?? []);
        syncHistory();
        return isDone;
      });
    },
    applyPatches(patches, direction, { origin = direction, selection: selected } = {}) {
      run(
        direction === "undo" ? "Undo" : "Redo",
        (tx) => {
          for (const patch of direction === "undo" ? [...patches].reverse() : patches) tx.replay(patch, direction);
          if (selected) tx.select(selected);
        },
        { origin },
        true
      );
    },
    reprojectPage(pageId, mapShape) {
      outside();
      const page = pages.get(pageId);
      if (!page) return;
      const shapes = sortByTier(page.shapes.map(mapShape));
      if (shapes.every((shape, i) => shape === page.shapes[i])) return;
      page.shapes = shapes;
      for (const shape of shapes) index.set(shape.id, { pageId, shape });
      pageSnapshots = null;
      tell("reproject", { pageId });
    },

    bringToFront: (ids) => reorder("Bring to front", ids, "front"),
    sendToBack: (ids) => reorder("Send to back", ids, "back"),
    bringForward: (ids) => reorder("Bring forward", ids, "forward"),
    sendBackward: (ids) => reorder("Send backward", ids, "backward"),

    undo: (pageId) => travel("undo", pageId),
    redo: (pageId) => travel("redo", pageId),
    canUndo: (pageId) => !!history && !readOnly && (gesture ? !!gesture.takeBack : doc.historyState(pageId).canUndo),
    canRedo: (pageId) => !!history && !readOnly && !gesture && doc.historyState(pageId).canRedo,
    historyState: (pageId = activePageId) => history?.getState(pageId) ?? NO_HISTORY,
    clearHistory(pageId) {
      history?.clear(pageId);
      syncHistory();
    },

    getSelection: () => selection,
    select(ids, mode = "replace", options) {
      const wanted = new Set(mode === "replace" ? [] : selection.ids);
      const seen = new Set<ShapeId>();
      for (const id of ids) {
        if (seen.has(id)) continue;
        // (a group goes in or out as one, also when only a part of it was selected)
        const isOut = mode === "toggle" && wanted.has(id);
        for (const member of withGroups([id])) {
          seen.add(member);
          if (isOut) wanted.delete(member);
          else wanted.add(member);
        }
      }
      return setSelection([...wanted], options);
    },
    selectAll: (pageId = activePageId, options) => setSelection(doc.getPageSnapshot(pageId).map((shape) => shape.id), options),
    clearSelection: (options) => setSelection([], options),
    deleteSelection() {
      const shapes = selectedFor("deletable");
      if (!shapes.length) return false;
      batch(() => {
        cancelGesture();
        run("Delete", (tx) => shapes.forEach((shape) => tx.remove(shape.id)), { origin: "user" });
      });
      return true;
    },
    nudgeSelection(dx, dy) {
      const shapes = selectedFor("editable");
      if (gesture || !shapes.length || (!dx && !dy)) return false;
      run(
        "Nudge",
        (tx) => {
          for (const pageId of selection.byPage.keys()) {
            const onPage = shapes.filter((shape) => index.get(shape.id)!.pageId === pageId);
            const size = doc.getPageSize(pageId);
            const bounds = size && unionBounds(onPage.map((shape) => schema.bounds(shape)));
            const op = {
              kind: "translate",
              dx: bounds ? clamp(dx, bounds.x, bounds.x + bounds.width, size.width) : dx,
              dy: bounds ? clamp(dy, bounds.y, bounds.y + bounds.height, size.height) : dy,
            } as const;
            if (op.dx || op.dy) for (const shape of onPage) tx.update(shape.id, (current) => schema.transform(current, op));
          }
        },
        { origin: "user", coalesceKey: `nudge:${shapes.map((shape) => shape.id).join()}` }
      );
      return true;
    },
    locate(id, { select = true, ping = false } = {}) {
      const entry = index.get(id);
      if (!entry) return null;
      const { pageId, shape } = entry;
      const bounds = schema.bounds(shape);
      batch(() => {
        if (select) doc.select([id]);
        if (ping) effects?.ping(id, pageId, ping === true ? undefined : ping);
        emit("locate", { shapeId: id, pageId });
      });
      return { pageId, bounds };
    },

    setTool(id) {
      batch(() => {
        cancelGesture();
        if (id === tool) return;
        tool = id;
        tell("toolChange", id);
      });
    },
    setStyle(next) {
      if (isSame(style, next)) return;
      style = next;
      tell("styleChange", next);
    },
    setTextStyle(changes) {
      const next = mergeTextStyle(textStyle, changes);
      if (isSame(textStyle, next)) return;
      textStyle = next;
      tell("textStyleChange", next);
    },
    setReadOnly(next) {
      if (next === readOnly) return;
      batch(() => {
        readOnly = next;
        if (next) cancelGesture();
        touch();
      });
    },
    get renderConfig() {
      return renderConfig;
    },
    setRenderConfig(config) {
      if (isSame(renderConfig, config)) return;
      renderConfig = config;
      batch(touch);
    },

    beginGesture(next) {
      cancelGesture();
      gesture = next;
      return () => {
        if (gesture === next) gesture = null;
      };
    },
    get hasGesture() {
      return gesture !== null;
    },
    cancelGesture,

    on: channels.on,
    subscribe: (listener) => channels.on("snapshot", listener),
    getSnapshot: () =>
      (snapshot ??= {
        version,
        pages: (pageSnapshots ??= new Map([...pages].map(([pageId, { shapes }]) => [pageId, shapes]))),
        selection,
        tool,
        style,
        textStyle,
        readOnly,
        activePageId,
        history: historyState,
      }),
    subscribeEphemeral: (listener) => channels.on("ephemeral", listener),
    getEphemeralSnapshot: ephemeral.getSnapshot,
    destroy() {
      cancelGesture();
      for (const handle of handles) handle.detach?.();
      channels.clear();
    },
  };

  const initialPages = options.pages ?? [{ id: "main" }];
  for (const { id, size = null } of initialPages) pages.set(id, { size, shapes: NO_SHAPES });
  activePageId = initialPages[0]?.id ?? "";
  const load = createTransaction(source);
  for (const { id, shapes = [] } of initialPages) for (const shape of shapes) load.add(id, shape);
  applyChanges(load.finish());

  // Last, so that a plugin finds a whole document.
  const attach = (handle: PluginHandle<TShape>): PluginHandle<TShape> => {
    history ??= handle.history ?? null;
    effects ??= handle.effects ?? null;
    return handle;
  };
  const handles = [
    ...(options.history ? [attach(options.history.attach(doc))] : []),
    // (see `DocumentPlugin`: its schema may have no `render`)
    ...(options.plugins ?? []).map((plugin) => attach(plugin.attach(doc as unknown as DoodlDocument<TShape>))),
  ];
  syncHistory();

  return doc;
}
