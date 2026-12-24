// @vitest-environment jsdom
/*
 * Saved drawings under random sequences of what a visitor, a second tab and a full or blocked storage can do, with the
 * real hook and store on a page that only holds marks. After each step what is said of the marks must be true, and none
 * may be lost. The sequences are seeded: a failure names its seed and its steps.
 */
import type { AnnotationShape as DrawShape } from "@n-uf/doodl-react";
import { act, createElement as h, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StudioProvider } from "@/components/providers";
import { deleteDrawing, documentKey, DRAWINGS_KEY, OLD_DRAWINGS_KEY, readDrawings, updateDrawing, type Drawing, type DrawingDocument, type PlacedShape } from "@/lib/drawings";
import type { RemovedDrawing } from "./types";
import { REST, useSavedDrawings } from "./use-saved-drawings";

const SEEDS = 120;
const STEPS = 45;

const DOCUMENTS: Record<string, DrawingDocument> = {
  web: { kind: "web" },
  "sample:guide": { kind: "sample", id: "guide" },
  "file:1": { kind: "file", name: "lease.pdf", fingerprint: "1" },
};
const KEYS = Object.keys(DOCUMENTS);
const style = { fill: "#2f6df6", fillOpacity: 1, stroke: "#2f6df6", strokeWidth: 1 };
const mark = (id: string, key: string): PlacedShape => {
  const shape = { id, type: "rect", x: 10, y: 10, width: 20, height: 20, style } as unknown as DrawShape;
  return key === "web" ? { shape } : { shape, page: 1 };
};
const ids = (marks: readonly PlacedShape[]) => marks.map((m) => m.shape.id);
const same = (a: readonly PlacedShape[], b: readonly PlacedShape[]) => ids(a).join() === ids(b).join();
/** An old drawing opens on the web page. */
const placeOf = (d: Drawing) => (d.document ? documentKey(d.document) : "web");

/** What is wrong with the storage of this tab. */
let broken: "full" | "blocked" | null = null;
/** The storage as it is, for the other tab and for the test itself. */
function outside<T>(run: () => T): T {
  const was = broken;
  broken = null;
  try {
    return run();
  } finally {
    broken = was;
  }
}
const storage = () => localStorage;
const stored = () => outside(() => readDrawings(storage).drawings);

// ── the page ─────────────────────────────────────────────────────────────────

let saved: ReturnType<typeof useSavedDrawings>;
const page = {
  shown: "web",
  ready: true,
  marks: {} as Record<string, readonly PlacedShape[]>,
  toast: "",
  draw: (() => {}) as (edit: (marks: readonly PlacedShape[]) => readonly PlacedShape[]) => void,
  choose: (() => {}) as (key: string) => void,
  load: () => {},
};

function Page() {
  const [marks, setMarks] = useState<Record<string, readonly PlacedShape[]>>(() => Object.fromEntries(KEYS.map((key) => [key, []])));
  const [shown, setShown] = useState("web");
  const [pdf, setPdf] = useState("sample:guide");
  const [loaded, setLoaded] = useState(false);
  const now = useRef({ shown, pdf });
  const go = (key: string) => {
    now.current.shown = key;
    setShown(key);
    if (key === "web" || key === now.current.pdf) return;
    now.current.pdf = key;
    setPdf(key);
    setLoaded(false);
  };
  const ready = shown === "web" || loaded;
  saved = useSavedDrawings({
    document: DOCUMENTS[shown]!,
    chosen: () => DOCUMENTS[now.current.shown]!,
    webMarks: marks.web!,
    pdf: DOCUMENTS[pdf]!,
    pdfMarks: marks[pdf]!,
    openKeys: KEYS,
    ready,
    show: (document) => (go(documentKey(document)), true),
    put: (next) => {
      setMarks((m) => ({ ...m, [shown]: next }));
      return [...next];
    },
    settle() {},
    toast: (message) => (page.toast = message),
    dropOffer() {},
  });
  Object.assign(page, {
    shown,
    ready,
    marks,
    draw: (edit: Parameters<typeof page.draw>[0]) => setMarks((m) => ({ ...m, [shown]: edit(m[shown]!) })),
    choose: (key: string) => {
      saved.documentChosen(DOCUMENTS[key]!);
      go(key);
    },
    load: () => setLoaded(true),
  });
  return null;
}

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ── one sequence ─────────────────────────────────────────────────────────────

/** mulberry32 */
function randomOf(seed: number) {
  let a = seed;
  return (below: number) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below);
  };
}

