/** What the kernel's tests share: a shape type of their own, so no built-in shape is needed, and a small history. */
import * as fc from "fast-check";
import type {
  BaseShape,
  DoodlDocument,
  DocumentOptions,
  DocumentTransaction,
  HistoryController,
  HistoryPlugin,
  HistorySnapshot,
  ModelSchema,
  ShapeBehavior,
  ShapeBehaviorValue,
  ShapeDef,
  ShapeId,
  ShapePatch,
} from "../../contracts";
import { extendBehavior, resolveBehavior } from "../behavior";
import { defineShape } from "../define";
import { createDocument } from "../document";
import { createSchema } from "../schema";

export interface BoxShape extends BaseShape<"box"> {
  readonly x: number;
  readonly y: number;
}
export type BoxDocument = DoodlDocument<BoxShape>;

/** A square of 10 by 10. */
export const boxShape: ShapeDef<"box", BoxShape> = defineShape<"box", BoxShape>({
  type: "box",
  getOBB: ({ x, y }) => ({ cx: x + 5, cy: y + 5, width: 10, height: 10, rotation: 0 }),
  getAABB: ({ x, y }) => ({ x, y, width: 10, height: 10 }),
  hitTest: ({ x, y }, point, tolerance) => ({
    hit: point.x >= x - tolerance && point.x <= x + 10 + tolerance && point.y >= y - tolerance && point.y <= y + 10 + tolerance,
  }),
  applyTransform: (shape, op) => (op.kind === "translate" ? { ...shape, x: shape.x + op.dx, y: shape.y + op.dy } : shape),
  render: (ctx, shape) => ctx.fillText(shape.id, shape.x, shape.y),
  validate: (raw): raw is BoxShape => typeof (raw as BoxShape).x === "number",
});

export const schema = createSchema([boxShape]);

export const box = (id: ShapeId, fields: Partial<BoxShape> = {}): BoxShape => ({ id, type: "box", style: {}, x: 0, y: 0, ...fields });

export const createBoxes = (options: Partial<DocumentOptions<BoxShape>> = {}): BoxDocument => createDocument({ schema, ...options });

export const idsOn = (doc: BoxDocument, pageId = "main"): ShapeId[] => doc.getPageSnapshot(pageId).map((shape) => shape.id);

/** Every transaction the document tells of, as it goes on. */
export function recordChanges(doc: BoxDocument): DocumentTransaction<BoxShape>[] {
  const transactions: DocumentTransaction<BoxShape>[] = [];
  doc.on("change", (transaction) => transactions.push(transaction as DocumentTransaction<BoxShape>));
  return transactions;
}

export const isTracked = (shape: BaseShape): boolean => resolveBehavior(shape.behavior).tracked;

/** What undo answers for: the tracked shapes of each page by paint tier, in their order. */
export function trackedState(doc: BoxDocument): Record<string, BoxShape[]> {
  const state: Record<string, BoxShape[]> = {};
  for (const pageId of doc.pageIds) {
    for (const shape of doc.getPageSnapshot(pageId)) {
      if (isTracked(shape)) (state[`${pageId}/${resolveBehavior(shape.behavior).zOrder}`] ??= []).push(shape);
    }
  }
  return state;
}

/** A plain undo of one stack: enough to see how a document and a history talk. */
export function createTestHistory(): HistoryPlugin & { readonly recorded: DocumentTransaction[] } {
  const recorded: DocumentTransaction[] = [];
  return {
    name: "history",
    recorded,
    attach<TShape extends BaseShape>(doc: DoodlDocument<TShape, ModelSchema<TShape>>) {
      interface Step {
        readonly transaction: DocumentTransaction<TShape>;
        readonly patches: ShapePatch<TShape>[];
      }
      const undone: Step[] = [];
      const done: Step[] = [];
      let state: HistorySnapshot | null = null;
      const move = (from: Step[], to: Step[], direction: "undo" | "redo"): boolean => {
        const step = from.pop();
        if (!step) return false;
        to.push(step);
        state = null;
        const { selectionBefore, selectionAfter } = step.transaction;
        doc.applyPatches(step.patches, direction, { selection: direction === "undo" ? selectionBefore : selectionAfter });
        return true;
      };
      const history: HistoryController<TShape> = {
        record(transaction) {
          recorded.push(transaction as unknown as DocumentTransaction);
          done.push({ transaction, patches: [...transaction.patches] });
          undone.length = 0;
          state = null;
        },
        undo: () => move(done, undone, "undo"),
        redo: () => move(undone, done, "redo"),
        getState: () =>
          (state ??= {
            canUndo: done.length > 0,
            canRedo: undone.length > 0,
            undoLabel: done.at(-1)?.transaction.label ?? null,
            redoLabel: undone.at(-1)?.transaction.label ?? null,
            undoPageIds: done.at(-1)?.transaction.pageIds ?? [],
            redoPageIds: undone.at(-1)?.transaction.pageIds ?? [],
          }),
        amend(id, commit) {
          const step = done.find(({ transaction }) => transaction.id === id);
          if (!step) return false;
          step.patches.push(...commit());
          return true;
        },
        clear() {
          done.length = undone.length = 0;
          state = null;
        },
      };
      return { history };
    },
  };
}

