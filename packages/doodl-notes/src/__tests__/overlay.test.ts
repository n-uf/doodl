/** The whole overlay on a page in jsdom: a note from the stroke to the saved file, notes in closed sections, and what an add-on hears and shows live. */
import { writeFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { AddonHost, DraftComment, LocalEphemeral, PeerEphemeral } from "../addons";
import { parseNotes, serializeNotes } from "../notes";
import type { Note } from "../notes";
import { mount } from "../overlay";
import type { NotesOverlay } from "../overlay";
import { saveNotes } from "../storage";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
let overlay: NotesOverlay;
afterEach(() => {
  overlay?.unmount();
  page.close();
});

const FAQ = `<main id="faq" data-box="0 0 600 900">
  <details id="one" open data-box="0 0 600 240"><summary id="q1" data-box="0 0 600 40">First question here</summary><p id="a1" data-box="0 40 600 200">The first answer</p></details>
  <details id="two" data-box="0 240 600 40"><summary id="q2" data-box="0 240 600 40">Second question here</summary><p id="a2" data-box="0 280 600 100">The second answer</p></details>
</main><div id="custom" data-box="0 500 600 40"><div data-box="0 540 600 0" style="overflow:hidden"><p id="c" data-box="0 540 600 100">In a widget</p></div></div>`;

const root = (): ShadowRoot => overlay.host.shadowRoot!;
const query = <T extends HTMLElement>(selector: string): T | null => root().querySelector<T>(selector);
const canvas = (): HTMLElement => query("canvas.draw")!;
const notes = (): Note[] => overlay.getDocument().notes;

function start(html = FAQ): AddonHost {
  page = openPage(html);
  let host!: AddonHost;
  overlay = mount({ addons: [{ name: "test", setup: (given) => void (host = given) }] });
  return host;
}
/** Draw a rect with the Box tool. The note's box is open then. */
function drawBox(from: readonly [number, number], to: readonly [number, number]): Note {
  if (!overlay.adding) overlay.startDrawing();
  query(`.tool[aria-label*="Box"]`)!.click();
  page.drag(canvas, [from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], to]);
  return notes().at(-1)!;
}
function type(field: HTMLTextAreaElement, text: string): void {
  field.value = text;
  field.dispatchEvent(new page.win.Event("input", { bubbles: true }));
}

describe("the document it is put on", () => {
  it("is the page's own, also when that is given, and no other window's", () => {
    page = openPage("<iframe></iframe>");
    const other = page.get<HTMLIFrameElement>("iframe").contentDocument!;
    expect(() => mount({ document: other })).toThrow(/current window/);
    expect(() => mount({ document: page.doc.implementation.createHTMLDocument() })).toThrow(/current window/);
    expect(page.doc.querySelector("doodl-notes")).toBeNull();
    overlay = mount({ document: page.doc });
    expect(overlay.host.ownerDocument).toBe(page.doc);
    expect(overlay.host.isConnected).toBe(true);
  });
});

