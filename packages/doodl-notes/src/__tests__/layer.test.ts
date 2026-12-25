/** The notes on the page: what is hidden with the section it is in, the "notes inside" button, and drawings held at two ends. */
import { createRect } from "@n-uf/doodl/shapes";
import type { RectShape } from "@n-uf/doodl/shapes";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTarget, spanEnds } from "../anchor";
import { createNotesLayer } from "../layer";
import type { NoteState, NotesLayer } from "../layer";
import type { Note } from "../notes";
import { spanBox } from "../project";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
let layer: NotesLayer;
let root: ShadowRoot;
let states: ReadonlyMap<string, NoteState>;
const onInside = vi.fn();
afterEach(() => {
  layer?.destroy();
  page.close();
  onInside.mockClear();
});

function mountLayer(): void {
  const host = page.doc.createElement("doodl-notes");
  page.doc.documentElement.append(host);
  root = host.attachShadow({ mode: "open" });
  states = new Map();
  layer = createNotesLayer(page.doc, root, host, (next) => (states = next), undefined, undefined, undefined, undefined, onInside);
}
/** A drawing on `anchor`: a rect in px from its top left corner. */
function noteOn(id: string, anchor: string, [x, y, width, height]: readonly [number, number, number, number], end?: string): Note {
  const target = (selector: string) => createTarget({ x: 0, y: 0, width: 1, height: 1 }, { document: page.doc, element: page.get(selector) });
  return {
    id,
    kind: "drawing",
    comment: id,
    createdAt: "2026-12-24T10:00:00.000Z",
    viewport: { width: 1000, height: 800, dpr: 1, scrollY: 0 },
    mode: "document",
    target: target(anchor),
    ...(end ? { endTarget: target(end) } : {}),
    shapes: [createRect({ id: "s", x, y, width, height, style: { fill: "none", stroke: "#e5484d", strokeWidth: 3 } })],
  };
}
const show = async (...notes: Note[]): Promise<void> => {
  layer.setNotes(notes);
  await page.settle();
};
const elementOf = (id: string): HTMLElement => root.querySelector<HTMLElement>(`[data-note-id="${id}"]`)!;
const pills = (): string[] => [...root.querySelectorAll(".inside")].map((pill) => pill.textContent!);
const box = (id: string) => {
  const [mark] = layer.marks(id) ?? [];
  if (!mark) return undefined;
  const { x, y, width, height } = mark as RectShape;
  return [x, y, width, height].map((n) => Math.round(n * 100) / 100);
};

const FAQ = `<main id="faq" data-box="0 0 600 900">
  <details id="one" open data-box="0 0 600 240"><summary id="q1" data-box="0 0 600 40">First question</summary><p id="a1" data-box="0 40 600 200">First answer</p></details>
  <details id="two" data-box="0 240 600 40"><summary id="q2" data-box="0 240 600 40">Second question</summary><p id="a2" data-box="0 280 600 100">Second answer</p></details>
  <section id="after" data-box="0 280 600 100">Not a part of it</section></main>`;