// =============================================================================
// RANDOM EDITS
// =============================================================================

export const PAGES = ["p1", "p2"] as const;

/** Tracked, in a tier of its own. */
const LOW: ShapeBehavior = extendBehavior("interactive", { zOrder: 60 });
/** In the tier of the interactive shapes, and not tracked: it lies between them. */
const BETWEEN: ShapeBehavior = extendBehavior("interactive", { tracked: false });

const anyNumber = fc.nat();
const anyPage = fc.constantFrom(...PAGES);

/** One change. Numbers choose among the shapes there are when it runs. */
export type Edit =
  | { readonly kind: "add"; readonly pageId: string; readonly behavior: ShapeBehaviorValue | undefined; readonly groupId: string | undefined }
  | { readonly kind: "update" | "remove" | "retier" | "again" | "travel"; readonly pick: number }
  | { readonly kind: "reorder"; readonly pick: number; readonly other: number; readonly above: number | null }
  | { readonly kind: "front" | "back" | "forward" | "backward"; readonly picks: readonly number[] };

const anyEdit = (behaviors: readonly (ShapeBehaviorValue | undefined)[], groups: readonly (string | undefined)[]): fc.Arbitrary<Edit> =>
  fc.oneof(
    { weight: 4, arbitrary: fc.record({ kind: fc.constant("add" as const), pageId: anyPage, behavior: fc.constantFrom(...behaviors), groupId: fc.constantFrom(...groups) }) },
    { weight: 5, arbitrary: fc.record({ kind: fc.constantFrom("update" as const, "remove" as const, "retier" as const, "again" as const, "travel" as const), pick: anyNumber }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("reorder" as const), pick: anyNumber, other: anyNumber, above: fc.option(anyNumber) }) },
    { weight: 5, arbitrary: fc.record({ kind: fc.constantFrom("front" as const, "back" as const, "forward" as const, "backward" as const), picks: fc.array(anyNumber, { minLength: 1, maxLength: 3 }) }) }
  );

export const anyTrackedEdit = anyEdit([undefined, "interactive", LOW], [undefined, undefined, "g1", "g2"]);
export const anyUntrackedEdit = anyEdit(["backdrop", "staged", "transient", BETWEEN], [undefined]);

let made = 0;

/** Makes `edits`: those of one inner list in one transaction. It touches only shapes of its own `family`. */
export function runEdits(doc: BoxDocument, family: "tracked" | "untracked", edits: readonly Edit[]): void {
  const own = (): BoxShape[] => PAGES.flatMap((pageId) => doc.getPageSnapshot(pageId)).filter((shape) => shape.id.startsWith(family));
  const choose = (pick: number): BoxShape | undefined => own()[pick % Math.max(own().length, 1)];
  const inOneTransaction = edits.length > 1;
  const steps = (): void => {
    for (const edit of edits) {
      if (edit.kind === "add") {
        const { pageId, behavior, groupId } = edit;
        const shape = box(`${family}-${++made}`, { x: made, ...(behavior && { behavior }), ...(groupId && { groupId }) });
        doc.transact("Add", (tx) => tx.add(pageId, shape));
      } else if ("picks" in edit) {
        const ids = edit.picks.flatMap((pick) => choose(pick)?.id ?? []);
        const command = ({ front: "bringToFront", back: "sendToBack", forward: "bringForward", backward: "sendBackward" } as const)[edit.kind];
        doc[command](ids);
      } else {
        const shape = choose(edit.pick);
        if (!shape) continue;
        const { id } = shape;
        doc.transact(edit.kind, (tx) => {
          const now = tx.get(id);
          if (!now) return;
          const pageId = doc.getPageOf(id)!;
          if (edit.kind === "reorder") tx.reorder([id, choose(edit.other)!.id], edit.above === null ? null : choose(edit.above)!.id);
          else if (edit.kind === "update") tx.update(id, { x: ++made });
          else if (edit.kind === "retier") {
            const tiers = family === "tracked" ? [undefined, LOW] : (["staged", "transient", BETWEEN] as const);
            tx.update(id, { behavior: tiers[edit.pick % tiers.length] });
          } else {
            tx.remove(id);
            if (edit.kind === "again") tx.add(pageId, now);
            if (edit.kind === "travel") tx.add(PAGES[edit.pick % 2]!, { ...now, y: ++made });
          }
        });
      }
    }
  };
  if (inOneTransaction) doc.transact("Several", steps);
  else steps();
}