describe("a note, drawn", () => {
  it("is made at the release, on the element under it, with the words there, and its box is open", () => {
    start();
    const note = drawBox([-2 + 40, 60], [220, 70]);
    expect(note).toMatchObject({ kind: "drawing", mode: "document", target: { element: { tag: "p" }, box: { x: 0, y: 40, width: 600, height: 200 } } });
    expect(note).not.toHaveProperty("endTarget");
    expect(note.shapes).toMatchObject([{ type: "rect", x: 38, y: 20, width: 182, height: 10 }]);
    expect(overlay.state).toBe("commenting");
    expect(query("form.comment")).not.toBeNull();
  });

  it("over several blocks has two ends, which go through a file and a link's reader", () => {
    start();
    // (Three quarters of it are on the first answer: under the 80 % that would make that its anchor.)
    const note = drawBox([20, 150], [400, 270]);
    expect([note.target.box, note.endTarget?.box]).toEqual([
      { x: 0, y: 40, width: 600, height: 200 },
      { x: 0, y: 240, width: 600, height: 40 },
    ]);
    expect(note.endTarget!.element).toMatchObject({ tag: "summary" });
    const [read] = parseNotes(serializeNotes(overlay.getDocument())).notes;
    expect(read).toEqual(JSON.parse(JSON.stringify(note)));
  });

  it("moved to one block it has one end again, as one step", async () => {
    start();
    expect(drawBox([20, 150], [400, 270])).toHaveProperty("endTarget");
    await page.settle();
    // (By the inside of its frame: the note's box is still open.)
    page.drag(canvas, [[200, 200], [300, 360], [400, 700]]);
    expect(notes()).toHaveLength(1);
    expect(notes()[0]).not.toHaveProperty("endTarget");
    expect(notes()[0]!.shapes).toMatchObject([{ width: 380, height: 120 }]);
  });

  it("Escape leaves the session after a press that drew nothing; after a line of one move it closes the note's box first", () => {
    start();
    const escape = (): void => void page.doc.body.dispatchEvent(new page.win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, composed: true }));
    overlay.startDrawing();
    page.drag(canvas, [[300, 100]]);
    expect([overlay.state, notes().length]).toEqual(["drawing", 0]);
    escape();
    expect([overlay.state, query("canvas.draw")]).toEqual(["idle", null]);
    overlay.startDrawing();
    page.drag(canvas, [[300, 100], [380, 140]]);
    expect([overlay.state, notes().length]).toEqual(["commenting", 1]);
    escape();
    expect([overlay.state, notes().length]).toEqual(["drawing", 1]);
    escape();
    expect([overlay.state, query("canvas.draw")]).toEqual(["idle", null]);
  });

  it("a finger's tap on empty page closes the note's box: the note stays, and the next mark can be drawn", () => {
    start();
    drawBox([40, 60], [220, 120]);
    expect(overlay.state).toBe("commenting");
    type(query<HTMLTextAreaElement>(".comment textarea")!, "first");
    const at = { bubbles: true, cancelable: true, composed: true, clientX: 500, clientY: 700 };
    for (const type of ["pointerdown", "pointerup"]) canvas().dispatchEvent(new page.win.PointerEvent(type, { ...at, pointerId: 5, pointerType: "touch", isPrimary: true }));
    for (const type of ["mousemove", "mousedown", "mouseup"]) canvas().dispatchEvent(new page.win.MouseEvent(type, at));
    expect([overlay.state, query(".comment")]).toEqual(["drawing", null]);
    expect(notes().map(({ comment }) => comment)).toEqual(["first"]);
    page.drag(canvas, [[300, 100], [350, 130], [400, 160]]);
    expect([overlay.state, notes().length]).toEqual(["commenting", 2]);
  });
});

describe("notes in something closed", () => {
  it("the button opens the section and the note", async () => {
    start();
    page.get<HTMLDetailsElement>("#two").open = true;
    drawBox([20, 300], [200, 340]);
    overlay.stopDrawing();
    page.get<HTMLDetailsElement>("#two").open = false;
    await page.settle();
    expect(query(".inside")!.textContent).toBe("1 note inside");
    query(".inside")!.click();
    await page.settle(100);
    expect(page.get<HTMLDetailsElement>("#two").open).toBe(true);
    expect(query(".inside")).toBeNull();
    expect(overlay.state).toBe("viewing");
    expect(query(".card .name")!.textContent).toBe("Note 1");
    expect(query(".card .head .muted")).toBeNull();
  });

  it("in a widget of the page's own: the list and the note's box say that it is hidden", async () => {
    start();
    page.get("#custom > div").dataset.box = "0 540 600 100";
    drawBox([20, 560], [200, 600]);
    overlay.stopDrawing();
    page.get("#custom > div").dataset.box = "0 540 600 0";
    page.get("#custom").classList.add("shut");
    await page.settle();
    query(".inside")!.click();
    await page.settle(100);
    expect(query(".list .row .muted")!.textContent).toBe("Hidden in current page state");
    expect(query(".card .head .muted")!.textContent).toBe("Hidden now");
    // It is shown again by the page: the word goes, and the mark is there.
    page.get("#custom > div").dataset.box = "0 540 600 100";
    page.get("#custom").classList.remove("shut");
    await page.settle();
    expect([query(".list .row .muted"), query(".card .head .muted"), query(".inside")]).toEqual([null, null, null]);
  });
});