describe("a note in something closed", () => {
  it("is not drawn over what is there now, and a button on the summary says how many are inside", async () => {
    page = openPage(FAQ);
    mountLayer();
    page.get<HTMLDetailsElement>("#two").open = true;
    const notes = [noteOn("open", "#a1", [10, 10, 100, 40]), noteOn("in", "#a2", [10, 10, 100, 40]), noteOn("in2", "#a2", [200, 10, 100, 40])];
    await show(...notes);
    expect([pills(), box("in"), states.size]).toEqual([[], [10, 290, 100, 40], 0]);

    page.get<HTMLDetailsElement>("#two").open = false;
    await page.settle();
    expect(elementOf("in").hidden).toBe(true);
    expect(elementOf("open").hidden).toBe(false);
    expect(pills()).toEqual(["2 notes inside"]);
    expect([...states]).toEqual([["in", "hidden"], ["in2", "hidden"]]);
    expect([layer.hidden("in"), layer.hidden("open"), layer.marks("in")]).toEqual([true, false, undefined]);
    // On the summary: its right end, half over its top edge.
    const pill = root.querySelector<HTMLElement>(".inside")!;
    expect([pill.style.left, pill.style.top]).toEqual(["502px", "230px"]);
    // What a note's box is put beside while the note cannot be seen.
    expect(layer.box("in")).toMatchObject({ x: 502, y: 230 });
    pill.click();
    expect(onInside).toHaveBeenCalledWith(["in", "in2"]);

    page.get<HTMLDetailsElement>("#two").open = true;
    await page.settle();
    expect([pills(), elementOf("in").hidden, states.size]).toEqual([[], false, 0]);
  });

  it("one note is one, and each closed section has its own button", async () => {
    page = openPage(FAQ);
    mountLayer();
    await show(noteOn("a", "#a1", [10, 10, 100, 40]), noteOn("b", "#a2", [10, 10, 100, 40]));
    page.get<HTMLDetailsElement>("#one").open = false;
    await page.settle();
    expect(pills()).toEqual(["1 note inside", "1 note inside"]);
    await show();
    expect(pills()).toEqual([]);
  });

  it("an accordion made with a wrapper that has no height: seen when the transition ends, with no change but of style", async () => {
    page = openPage(`<div id="item" data-box="0 0 400 140"><button data-box="0 0 400 40">Q</button><div id="answer" data-box="0 40 400 100" style="overflow:hidden"><p id="p" data-box="0 40 400 100">An answer</p></div></div>
      <div id="next" data-box="0 40 400 40">The next one</div>`);
    mountLayer();
    await show(noteOn("n", "#p", [10, 10, 100, 40]));
    expect(elementOf("n").hidden).toBe(false);
    page.box("#item", "0 0 400 40");
    page.box("#answer", "0 40 400 0");
    page.get("#answer").dispatchEvent(new page.win.Event("transitionend", { bubbles: true }));
    await page.settle(320);
    expect([elementOf("n").hidden, pills()]).toEqual([true, ["1 note inside"]]);
    expect(root.querySelector<HTMLElement>(".inside")!.style.top).toBe("2px");
  });

  it("the section itself is the anchor: a mark on what was in it goes with it", async () => {
    page = openPage(FAQ);
    mountLayer();
    await show(noteOn("low", "#one", [10, 100, 100, 40]), noteOn("title", "#one", [10, 5, 100, 25]));
    page.get<HTMLDetailsElement>("#one").open = false;
    page.box("#one", "0 0 600 40");
    await page.settle();
    expect([elementOf("low").hidden, elementOf("title").hidden, pills()]).toEqual([true, false, ["1 note inside"]]);
  });

  it("nothing stands for a note in a page-wide wrapper or a dialog that is not there, but the list is told", async () => {
    page = openPage(`<div id="app" data-box="0 0 1000 3000"><div id="dialog" data-box="0 0 400 300" style="display:none"><p id="p" data-box="0 0 400 100">Text in the dialog</p></div></div>`);
    page.get("#dialog").style.display = "";
    mountLayer();
    const note = noteOn("n", "#p", [10, 10, 100, 40]);
    page.get("#dialog").style.display = "none";
    await show(note);
    expect([elementOf("n").hidden, pills(), states.get("n")]).toEqual([true, [], "hidden"]);
  });

  it("a mark drawn loosely around a control that cuts its own content is seen", async () => {
    page = openPage(`<div data-box="0 0 800 400"><button id="b" data-box="300 180 40 20" style="overflow:hidden">Go</button></div>`);
    mountLayer();
    await show(noteOn("n", "#b", [-80, -60, 200, 140]));
    expect([elementOf("n").hidden, box("n")]).toEqual([false, [220, 120, 200, 140]]);
  });
});

describe("reveal", () => {
  it("opens the sections around the note, places it, and shows it", async () => {
    page = openPage(FAQ);
    mountLayer();
    await show(noteOn("in", "#a2", [10, 10, 100, 40]));
    expect(layer.hidden("in")).toBe(true);
    expect(await layer.reveal("in")).toBe(true);
    expect(page.get<HTMLDetailsElement>("#two").open).toBe(true);
    expect([layer.hidden("in"), elementOf("in").hidden, box("in"), pills()]).toEqual([false, false, [10, 290, 100, 40], []]);
  });

  it("cannot open a widget of the page's own: it says so, and brings it into view", async () => {
    page = openPage(`<div id="item" data-box="0 0 400 40"><div data-box="0 40 400 0" style="overflow:hidden"><p id="p" data-box="0 40 400 100">An answer</p></div></div>`);
    mountLayer();
    await show(noteOn("n", "#p", [10, 10, 100, 40]));
    expect(await layer.reveal("n")).toBe(true);
    expect(layer.hidden("n")).toBe(true);
    expect(page.win.Element.prototype.scrollIntoView).toHaveBeenCalledOnce();
    expect(vi.mocked(page.win.Element.prototype.scrollIntoView).mock.contexts[0]).toBe(page.get("#item"));
  });
});

