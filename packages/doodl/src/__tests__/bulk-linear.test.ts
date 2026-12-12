// @vitest-environment jsdom
/**
 * A change of many marks at once costs about as much per mark in a large drawing as in a small one. doodl-react
 * syncs its list with `setShapes` at every render, and files hold thousands of marks: a search of the page for each
 * mark (as `Staging.find` did) took 8 seconds for 8,000 of them.
 *
 * Work is counted, not timed, so a slow or busy machine changes nothing: four times the marks may take four times the
 * steps, here up to six. A step of a quadratic path shows as sixteen.
 */

import { describe, expect, test, vi } from "vitest";
import { DocumentCore } from "../document/document-core";
import type { DrawShape } from "../shapes";
import { make, useRig } from "./facade-parity/harness";

useRig();

const SMALL = 2000;
const LARGE = 4 * SMALL;
const LINEAR = 6;

const rects = (n: number, tag = "a", dx = 0): DrawShape[] =>
  Array.from(
    { length: n },
    (_, i) =>
      ({ id: `${tag}${i}`, type: "rect", x: (i % 80) * 5 + dx, y: i % 300, width: 4, height: 4, style: {} }) as never
  );

/** The same order every run, with no mark near its old place. */
const shuffled = <T>(list: readonly T[]): T[] => {
  const step = 1237; // prime, and no divisor of the sizes used
  return list.map((_, i) => list[(i * step) % list.length]!);
};

describe("the document: reads of a mark's id", () => {
  let reads = 0;
  /** Marks that count the reads of their id. They carry the page already, so the document stores these very objects. */
  const counted = (list: DrawShape[]): DrawShape[] =>
    list.map((shape) => {
      const { id } = shape;
      return Object.defineProperty({ ...shape, pageId: "main" }, "id", {
        enumerable: true,
        get: () => {
          reads++;
          return id;
        },
      });
    });

  const load = (n: number): DocumentCore => {
    const doc = new DocumentCore();
    doc.setPageShapes("main", counted(rects(n)));
    return doc;
  };
  const removeAll = (doc: DocumentCore, ids: readonly string[]): void =>
    void doc.transact("Delete", (tx) => ids.forEach((id) => tx.remove(id, "main")), { trackAll: true });
  const idsOf = (n: number): string[] => rects(n).map((s) => s.id);

  const cases: Record<string, (n: number) => () => void> = {
    "a first sync": (n) => {
      const doc = new DocumentCore();
      const list = counted(rects(n));
      return () => doc.setPageShapes("main", list);
    },
    "a sync of the same marks": (n) => {
      const doc = load(n);
      const list = counted(rects(n));
      return () => doc.setPageShapes("main", list);
    },
    "a sync that moves every mark": (n) => {
      const doc = load(n);
      const list = counted(rects(n, "a", 1));
      return () => doc.setPageShapes("main", list);
    },
    "a sync that replaces every mark": (n) => {
      const doc = load(n);
      const list = counted(rects(n, "b"));
      return () => doc.setPageShapes("main", list);
    },
    "a sync with every second mark gone, the rest in another order": (n) => {
      const doc = load(n);
      const list = shuffled(counted(rects(n)).filter((_, i) => i % 2));
      return () => doc.setPageShapes("main", list);
    },
    "a removal of every mark": (n) => {
      const doc = load(n);
      return () => removeAll(doc, idsOf(n));
    },
    "a removal of every mark, in no order": (n) => {
      const doc = load(n);
      return () => removeAll(doc, shuffled(idsOf(n)));
    },
    "its undo": (n) => {
      const doc = load(n);
      removeAll(doc, shuffled(idsOf(n)));
      return () => expect(doc.undo()).toBe(true);
    },
    "its redo": (n) => {
      const doc = load(n);
      removeAll(doc, shuffled(idsOf(n)));
      doc.undo();
      return () => expect(doc.redo()).toBe(true);
    },
  };

  test.each(Object.entries(cases))("%s", (_name, prepare) => {
    const cost = (n: number): number => {
      const run = prepare(n);
      reads = 0;
      run();
      return reads;
    };
    const small = cost(SMALL);
    expect(small).toBeGreaterThan(0);
    expect(cost(LARGE) / small).toBeLessThan(LINEAR);
  });
});

describe("createDoodl: marks looked at by a search of a list", () => {
  /** Marks (or ids) the array searches visit during `run`. */
  const searched = (run: () => void): number => {
    let steps = 0;
    const proto = Array.prototype as unknown as Record<string, (...args: never[]) => unknown>;
    for (const name of ["find", "findIndex", "some", "every"]) {
      const real = proto[name]!;
      vi.spyOn(proto, name).mockImplementation(function (this: unknown[], test: never, self: never) {
        const counting = (...args: unknown[]): unknown => {
          steps++;
          return (test as (...a: unknown[]) => unknown).apply(self, args);
        };
        return real.call(this as never, counting as never);
      });
    }
    const place = proto.indexOf!;
    for (const name of ["includes", "indexOf"]) {
      const real = proto[name]!;
      vi.spyOn(proto, name).mockImplementation(function (this: unknown[], ...args: never[]) {
        const at = place.apply(this as never, args) as number;
        steps += at < 0 ? this.length : at + 1;
        return real.apply(this as never, args);
      });
    }
    run();
    vi.restoreAllMocks();
    return steps;
  };

  type D = ReturnType<typeof make>["doodl"];
  const restyle = (doodl: D, n: number): void =>
    doodl.updateShapes(rects(n).map(({ id }) => ({ id, updates: { style: { stroke: "#0c0" } } as never })));
  const cases: Record<string, [prepare: (doodl: D, n: number) => void, run: (doodl: D, n: number) => void]> = {
    setShapes: [() => {}, (d, n) => d.setShapes(rects(n))],
    "setShapes with other marks": [(d, n) => d.setShapes(rects(n)), (d, n) => d.setShapes(rects(n, "b"))],
    setState: [() => {}, (d, n) => d.setState({ shapes: rects(n) } as never)],
    importJSON: [() => {}, (d, n) => void d.importJSON(JSON.stringify({ shapes: rects(n) }))],
    "updateShapes of all": [(d, n) => d.setShapes(rects(n)), restyle],
    "its undo": [(d, n) => (d.setShapes(rects(n)), restyle(d, n)), (d) => void d.undo()],
    selectAll: [(d, n) => d.setShapes(rects(n)), (d) => d.selectAll()],
    "deleteSelected of all": [(d, n) => (d.setShapes(rects(n)), d.selectAll()), (d) => d.deleteSelected()],
    "the undo of a delete, which selects all again": [
      (d, n) => (d.setShapes(rects(n)), d.selectAll(), d.deleteSelected()),
      (d) => void d.undo(),
    ],
  };

  test.each(Object.entries(cases))("%s", (_name, [prepare, run]) => {
    const perMark = (n: number): number => {
      const { doodl } = make();
      prepare(doodl, n);
      return searched(() => run(doodl, n)) / n;
    };
    // (a path that searches nothing has no ratio: what counts is that a mark costs a few looks at most, at any size)
    expect(perMark(SMALL)).toBeLessThan(40);
    expect(perMark(LARGE)).toBeLessThan(40);
  });
});