describe("live, for an add-on", () => {
  it("a stroke is told relative to the block it began on, and what is told can be shown as it is", () => {
    const host = start();
    const heard: LocalEphemeral[] = [];
    host.onEphemeral((entry) => heard.push(entry));
    page.scrollTo(0, 30);
    drawBox([38, 60], [218, 90]);
    expect(heard.map(({ phase }) => phase)).toEqual(["start", "move", "move", "commit"]);
    const last = heard.at(-1)!;
    expect(last).toMatchObject({ kind: "draw", tool: "rect", color: "#e5484d", noteIds: [], cursor: { x: 218, y: 80 }, shapes: [{ x: 38, y: 50, width: 180, height: 30 }] });
    expect(page.doc.querySelector(last.anchor.selector)).toBe(page.get("#a1"));

    host.setPeerEphemeral("cy", { ...last, label: "Cy" });
    const peer = query(".peers .peer")!;
    expect(peer.querySelector("canvas")!.style.transform).toBe("translate(34px,56px)");
    // The rect tool's pointer, by its hotspot (8, 8).
    expect(peer.querySelector<HTMLElement>(".pointer")!.style.transform).toBe("translate(210px,82px)");
    expect([peer.querySelector("span")!.textContent, peer.querySelectorAll("svg path").length]).toEqual(["Cy", 3]);
    expect(notes()).toHaveLength(1);
  });

  it("a mark that someone moves is faint where it was, and nothing of it is saved or undone", async () => {
    const host = start();
    const { id } = drawBox([38, 60], [218, 90]);
    overlay.stopDrawing();
    await page.settle();
    const entry: PeerEphemeral = {
      kind: "transform",
      tool: "select",
      color: "#30a46c",
      noteIds: [id],
      anchor: { selector: "#a1", width: 300, height: 200 },
      shapes: [{ id: "s", type: "rect", x: 10, y: 10, width: 50, height: 20, style: { stroke: "#30a46c", strokeWidth: 3 } } as never],
    };
    const before = JSON.stringify(notes());
    host.setPeerEphemeral("cy", entry);
    expect(query(".faint")!.dataset.noteId).toBe(id);
    // (Their paragraph is half as wide: the mark is twice as large here.)
    expect(query(".peer canvas")!.style.width).toBe("116px");
    host.setPeerEphemeral("cy", null);
    expect(query(".faint")).toBeNull();
    await page.settle(200);
    expect(query(".peers")).toBeNull();
    expect(JSON.stringify(notes())).toBe(before);
  });

  it("what does not read, or is on nothing that can be seen here, is not drawn", () => {
    const host = start();
    const shape = { id: "s", type: "rect", x: 1, y: 1, width: 9, height: 9, style: { stroke: "#000" } };
    const entry = { kind: "draw", tool: "rect", color: "#30a46c", noteIds: [], anchor: { selector: "#a1", width: 600, height: 200 }, shapes: [shape] };
    const shown = (given: unknown): boolean => {
      host.setPeerEphemeral("cy", given as PeerEphemeral);
      const peer = query(".peer:not(.gone)");
      return peer !== null && !peer.hidden;
    };
    expect(shown(entry)).toBe(true);
    expect(shown({ ...entry, anchor: { ...entry.anchor, selector: "#a2" } })).toBe(false);
    expect(shown({ ...entry, anchor: { ...entry.anchor, selector: "][" } })).toBe(false);
    expect(shown({ ...entry, shapes: [{ ...shape, width: "wide" }] })).toBe(false);
    expect(shown("nonsense")).toBe(false);
  });

  it("typing is told as it goes, and that it ended after the text is saved", async () => {
    const host = start();
    const heard: (DraftComment | null | string)[] = [];
    host.onDraftComment((draft) => heard.push(draft));
    host.onNotes(({ put }) => heard.push(...put.map(({ comment }) => `saved: ${comment}`)));
    const { id } = drawBox([38, 60], [218, 90]);
    const field = query<HTMLTextAreaElement>("form.comment textarea")!;
    heard.length = 0;
    type(field, "m");
    type(field, "ma");
    type(field, "make");
    expect(heard).toEqual([{ noteId: id, text: "m" }]);
    await page.settle(130);
    expect(heard).toEqual([{ noteId: id, text: "m" }, { noteId: id, text: "make" }]);
    overlay.stopDrawing();
    expect(heard.slice(2)).toEqual(["saved: make", null]);
  });

  it("what someone else types is at the note's pin, and in its box when that is open", async () => {
    const host = start();
    const { id } = drawBox([38, 60], [218, 90]);
    overlay.stopDrawing();
    await page.settle();
    host.setPeerDraftComment("cy", { noteId: id, text: "bigger", author: "Cy", color: "#30a46c" });
    expect(query(".draft")!.textContent).toBe("Cy: bigger");
    query(".badge")!.click();
    expect([query(".draft"), query(".card .peer-draft.on")!.textContent]).toEqual([null, "Cybigger"]);
    host.setPeerDraftComment("cy", { noteId: id, text: "bigger, please" });
    expect(query(".card .peer-draft.on")!.textContent).toBe("Someonebigger, please");
    host.setPeerDraftComment("cy", null);
    expect([query(".draft"), query(".peer-draft.on")]).toEqual([null, null]);
    expect(notes()[0]!.comment).toBe("");
  });

  it("what someone types stays on the page it was typed on, also where the next page has a note of the same id", async () => {
    const host = start();
    const { id } = drawBox([38, 60], [218, 90]);
    overlay.stopDrawing();
    await page.settle();
    saveNotes("/other", overlay.getDocument());
    host.setPeerDraftComment("cy", { noteId: id, text: "bigger", author: "Cy", color: "#30a46c" });
    expect(query(".draft")!.textContent).toBe("Cy: bigger");
    page.win.history.pushState({}, "", "/other");
    page.win.dispatchEvent(new page.win.PopStateEvent("popstate"));
    await page.settle();
    expect(notes().map((note) => note.id)).toEqual([id]);
    expect(query(".badge")).not.toBeNull();
    expect([query(".draft"), query(".typing")]).toEqual([null, null]);
  });

  it("the pointer of a tool is the core's drawing of it, with where it points", () => {
    const host = start();
    const { viewBox, hotspot, svg } = host.getCursorDescriptor("rect");
    expect([viewBox, hotspot]).toEqual([24, [8, 8]]);
    expect(svg("#30a46c")).toContain('fill="#30a46c"');
    expect(host.getCursorDescriptor("highlight").svg()).not.toBe(host.getCursorDescriptor("select").svg());
    for (const odd of ["", "constructor", "nope"]) expect(host.getCursorDescriptor(odd)).toBe(host.getCursorDescriptor("select"));
  });

  it("says what the person has before them, and puts a section as someone else has it", async () => {
    const host = start();
    page.get<HTMLDetailsElement>("#two").open = true;
    drawBox([20, 300], [200, 340]);
    overlay.stopDrawing();
    page.get<HTMLDetailsElement>("#two").open = false;
    await page.settle();
    page.scrollTo(0, 100);
    const state = host.getViewportState();
    expect(state).toMatchObject({ width: 1000, height: 800, scrollX: 0, scrollY: 100, hidden: [notes()[0]!.id] });
    expect(state.disclosures).toEqual([{ selector: "#one", open: true }, { selector: "#two", open: false }]);
    expect(host.applySafeDisclosure("#two", true)).toBe(true);
    expect(page.get<HTMLDetailsElement>("#two").open).toBe(true);
    for (const selector of ["#q1", "#none", "details", "]["]) expect(host.applySafeDisclosure(selector, true), selector).toBe(false);
  });

  it("an add-on that is taken off takes with it what it showed, and is not heard any more", () => {
    page = openPage(FAQ);
    let host!: AddonHost;
    overlay = mount();
    const off = overlay.use({ name: "late", setup: (given) => void (host = given) });
    const entry: PeerEphemeral = { kind: "draw", tool: "rect", color: "#30a46c", noteIds: [], anchor: { selector: "#a1", width: 600, height: 200 }, shapes: [], cursor: { x: 5, y: 5 } };
    host.setPeerEphemeral("cy", entry);
    expect(query(".peer:not(.gone)")).not.toBeNull();
    off();
    expect(query(".peer:not(.gone)")).toBeNull();
    host.setPeerEphemeral("cy", entry);
    expect(query(".peer:not(.gone)")).toBeNull();
    expect(host.applySafeDisclosure("#two", true)).toBe(false);
  });
});

describe("doodl-notes.js, as it ships", () => {
  it("runs from its script tag: a note is drawn, and a closed section says that it has one", async () => {
    // (The file as `pnpm build` makes it, with its second minifying pass.)
    const { measure } = await import(pathToFileURL(join(__dirname, "..", "..", "scripts", "size-check.mjs")).href);
    const { embed } = (await measure()) as { embed: { code: string } };
    page = openPage(FAQ);
    const dir = mkdtempSync(join(tmpdir(), "doodl-notes-js-"));
    try {
      const file = join(dir, "doodl-notes.cjs");
      writeFileSync(file, embed.code);
      await import(pathToFileURL(file).href);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    overlay = page.win.doodlNotes!;
    expect(overlay.host.isConnected).toBe(true);
    page.get<HTMLDetailsElement>("#two").open = true;
    const note = drawBox([20, 300], [200, 340]);
    expect(note.target.element).toMatchObject({ tag: "p" });
    overlay.stopDrawing();
    page.get<HTMLDetailsElement>("#two").open = false;
    await page.settle();
    expect(query(".inside")!.textContent).toBe("1 note inside");
  }, 120_000);
});