describe("spanBox", () => {
  const start = { x: 0, y: 0, width: 600, height: 40 };
  const end = { x: 0, y: 280, width: 600, height: 40 };
  const marks = { x: 10, y: 10, width: 300, height: 290 }; // its lower right corner is 20 px into the last block

  it("is what was drawn while nothing has moved", () => {
    expect(spanBox(marks, { was: start, now: start }, { was: end, now: end })).toEqual(marks);
  });

  it("follows the last block down and up, and both blocks when they are wider", () => {
    expect(spanBox(marks, { was: start, now: start }, { was: end, now: { ...end, y: 480 } })).toEqual({ ...marks, height: 490 });
    expect(spanBox(marks, { was: start, now: start }, { was: end, now: { ...end, y: 80 } })).toEqual({ ...marks, height: 90 });
    const wide = (at: typeof start) => ({ ...at, width: 1200 });
    expect(spanBox(marks, { was: start, now: wide(start) }, { was: end, now: wide(end) })).toEqual({ x: 20, y: 10, width: 600, height: 290 });
  });

  it("keeps to the nearer edge of a block that grows", () => {
    const low = { ...marks, height: 305 }; // 35 px into the last block: by its lower edge
    expect(spanBox(low, { was: start, now: start }, { was: end, now: { ...end, height: 240 } })!.height).toBe(505);
    expect(spanBox(marks, { was: start, now: start }, { was: end, now: { ...end, height: 240 } })!.height).toBe(290);
  });

  it("is none when the blocks have changed their order", () => {
    expect(spanBox(marks, { was: end, now: end }, { was: { ...end, y: 600 }, now: start })).toBeUndefined();
  });
});

describe("a drawing over several blocks", () => {
  it("has the first and the last block as its ends, and one on a single block has none", () => {
    page = openPage(FAQ);
    const ends = (x: number, y: number, width: number, height: number) => spanEnds({ x, y, width, height }, page.get("#faq"), { document: page.doc })?.map((element) => element.id);
    expect(ends(10, 10, 300, 320)).toEqual(["q1", "after"]);
    expect(ends(10, 60, 300, 200)).toEqual(["a1", "q2"]);
    expect(ends(10, 60, 300, 100)).toBeUndefined();
  });

  it("words in a line are not blocks", () => {
    page = openPage(`<p id="p" data-box="0 0 600 20"><a id="x" data-box="0 0 100 20">One</a><a id="y" data-box="200 0 100 20">Two</a></p>`);
    expect(spanEnds({ x: 0, y: 0, width: 300, height: 20 }, page.get("#p"), { document: page.doc })).toBeUndefined();
  });

  it("grows and shrinks with what is between its ends, its stroke as wide as ever", async () => {
    page = openPage(FAQ);
    mountLayer();
    await show(noteOn("n", "#q1", [10, 10, 300, 250], "#q2"));
    expect(box("n")).toEqual([10, 10, 300, 250]);
    // The first answer closes: what is below comes up by 200.
    page.box("#two", "0 40 600 40");
    page.box("#q2", "0 40 600 40");
    layer.refresh();
    await page.settle();
    expect(box("n")).toEqual([10, 10, 300, 50]);
    expect(layer.marks("n")![0]!.style.strokeWidth).toBe(3);
    expect(elementOf("n").querySelector("canvas")!.style.height).toBe("58px");
    page.box("#q2", "0 540 600 40");
    layer.refresh();
    await page.settle();
    expect(box("n")).toEqual([10, 10, 300, 550]);
  });

  it("ends at the summary of the section its last block is in, while that is closed", async () => {
    page = openPage(FAQ);
    mountLayer();
    page.get<HTMLDetailsElement>("#two").open = true;
    await show(noteOn("n", "#q1", [10, 10, 300, 340], "#a2"));
    expect(box("n")).toEqual([10, 10, 300, 340]);
    page.get<HTMLDetailsElement>("#two").open = false;
    await page.settle();
    expect([box("n"), pills()]).toEqual([[10, 10, 300, 270], []]);
  });

  it("is placed by its first block alone when the last one is gone, as a note without a second target is", async () => {
    page = openPage(FAQ);
    mountLayer();
    const both = noteOn("n", "#q1", [10, 10, 300, 250], "#q2");
    const { endTarget: _end, ...first } = both;
    page.get("#two").remove();
    await show(both, { ...first, id: "old" });
    expect([box("n"), box("old")]).toEqual([[10, 10, 300, 250], [10, 10, 300, 250]]);
    expect(states.size).toBe(0);
  });
});

describe("what others do with a note", () => {
  it("shows what they type at its pin, and draws faint what they have in hand", async () => {
    page = openPage(FAQ);
    mountLayer();
    await show(noteOn("n", "#q1", [10, 10, 100, 20]), noteOn("m", "#a1", [10, 10, 100, 20]));
    layer.setDrafts(new Map([["n", { text: "make this <b>big</b>", author: "Cy", color: "#30a46c" }]]));
    expect(elementOf("n").querySelector(".draft")!.textContent).toBe("Cy: make this <b>big</b>");
    expect([...root.querySelectorAll(".typing")].map((badge) => badge.textContent)).toEqual(["1"]);
    layer.setDrafts(new Map());
    expect(root.querySelectorAll(".draft, .typing")).toHaveLength(0);
    layer.fade(new Set(["m"]));
    expect([...root.querySelectorAll<HTMLElement>(".faint")].map((element) => element.dataset.noteId)).toEqual(["m"]);
  });
});