async function run(seed: number): Promise<string[]> {
  const random = randomOf(seed);
  const pick = <T,>(list: readonly T[]): T | undefined => list[random(list.length)];
  const steps: string[] = [];
  const wrong = (what: string) => {
    throw new Error(`seed ${seed}: ${what}\n  ${steps.join("\n  ")}`);
  };

  localStorage.clear();
  localStorage.setItem(OLD_DRAWINGS_KEY, JSON.stringify([{ id: "old", name: "old", shapes: [mark("o", "web").shape], createdAt: 1, updatedAt: 1 }]));
  broken = null;
  const { getItem, setItem } = Storage.prototype;
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
    if (broken === "blocked") throw new DOMException("no", "SecurityError");
    return getItem.call(this, key);
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    if (broken) throw new DOMException("no", broken === "full" ? "QuotaExceededError" : "SecurityError");
    setItem.call(this, key, value);
  });
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(h(StudioProvider, null, h(Page))));

  let count = 0;
  const removed: RemovedDrawing[] = [];
  /** the other tab wrote, and this one has not heard of it */
  let unheard = false;
  /** what the visitor asked for and may not be on the page yet: a drawing, or a document's own marks (`""`) */
  let coming: string | null = null;
  /** changed since the last rest */
  let edited = false;
  /** drawings the other tab changed: what this one shows of them may be only a part of them */
  const grown = new Set<string>();
  /** marks on a page that are stored nowhere, by the document: the visitor has to get them back */
  const need = new Map<string, string>();

  const inOne = (drawings: readonly Drawing[], id: string) => drawings.some((d) => ids(d.shapes).includes(id));
  const isKept = (drawings: readonly Drawing[], marks: readonly PlacedShape[]) =>
    drawings.some((d) => same(d.shapes, marks) || (grown.has(d.id) && ids(marks).every((id) => ids(d.shapes).includes(id))));

  /** What must be true at any time. */
  const check = (rested: boolean) => {
    const drawings = stored();
    const shownMarks = page.marks[page.shown]!;
    const failing = drawings.filter((d) => saved.failingIds.has(d.id));
    const says = (key: string) => saved.unsavedKeys.has(key) || failing.some((d) => placeOf(d) === key);
    for (const key of KEYS) for (const id of ids(page.marks[key]!)) if (!inOne(drawings, id)) need.set(id, key);
    for (const [id, key] of need) {
      if (inOne(drawings, id)) need.delete(id);
      else if (!ids(page.marks[key]!).includes(id) && !says(key)) wrong(`${id} is neither on ${key} nor said to be unsaved there`);
    }
    if (unheard) return;
    if (saved.openDrawingId && !drawings.some((d) => d.id === saved.openDrawingId)) wrong("a drawing is open that is not stored");
    for (const d of failing) if (same(d.shapes, page.marks[placeOf(d)]!)) wrong(`${d.name} is said not to be saved, and is`);
    if (!rested) return;
    for (const key of KEYS) {
      const marks = page.marks[key]!;
      if (marks.length && !isKept(drawings, marks) && !says(key)) wrong(`the marks on ${key} are not saved, and nothing says so`);
    }
    if (saved.kept && !isKept(drawings, shownMarks)) wrong("the page is said to be saved, and is not");
  };

  /** `now`: with no time in between, not even for React. */
  const deleteOne = (d: Drawing) => {
    const gone = saved.removeDrawing(d.id);
    if (!gone) return;
    removed.push(gone);
    // its marks go by the visitor's will, with the last ones, which were written into it first
    if ("record" in gone.deleted) for (const id of ids((gone.deleted.record as Drawing).shapes)) need.delete(id);
  };
  const changeThere = (edit: (marks: readonly PlacedShape[], next: PlacedShape) => readonly PlacedShape[]) => {
    const d = pick(stored().filter((one) => one.document));
    if (!d || broken === "blocked") return;
    const shapes = edit(d.shapes, mark(`t${++count}`, placeOf(d)));
    if (!outside(() => updateDrawing(storage, d.id, { document: d.document!, shapes }, d.updatedAt)).ok) return;
    grown.add(d.id);
    unheard = true;
  };
  const actions: [weight: number, name: string, run: () => unknown][] = [
    [
      8,
      "draw",
      () => {
        if (!page.ready) return;
        const next = mark(`m${++count}`, page.shown);
        edited = true;
        page.draw((marks) => [...marks, next]);
      },
    ],
    [
      3,
      "take back the last mark",
      () => {
        const last = page.marks[page.shown]!.at(-1);
        if (!page.ready || !last) return;
        need.delete(last.shape.id);
        edited = true;
        page.draw((marks) => marks.slice(0, -1));
      },
    ],
    [
      2,
      "clear the page",
      () => {
        if (!page.ready) return;
        for (const id of ids(page.marks[page.shown]!)) need.delete(id);
        edited = true;
        page.draw(() => []);
      },
    ],
    [4, "choose a document",() => ((coming = ""), page.choose(pick(KEYS)!))],
    [3, "the PDF has loaded", () => page.load()],
    [5, "open a drawing", () => saved.openDrawing((coming = pick(stored())?.id ?? "none"))],
    [4, "delete", () => stored().length > 0 && deleteOne(pick(stored())!)],
    [
      3,
      "bring back",
      () => {
        const gone = removed.pop();
        if (gone && saved.bringBack(gone)) coming = gone.id;
      },
    ],
    [
      2,
      "the other tab deletes",
      () => {
        const d = pick(stored());
        if (d && broken !== "blocked" && outside(() => deleteDrawing(storage, d.id)).ok) unheard = true;
      },
    ],
    [1, "the other tab draws", () => changeThere((marks, next) => [...marks, next])],
    [1, "the other tab takes a mark back", () => changeThere((marks) => marks.slice(0, -1))],
    [1, "the other tab replaces the marks", () => changeThere((_, next) => [next])],
    [2, "the storage is full, or has room again", () => (broken = broken ? null : "full")],
    // (for the other tab too, so nothing happens there that this one cannot look up)
    [1, "the storage is blocked, or works again", () => !unheard && (broken = broken ? null : "blocked")],
  ];
  const total = actions.reduce((sum, [weight]) => sum + weight, 0);
  const next = () => {
    let at = random(total);
    return actions.find(([weight]) => (at -= weight) < 0)!;
  };
  const hear = async () => {
    unheard = false;
    await act(async () => void window.dispatchEvent(new StorageEvent("storage", { key: DRAWINGS_KEY })));
  };

  /** A drawing is open and takes what is on the page (not when both tabs changed it: the page keeps its marks, unsaved). */
  const canUndo = () => {
    const open = saved.openDrawingId;
    return !!open && !broken && !unheard && (!coming || coming === open) && inStore(open) && !(grown.has(open) && edited);
  };
  const inStore = (id: string) => stored().some((d) => d.id === id);

  for (let i = 0; i < STEPS; i++) {
    const kind = random(10);
    if (kind < 2) {
      steps.push("Save");
      page.toast = "";
      const before = JSON.stringify(stored());
      const failing = saved.failingIds.size > 0; // maybe on another document, which is tried again with this one
      const { canSave } = saved;
      await act(async () => void saved.save());
      const marks = page.marks[page.shown]!;
      const did = page.toast !== "" || JSON.stringify(stored()) !== before;
      // (an edit that waits for its rest is written by the press too, and what the other tab did may only be found out now)
      if (canSave && !did) wrong("Save could be pressed, and did nothing and said nothing");
      if (!canSave && did && !edited && !unheard && !failing) wrong(`Save could not be pressed, and would have done something: ${page.toast}`);
      if (marks.length &&!/^Not saved: /.test(page.toast) && !(saved.kept && isKept(stored(), marks))) wrong("the marks are not saved after Save, and it did not say why");
      if (/^Not saved: no room/.test(page.toast) && broken !== "full") wrong("Save said that there is no room, and there is");
    } else if (kind === 2 && canUndo()) {
      const quick = random(2) === 0;
      steps.push(`delete the open one and bring it back${quick ? " at once" : ""}`);
      const id = saved.openDrawingId!;
      const undo = () => saved.bringBack(removed.pop()!);
      const remove = () => deleteOne(stored().find((d) => d.id === id)!);
      if (quick) await act(async () => void (remove(), undo()));
      else {
        await act(async () => void remove());
        await act(async () => void undo());
      }
      await act(async () => page.load());
      await wait(5);
      const back = stored().find((d) => d.id === id);
      if (saved.openDrawingId !== id || !back || !same(back.shapes, page.marks[page.shown]!)) wrong("Undo did not bring the drawing back onto the page");
    } else {
      const [, name, go] = next();
      steps.push(name);
      await act(async () => void go());
    }
    check(false);
    if (random(3) === 0) {
      await wait(5);
      if (page.ready) coming = null;
      check(false);
    }
    if (unheard && random(2) === 0) await hear();
    if (random(3) === 0) {
      steps.push("rest");
      await wait(5);
      await wait(REST);
      edited = false;
      check(true);
    }
  }

  // in the end each document gives back what is stored nowhere
  steps.push("the end");
  broken = null;
  await hear();
  for (const key of KEYS) {
    await act(async () => page.choose(key));
    await act(async () => page.load());
    await wait(5);
    await wait(REST);
    check(true);
    const drawings = stored();
    for (const [id, on] of need) if (on === key && !inOne(drawings, id) && !ids(page.marks[key]!).includes(id)) wrong(`${id} is lost`);
  }
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  return steps;
}

it(`${SEEDS} sequences of ${STEPS} steps: nothing is lost, and what is said of the marks is true`, async () => {
  const done = new Set<string>();
  for (let seed = 1; seed <= SEEDS; seed++) for (const step of await run(seed)) done.add(step);
  expect(done.size).toBeGreaterThanOrEqual(19); // each kind of step came up
}, 60_000);
