// @vitest-environment jsdom
// The studio's controller with its real provider, storage, canvas and page layers; only react-pdf is left out.
import { DoodlCanvas, PageAnnotationLayer, type AnnotationShape as DrawShape } from "@n-uf/doodl-react";
import { pdfPageId } from "@n-uf/doodl-react-pdf";
import { act, createElement as h, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioProvider, useStudio } from "@/components/providers";
import { DRAWINGS_KEY, OLD_DRAWINGS_KEY } from "@/lib/drawings";
import type { RemovedDrawing } from "./types";
import { REST } from "./use-saved-drawings";
import { useStudioController } from "./use-studio";

interface StoredDrawing {
  id: string;
  name: string;
  document?: unknown;
  shapes: { page?: number; shape: DrawShape }[];
}

const PAGES = 3;

const style = { fill: "#2f6df6", fillOpacity: 1, stroke: "#2f6df6", strokeWidth: 1 };
const rect = (id: string) => ({ id, type: "rect", x: 10, y: 10, width: 20, height: 20, style }) as unknown as DrawShape;
/** As the first studio stored it. */
const old = (id: string, shapes: DrawShape[]) => ({ id, name: id, shapes, createdAt: 1, updatedAt: 1 });
const record = (id: string) => ({ ...old(id, []), version: 2, document: { kind: "web" }, shapes: [{ shape: rect(`in ${id}`) }] });

const stored = (): StoredDrawing[] => JSON.parse(localStorage.getItem(DRAWINGS_KEY) ?? '{"drawings":[]}').drawings;
/** The marks of a stored drawing as "page:id". */
const marksOf = (name: string) => stored().find((d) => d.name === name)?.shapes.map((m) => `${m.page ?? "-"}:${m.shape.id}`);

let store: ReturnType<typeof useStudio>;
let studio: ReturnType<typeof useStudioController>;
let root: Root | null = null;

function Store() {
  store = useStudio();
  return null;
}

function Studio() {
  studio = useStudioController();
  const { internal } = studio;
  return h(
    "div",
    { ref: internal.cardRef },
    h(
      "div",
      { id: "memo" },
      // as memo-doc.tsx has it
      h(DoodlCanvas, { ref: internal.doodlRef, doc: internal.memoDoc, width: 500, height: 500, usePool: false, textTouch: true, keyboard: { commands: ["escape"] } }),
    ),
    h(
      "div",
      { id: "pdf", key: internal.pdfFileKey },
      studio.api.pdf.pageCount > 0 &&
        Array.from({ length: PAGES }, (_, i) => i + 1).map((n) =>
          h(PageAnnotationLayer<DrawShape>, { key: n, doc: internal.pdfDoc, pageId: pdfPageId(n), pageWidth: 600, pageHeight: 800, scale: 1 }),
        ),
    ),
  );
}

const wait = (ms: number) =>
  act(async () => void (await (vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(ms) : new Promise((done) => setTimeout(done, ms)))));
/** Runs something as the visitor would, and what follows from it at once. */
async function step(run: () => unknown) {
  await act(async () => {
    await run();
  });
  await wait(5);
}
/** `step`, and the marks written as after a rest (leaving the page writes them at once). */
async function go(run: () => unknown) {
  await step(run);
  await act(async () => void window.dispatchEvent(new Event("pagehide")));
}
/** A load of the page. */
async function start() {
  root?.unmount();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await go(() => root!.render(h(StrictMode, null, h(StudioProvider, null, h(Store), h(Studio)))));
}
/** react-pdf has read the file. */
const loadPdf = () => go(() => studio.internal.onPdfLoad(PAGES));
async function openPdf(id: string) {
  await go(() => studio.api.openPdf(id));
  await loadPdf();
}
/** The visitor chooses a file in the picker. */
const choose = (name: string, content: string) => go(() => studio.internal.onFile(new File([content], name, { type: "application/pdf" })));
async function openFile(name: string, content: string) {
  await choose(name, content);
  await loadPdf();
}
const canvas = () => studio.internal.memoDoc;
/** A mark the visitor adds. */
const add = (id: string, page?: number) => {
  const doc = page === undefined ? studio.internal.memoDoc : studio.internal.pdfDoc;
  doc.transact("Add", (tx) => tx.add(page === undefined ? "main" : pdfPageId(page), rect(id)), { origin: "user" });
};
const draw = (id: string, page?: number) => go(() => add(id, page));
const pointer = (type: string, x: number, y: number, on: EventTarget = document.querySelector("#memo canvas")!) =>
  step(() => {
    const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: "mouse", isPrimary: true };
    on.dispatchEvent(new PointerEvent(type, { ...init, button: 0, buttons: type === "pointerup" ? 0 : 1 }));
  });
/** Opens the text editor on the document shown and types; the text is not committed. */
async function type(text: string) {
  const surface = studio.api.doc === "pdf" ? "#pdf" : "#memo";
  await step(() => studio.api.setTool("text"));
  const page = document.querySelector(`${surface} canvas`)!;
  await pointer("pointerdown", 50, 50, page);
  await pointer("pointerup", 50, 50, page);
  const editor = document.querySelector<HTMLElement>(`${surface} [contenteditable]`)!;
  await step(() => {
    editor.textContent = text;
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const save = (name: string) => go(() => studio.api.saveDrawing(name));
const idOf = (name: string) => stored().find((d) => d.name === name)!.id;
const open = (name: string) => go(() => studio.api.openDrawing(idOf(name)));
const onPage = () => studio.api.entries.map((e) => `${e.page ?? "-"}:${e.shape.id}`);
/** Another tab writes the store. */
const elsewhere = (drawings: unknown[]) =>
  go(() => {
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings }));
    window.dispatchEvent(new StorageEvent("storage", { key: DRAWINGS_KEY }));
  });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const context: unknown = new Proxy({}, { get: (_, name) => (name === "measureText" ? () => ({ width: 10 }) : () => context), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as null);
  // jsdom has neither of these
  Object.assign(HTMLElement.prototype, { setPointerCapture() {}, releasePointerCapture() {}, scrollIntoView() {} });
  Object.defineProperty(HTMLElement.prototype, "innerText", {
    configurable: true,
    get(this: HTMLElement) {
      return this.textContent;
    },
  });
  localStorage.clear();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("opening a saved drawing", () => {
  it("after a reload: its marks come back, and an edit adds to them", async () => {
    await start();
    await draw("a");
    await draw("b");
    await save("A");
    await start();
    expect(onPage()).toEqual([]);
    await open("A");
    expect(onPage()).toEqual(["-:a", "-:b"]);
    expect(studio.api.toastMessage).toBeNull(); // the list shows it
    await draw("c");
    expect(marksOf("A")).toEqual(["-:a", "-:b", "-:c"]);
  });

  it("writes nothing by itself", async () => {
    await start();
    await draw("a");
    await save("A");
    const before = localStorage.getItem(DRAWINGS_KEY);
    await start();
    await open("A");
    expect(studio.api.openDrawingId).toBe(idOf("A"));
    expect(localStorage.getItem(DRAWINGS_KEY)).toBe(before);
  });

  it("on a PDF: waits until it has loaded, then puts each mark on its page", async () => {
    await start();
    await openPdf("review");
    await draw("one", 1);
    await draw("three", 3);
    await save("R");
    expect(stored()[0]).toMatchObject({ version: 2, document: { kind: "sample", id: "review" } });
    await start();
    await open("R");
    expect(studio.api.activePdfId).toBe("review");
    expect(onPage()).toEqual([]);
    await loadPdf();
    expect(onPage()).toEqual(["1:one", "3:three"]);
    expect(studio.internal.pdfDoc.getPageSnapshot(pdfPageId(3)).map((s) => s.id)).toEqual(["three"]);
    await draw("two", 2);
    expect(marksOf("R")).toEqual(["1:one", "2:two", "3:three"]);
  });

  it("leaving before the PDF has loaded gives it up", async () => {
    await start();
    await openPdf("review");
    await draw("one", 1);
    await save("R");
    await start();
    await open("R");
    await go(() => studio.api.openDoc("memo"));
    await go(() => studio.api.openPdf("review"));
    await loadPdf();
    expect(onPage()).toEqual([]);
    expect(studio.api.openDrawingId).toBeNull();
  });

  it("on the visitor's own PDF: asks for the file, goes on asking after another one, and knows it by its content", async () => {
    await start();
    await openFile("lease.pdf", "%PDF lease");
    await draw("l", 2);
    await save("L");
    expect(localStorage.getItem(DRAWINGS_KEY)).not.toContain("%PDF");
    await start();
    await go(() => expect(studio.api.openDrawing(idOf("L"))).toBe("needs-file"));
    expect(studio.api.toastMessage).toBe("Open “lease.pdf” to see this drawing");
    const before = localStorage.getItem(DRAWINGS_KEY);
    await choose("lease.pdf", "%PDF another");
    expect(studio.api.toastMessage).toBe("That is not the “lease.pdf” this drawing was made on");
    expect([studio.api.doc, studio.api.pdfDocs.some((d) => d.own), localStorage.getItem(DRAWINGS_KEY)]).toEqual(["memo", false, before]); // it is not opened
    await openFile("renamed.pdf", "%PDF lease");
    expect(onPage()).toEqual(["2:l"]);
  });

  it("on the visitor's own PDF: “Open PDF…” takes any file again", async () => {
    await start();
    await openFile("lease.pdf", "%PDF lease");
    await draw("l", 2);
    await save("L");
    await start();
    await go(() => studio.api.openDrawing(idOf("L")));
    await go(() => studio.api.pdf.openPicker());
    await openFile("other.pdf", "%PDF another");
    expect([studio.api.docName, onPage(), studio.api.openDrawingId]).toEqual(["other.pdf", [], null]);
  });

  it("a file that is read slowly does not replace the one chosen after it", async () => {
    await start();
    let finish = () => {};
    const slow = new File(["%PDF slow"], "slow.pdf", { type: "application/pdf" });
    slow.slice = () => ({ arrayBuffer: () => new Promise<ArrayBuffer>((done) => (finish = () => done(new ArrayBuffer(1)))) }) as Blob;
    await step(() => void studio.internal.onFile(slow));
    await openFile("quick.pdf", "%PDF quick");
    await step(() => finish());
    expect(studio.api.docName).toBe("quick.pdf");
    expect(studio.api.pdfDocs.map((d) => d.name)).not.toContain("slow.pdf");
  });

  it("a text still being typed belongs to the marks that were there, on either surface", async () => {
    await start();
    for (const page of [undefined, 1]) {
      if (page) await openPdf("guide");
      const mark = `${page ?? "-"}:b`;
      await draw("b", page);
      await save(`B${page}`);
      await save(`A${page}`);
      await type("typed");
      await step(() => studio.api.openDrawing(idOf(`B${page}`)));
      await wait(150); // the editor commits by itself 100 ms after it lost the focus
      await go(() => {});
      expect(marksOf(`A${page}`)).toHaveLength(2);
      expect(marksOf(`B${page}`)).toEqual([mark]);
      expect(onPage()).toEqual([mark]);
      await step(() => studio.api.setTool("select"));
    }
  });

  it("nothing stays selected, and a polygon under way is dropped", async () => {
    await start();
    await draw("a");
    await save("A");
    await start();
    await draw("mine");
    await go(() => canvas().select(["mine"]));
    await go(() => studio.api.setTool("polygon"));
    await go(() => canvas().clearHistory());
    await pointer("pointerdown", 100, 100);
    await pointer("pointerup", 100, 100);
    expect(canvas().canUndo()).toBe(true); // the last point of the polygon under way
    await open("A");
    expect(canvas().getSelection().ids).toEqual([]);
    expect(canvas().canUndo()).toBe(false);
    expect(studio.api.tool).toBe("polygon");
  });

  it("the undo history of what was on the page does not reach into the drawing", async () => {
    await start();
    for (const page of [undefined, 1]) {
      const name = `on page ${page}`;
      if (page) await openPdf("guide");
      await draw("a", page);
      await save(name);
      await save(`${name}, second`);
      await draw("b", page);
      expect(studio.api.canUndo).toBe(true);
      await open(name);
      expect(studio.api.canUndo).toBe(false);
      await go(() => studio.api.undo());
      expect(onPage()).toEqual([`${page ?? "-"}:a`]);
      expect(marksOf(name)).toEqual([`${page ?? "-"}:a`]);
    }
  });
});

describe("edits go only into the open drawing", () => {
  it("a second PDF's marks stay out of the first PDF's drawing", async () => {
    await start();
    await openPdf("guide");
    await draw("g", 1);
    await save("G");
    await openPdf("review");
    await draw("r", 1);
    expect(marksOf("G")).toEqual(["1:g"]);
  });

  it("each document has its own, and going from one to the other goes on with it", async () => {
    await start();
    await draw("a");
    await save("A");
    await openPdf("guide");
    expect(studio.api.openDrawingId).toBeNull();
    await draw("g", 1);
    await save("G");
    await open("A");
    expect(studio.api.openDrawingId).toBe(idOf("A"));
    await draw("b");
    await open("G");
    expect(studio.api.openDrawingId).toBe(idOf("G"));
    await loadPdf();
    await draw("h", 2);
    expect([marksOf("A"), marksOf("G")]).toEqual([["-:a", "-:b"], ["1:g", "2:h"]]);
  });

  it("choosing the document itself closes its drawing, and its next marks are its own", async () => {
    await start();
    await draw("a");
    await save("A");
    await go(() => studio.api.openDoc("memo"));
    expect([onPage(), studio.api.openDrawingId, studio.api.canUndo]).toEqual([[], null, false]);
    await draw("b");
    await openPdf("guide");
    await draw("g", 1);
    await save("G");
    await go(() => studio.api.openDoc("memo"));
    expect(onPage()).toEqual(["-:b"]);
    await go(() => studio.api.openPdf("guide"));
    await loadPdf();
    expect([onPage(), studio.api.openDrawingId]).toEqual([[], null]);
    expect([marksOf("A"), marksOf("G")]).toEqual([["-:a"], ["1:g"]]);
  });

  it("not after coming back to a drawing another tab has changed meanwhile", async () => {
    await start();
    await openPdf("guide");
    await draw("a", 1);
    await save("A");
    await openFile("lease.pdf", "%PDF lease");
    await elsewhere(stored().map((d) => ({ ...d, shapes: [{ page: 1, shape: rect("theirs") }], updatedAt: Date.now() + 1000 })));
    await go(() => studio.api.closePdf(studio.api.activePdfId)); // the guide comes back with it
    await loadPdf();
    expect([onPage(), studio.api.openDrawingId, studio.api.unsaved]).toEqual([["1:a"], null, true]);
    await draw("b", 1);
    expect(marksOf("A")).toEqual(["1:theirs"]);
  });

  it("a PDF that was closed and opened again comes back empty, and does not empty its drawing", async () => {
    await start();
    await openFile("lease.pdf", "%PDF lease");
    await draw("l", 1);
    await save("L");
    await go(() => studio.api.closePdf(studio.api.activePdfId));
    await openFile("lease.pdf", "%PDF lease");
    expect([onPage(), studio.api.openDrawingId]).toEqual([[], null]);
    await draw("new", 1);
    expect(marksOf("L")).toEqual(["1:l"]);
  });

  it("saving under a new name leaves the first drawing as it was", async () => {
    await start();
    await draw("a");
    await save("A");
    await step(() => add("b"));
    await save("B"); // `b` was drawn while A was open
    await draw("c");
    expect([marksOf("A"), marksOf("B")]).toEqual([["-:a", "-:b"], ["-:a", "-:b", "-:c"]]);
  });

  it("changing from one drawing to another on one document leaves both as they are", async () => {
    await start();
    await draw("a");
    await save("A");
    await draw("b");
    await save("B");
    await open("A");
    await open("B");
    await open("A");
    expect([marksOf("A"), marksOf("B")]).toEqual([["-:a", "-:b"], ["-:a", "-:b"]]);
    await go(() => studio.api.remove("b"));
    expect([marksOf("A"), marksOf("B")]).toEqual([["-:a"], ["-:a", "-:b"]]);
  });

  it("Clear on a PDF is saved for every page", async () => {
    await start();
    await openPdf("guide");
    await draw("a", 1);
    await draw("b", 2);
    await save("G");
    await go(() => studio.api.clear());
    expect(marksOf("G")).toEqual([]);
  });
});

describe("two things done before React has drawn the first", () => {
  /** Runs them in one go: `act` draws only when it ends. */
  const atOnce = async (run: () => unknown) => {
    await act(async () => void (await run()));
    await wait(REST);
  };
  /** G (1:g) is open on the guide and R (1:r) on the review; the guide is shown. */
  async function twoPdfs() {
    await start();
    await openPdf("review");
    await draw("r", 1);
    await save("R");
    await openPdf("guide");
    await draw("g", 1);
    await save("G");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  }
  const both = () => [marksOf("G"), marksOf("R")];

  it("to another PDF and back: both keep their marks", async () => {
    await twoPdfs();
    await atOnce(() => {
      studio.api.openPdf("review");
      studio.api.openPdf("guide");
    });
    expect([onPage(), both()]).toEqual([["1:g"], [["1:g"], ["1:r"]]]);
    await go(() => studio.api.openPdf("review"));
    expect([onPage(), both()]).toEqual([["1:r"], [["1:g"], ["1:r"]]]);
  });

  it("a PDF chosen, and then “the PDF”: it is the one chosen, not the one before", async () => {
    await twoPdfs();
    await atOnce(() => {
      studio.api.openPdf("review");
      studio.api.openDoc("pdf");
    });
    await loadPdf();
    await wait(REST);
    expect([studio.api.activePdfId, studio.api.openDrawingId, onPage()]).toEqual(["review", null, []]);
    expect(both()).toEqual([["1:g"], ["1:r"]]);
  });

  it("a file opened and another closed: the list has the one and not the other", async () => {
    await start();
    await openFile("x.pdf", "%PDF x");
    const x = studio.api.activePdfId;
    await atOnce(async () => {
      await studio.internal.onFile(new File(["%PDF y"], "y.pdf", { type: "application/pdf" }));
      studio.api.closePdf(x);
    });
    expect(studio.api.docName).toBe("y.pdf");
    expect(studio.api.pdfDocs.filter((d) => d.own).map((d) => d.name)).toEqual(["y.pdf"]);
  });

  it("a drawing about to be put on a document that is left: it goes nowhere", async () => {
    await twoPdfs();
    await save("G2");
    await go(() => add("h", 1)); // G2 is 1:g 1:h
    await act(async () => void studio.api.openDrawing(idOf("G")));
    await atOnce(async () => {
      studio.api.openPdf("review");
      await vi.advanceTimersByTimeAsync(5);
    });
    expect([onPage(), both(), marksOf("G2")]).toEqual([["1:r"], [["1:g"], ["1:r"]], ["1:g", "1:h"]]);
  });

  it("a drawing renamed, and its document left with an edit not written yet: the edit is in it, and it stays open there", async () => {
    await start();
    await draw("a");
    await save("A");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await step(() => add("b"));
    await atOnce(() => {
      studio.api.renameDrawing(idOf("A"), "New name");
      studio.api.openPdf("guide");
    });
    expect([marksOf("New name"), studio.api.unsavedKeys.size]).toEqual([["-:a", "-:b"], 0]);
  });

  it("a mark being drawn on a page of the PDF just left goes nowhere", async () => {
    await twoPdfs();
    await step(() => studio.api.setTool("rect"));
    const page = document.querySelector("#pdf canvas")!;
    await pointer("pointerdown", 100, 100, page);
    await pointer("pointermove", 160, 160, page);
    expect(studio.internal.pdfDoc.hasGesture).toBe(true);
    await atOnce(() => void studio.api.openPdf("review"));
    await pointer("pointerup", 160, 160, page);
    await wait(REST);
    expect([onPage(), both()]).toEqual([["1:r"], [["1:g"], ["1:r"]]]);
  });
});

describe("when edits are written", () => {
  const writes = () => vi.mocked(Storage.prototype.setItem).mock.calls.length;
  async function withDrawing() {
    await start();
    await draw("a");
    await save("A");
    await go(() => studio.api.setTool("select"));
    await go(() => canvas().select(["a"])); // a drag moves what is selected
    vi.spyOn(Storage.prototype, "setItem");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // the rest is counted, not waited for
  }
  const escape = () => step(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  const placeOf = (name: string) => (stored().find((d) => d.name === name)!.shapes[0]!.shape as unknown as { x: number }).x;

  it("not while a drag is under way, also when it pauses: when it has ended", async () => {
    await withDrawing();
    await pointer("pointerdown", 20, 20);
    for (const x of [40, 60, 80]) await pointer("pointermove", x, 20);
    await wait(REST);
    expect(studio.api.entries[0]!.shape).toMatchObject({ x: 10 }); // the drag is a preview of the canvas
    expect(writes()).toBe(0);
    await pointer("pointerup", 100, 20);
    await wait(REST);
    expect([writes(), placeOf("A")]).toEqual([1, 90]);
  });

  it("not at all for a drag that Escape takes back, at once or after a pause", async () => {
    await withDrawing();
    for (const pause of [0, REST]) {
      await pointer("pointerdown", 20, 20);
      await pointer("pointermove", 100, 20);
      await wait(pause);
      await escape();
      await pointer("pointerup", 100, 20);
      await wait(REST);
      expect([placeOf("A"), writes()]).toEqual([10, 0]);
    }
  });

  /** A is open on the web page and G on the guide, and a drag of A's mark is under way while the guide is shown. */
  async function dragOverTheChange() {
    await withDrawing();
    await openPdf("guide");
    await draw("g", 1);
    await save("G");
    await open("A");
    await go(() => canvas().select(["a"])); // showing the PDF let go of it
    await pointer("pointerdown", 20, 20);
    await pointer("pointermove", 60, 20);
    await step(() => studio.api.openDrawing(idOf("G")));
  }

  it("on the document now shown, while a pointer is still down from the one before", async () => {
    await dragOverTheChange();
    await step(() => add("h", 1));
    await wait(REST);
    expect(marksOf("G")).toEqual(["1:g", "1:h"]);
  });

  it("on the document before, for a drag that ends after another one is shown", async () => {
    await dragOverTheChange();
    expect(placeOf("A")).toBe(10);
    await pointer("pointermove", 100, 20);
    await pointer("pointerup", 100, 20);
    await wait(REST);
    expect(placeOf("A")).toBe(90);
    expect(marksOf("G")).toEqual(["1:g"]);
  });

  it("the drawing just opened, not the marks before it, when the page is hidden at that moment", async () => {
    await withDrawing();
    await save("B");
    await draw("b");
    for (const [name, marks] of [["A", ["-:a"]], ["B", ["-:a", "-:b"]]] as const) {
      await act(async () => void studio.api.openDrawing(idOf(name)));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5);
        window.dispatchEvent(new Event("pagehide")); // the marks are placed, and React has not drawn yet
      });
      expect(onPage()).toEqual(marks);
      expect([marksOf("A"), marksOf("B")]).toEqual([["-:a"], ["-:a", "-:b"]]);
    }
  });

  it("once for changes that follow each other", async () => {
    await withDrawing();
    for (const id of ["b", "c", "d"]) await step(() => add(id));
    await wait(REST - 10);
    expect(writes()).toBe(0);
    await wait(10);
    expect(writes()).toBe(1);
    expect(marksOf("A")).toHaveLength(4);
  });

  it("never the marks from before a drawing opened under a pressed pointer", async () => {
    await withDrawing();
    await save("B");
    await draw("b");
    await pointer("pointerdown", 300, 300, document.body);
    await go(() => studio.api.openDrawing(idOf("A")));
    expect([marksOf("A"), marksOf("B")]).toEqual([["-:a"], ["-:a", "-:b"]]);
  });

  it("also after a press whose end the page was never told of", async () => {
    await withDrawing();
    await pointer("pointerdown", 300, 300, document.body); // a context menu or the system took the rest
    await step(() => add("b"));
    await wait(REST);
    expect(marksOf("A")).toHaveLength(2);
    await go(() => add("c"));
    expect(marksOf("A")).toHaveLength(3);
  });

  it("at once on leaving the document, opening another drawing, hiding the page and leaving the studio", async () => {
    await withDrawing();
    await step(() => add("b"));
    await step(() => studio.api.openPdf("guide"));
    expect(marksOf("A")).toHaveLength(2);
    await step(() => studio.api.openDrawing(idOf("A")));
    await save("B");
    await step(() => add("c"));
    await step(() => studio.api.openDrawing(idOf("A")));
    expect(marksOf("B")).toHaveLength(3);
    await step(() => add("d"));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await step(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(marksOf("A")).toHaveLength(3);
    await step(() => add("e"));
    await act(async () => root!.render(h(StudioProvider, null, h(Store))));
    expect(marksOf("A")).toHaveLength(4);
  });

  it("without reading the marks of the other drawings again", async () => {
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings: [record("Other")] }));
    await start();
    const other = store.drawings[0];
    await draw("a");
    await save("A");
    await draw("b");
    expect(store.drawings[0]).toBe(other);
    expect(store.drawings[1]!.shapes).toHaveLength(2);
  });
});

describe("marks that are in no drawing", () => {
  it("are set aside when a drawing opens, and come back when the visitor chooses the document", async () => {
    await start();
    await draw("a");
    await save("A");
    await start();
    await draw("mine");
    await open("A");
    expect(onPage()).toEqual(["-:a"]);
    expect(studio.api.toastMessage).toBe("Opened “A”. Choose the document again for your unsaved marks");
    expect([...studio.api.unsavedKeys]).toEqual(["web"]);
    await go(() => studio.api.openDoc("memo"));
    expect(onPage()).toEqual(["-:mine"]);
    await draw("more");
    expect(marksOf("A")).toEqual(["-:a"]);
  });

  it("choosing the document again leaves its own marks and their undo as they are", async () => {
    await start();
    await draw("a");
    await go(() => studio.api.openDoc("memo"));
    expect([onPage(), studio.api.canUndo]).toEqual([["-:a"], true]);
  });

  it("are told of per document until they are saved, or gone", async () => {
    await start();
    const unsaved = () => [...studio.api.unsavedKeys];
    expect(unsaved()).toEqual([]);
    await draw("a");
    await openPdf("guide");
    await draw("g", 1);
    expect(unsaved()).toEqual(["web", "sample:guide"]);
    await save("G");
    expect(unsaved()).toEqual(["web"]);
    await draw("h", 1); // the open drawing takes it
    expect(unsaved()).toEqual(["web"]);
    await go(() => studio.api.openDoc("memo"));
    await go(() => studio.api.clear());
    expect(unsaved()).toEqual([]);
  });
});

describe("two tabs", () => {
  it("a save keeps what the other tab saved", async () => {
    await start();
    await draw("a");
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings: [record("Other")] })); // its event has not come yet
    await save("Mine");
    expect(stored().map((d) => d.name)).toEqual(["Other", "Mine"]);
  });

  it("the list follows the other tab", async () => {
    await start();
    await elsewhere([record("Other")]);
    expect(store.drawings.map((d) => d.name)).toEqual(["Other"]);
  });

  it("a tab of the first studio rewrites its own list only", async () => {
    await start();
    await draw("a");
    await save("A");
    await go(() => {
      localStorage.setItem(OLD_DRAWINGS_KEY, JSON.stringify([old("Theirs", [rect("o")])]));
      window.dispatchEvent(new StorageEvent("storage", { key: OLD_DRAWINGS_KEY }));
    });
    expect(store.drawings.map((d) => [d.name, d.unreadable])).toEqual([["Theirs", false], ["A", false]]);
    await draw("b");
    expect(marksOf("A")).toEqual(["-:a", "-:b"]);
  });

  /** What the other tab makes of A. */
  const theirs = (...marks: string[]) => stored().map((d) => (d.name === "A" ? { ...d, shapes: marks.map((id) => ({ shape: rect(id) })), updatedAt: Date.now() + 1000 } : d));

  it("marks taken out of the open drawing there are unsaved here: Save makes a new one, its row opens the stored one, and nothing is dropped", async () => {
    await start();
    await draw("a");
    await save("A");
    await elsewhere(theirs("theirs"));
    const { api } = studio;
    expect([api.openDrawingId, api.kept, api.canSave, api.unsaved, [...api.unsavedKeys], onPage()]).toEqual([null, false, true, true, ["web"], ["-:a"]]);
    await open("A");
    expect([onPage(), studio.api.openDrawingName, [...studio.api.unsavedKeys]]).toEqual([["-:theirs"], "A", ["web"]]);
    await go(() => studio.api.openDoc("memo"));
    expect(onPage()).toEqual(["-:a"]);
    await go(() => studio.api.save());
    expect(stored()).toHaveLength(2);
    expect([marksOf("A"), studio.api.kept, studio.api.unsavedKeys.size]).toEqual([["-:theirs"], true, 0]);
  });

  it("marks added to the open drawing there: it stays open, and its row brings them", async () => {
    await start();
    await draw("a");
    await save("A");
    await elsewhere(theirs("a", "theirs"));
    expect([onPage(), studio.api.openDrawingName, studio.api.kept, studio.api.unsaved]).toEqual([["-:a"], "A", true, false]);
    await open("A");
    expect([onPage(), studio.api.toastMessage]).toEqual([["-:a", "-:theirs"], null]);
    await draw("b");
    expect(marksOf("A")).toEqual(["-:a", "-:theirs", "-:b"]);
  });

  it("an edit does not replace marks added there, and says so", async () => {
    await start();
    await draw("a");
    await save("A");
    await elsewhere(theirs("a", "theirs"));
    await draw("b");
    expect(marksOf("A")).toEqual(["-:a", "-:theirs"]);
    expect(studio.api.toastMessage).toBe("Not saved: “A” was changed in another tab");
    expect([onPage(), studio.api.unsaved]).toEqual([["-:a", "-:b"], true]);
    await open("A");
    await go(() => studio.api.openDoc("memo"));
    expect(onPage()).toEqual(["-:a", "-:b"]);
  });

  it("deleting a drawing does not take along marks that were taken out of it there", async () => {
    await start();
    await draw("a");
    await save("A");
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings: theirs("theirs") })); // not told yet
    await go(() => studio.api.deleteDrawing(idOf("A")));
    expect([stored(), onPage(), studio.api.unsaved]).toEqual([[], ["-:a"], true]);
  });
});

describe("the save message", () => {
  const refuse = (name: string) =>
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("no", name);
    });

  it("says when there is no room, and when a later edit is saved after all", async () => {
    await start();
    await draw("a");
    const full = refuse("QuotaExceededError");
    await save("A");
    const said = () => [studio.api.toastMessage, studio.api.toastKeep];
    const NO_ROOM = ["Not saved: no room left in this browser", true]; // with Export JSON
    expect(said()).toEqual(NO_ROOM);
    expect([studio.api.openDrawingId, studio.api.kept, studio.api.canSave]).toEqual([null, false, true]);
    full.mockRestore();
    await save("A");
    expect(said()).toEqual([null, false]); // the list shows it
    expect([studio.api.kept, studio.api.canSave]).toEqual([true, false]);
    const fullAgain = refuse("QuotaExceededError");
    await draw("b");
    expect(said()).toEqual(NO_ROOM);
    expect([studio.api.kept, studio.api.canSave, [...studio.api.failingIds]]).toEqual([false, true, [idOf("A")]]);
    fullAgain.mockRestore();
    await draw("c");
    expect(said()).toEqual(["Saved “A”", false]);
    expect([studio.api.kept, studio.api.failingIds.size]).toEqual([true, 0]);
    expect(marksOf("A")).toEqual(["-:a", "-:b", "-:c"]);
  });

  it("offers the marks on screen only while they are on screen", async () => {
    await start();
    await draw("a");
    await save("A");
    refuse("QuotaExceededError");
    await draw("b");
    expect(studio.api.toastKeep).toBe(true);
    await go(() => studio.api.openPdf("guide"));
    expect([studio.api.toastMessage, [...studio.api.failingIds]]).toEqual([null, [idOf("A")]]);
  });

  it("tries again when Save is pressed after a failure, into the same drawing", async () => {
    await start();
    await draw("a");
    await save("A");
    const full = refuse("QuotaExceededError");
    await draw("b");
    await go(() => studio.api.save());
    expect(studio.api.toastMessage).toBe("Not saved: no room left in this browser");
    full.mockRestore();
    await go(() => studio.api.save());
    expect([studio.api.toastMessage, stored().length, marksOf("A")]).toEqual(["Saved “A”", 1, ["-:a", "-:b"]]);
    expect(studio.api.naming).toBeNull();
  });

  const turn = (state: "hidden" | "visible") =>
    step(() => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
      document.dispatchEvent(new Event("visibilitychange"));
    });

  it("waits for the visitor when the page is hidden", async () => {
    await start();
    await draw("a");
    await save("A");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    refuse("QuotaExceededError");
    await step(() => add("b"));
    await turn("hidden");
    expect(studio.api.toastMessage).toBeNull();
    await turn("visible");
    expect(studio.api.toastMessage).toBe("Not saved: no room left in this browser");
  });

  it("of a failure stays while the page is hidden, whatever is saved on another document", async () => {
    await start();
    await draw("a");
    await save("A");
    await openPdf("guide");
    await draw("g", 1);
    await save("G");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const full = refuse("QuotaExceededError");
    await go(() => add("h", 1)); // G has something to say once it is saved after all
    await step(() => studio.api.openDrawing(idOf("A")));
    full.mockRestore();
    const write = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (value.includes('"late"')) throw new DOMException("no", "QuotaExceededError");
      write.call(this, key, value);
    });
    await step(() => add("late"));
    await turn("hidden");
    expect([marksOf("A"), marksOf("G")]).toEqual([["-:a"], ["1:g", "1:h"]]);
    await turn("visible");
    expect(studio.api.toastMessage).toBe("Not saved: no room left in this browser");
  });

  it("from before is not told after the marks were saved under a name or a drawing was opened", async () => {
    await start();
    await draw("a");
    await save("A");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    for (const [then, message] of [
      [() => studio.api.saveDrawing("B"), null],
      [() => studio.api.openDrawing(idOf("A")), "Opened “A”. Choose the document again for your unsaved marks"],
    ] as const) {
      const full = refuse("QuotaExceededError");
      await step(() => add(`mark ${message}`));
      await turn("hidden");
      if (!message) full.mockRestore();
      await step(then);
      await turn("visible");
      expect(studio.api.toastMessage).toBe(message);
      full.mockRestore();
    }
  });

  it("says when the browser blocks storage", async () => {
    await start();
    await draw("a");
    refuse("SecurityError");
    await save("A");
    expect(studio.api.toastMessage).toBe("Not saved: this browser does not let the site store anything");
  });

  it("says that a damaged list was put aside", async () => {
    localStorage.setItem(DRAWINGS_KEY, "[{broken");
    await start();
    expect(store.problem).toBe("damaged");
    await draw("a");
    await save("A");
    expect(studio.api.toastMessage).toBe("Older drawings could not be read and were put aside");
    expect(Object.values({ ...localStorage })).toContain("[{broken");
  });

  it("from before stays when the drawing asked for is no longer there", async () => {
    await start();
    await draw("a");
    await save("A");
    await save("B");
    const full = refuse("QuotaExceededError");
    await draw("b");
    const failing = () => [...studio.api.failingIds];
    expect(failing()).toEqual([idOf("B")]);
    const gone = idOf("A");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // it is put on the page a moment later
    await act(async () => void studio.api.openDrawing(gone));
    // another tab deletes it before it is on the page
    full.mockRestore();
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings: stored().filter((d) => d.name === "B") }));
    refuse("QuotaExceededError");
    await wait(5);
    expect(studio.api.toastMessage).toBe("That drawing is no longer saved in this browser");
    expect([onPage(), failing()]).toEqual([["-:a", "-:b"], [idOf("B")]]); // b is still not in it, and that is still said
    await draw("c");
    expect(studio.api.toastMessage).toBe("That drawing is no longer saved in this browser"); // the same problem is not told twice
  });
});

describe("a drawing that is no longer stored is open nowhere", () => {
  const unsaved = () => [...studio.api.unsavedKeys];
  const refuse = () =>
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("no", "QuotaExceededError");
    });

  it.each(["told of it", "not told yet"])("deleted in another tab, this one %s: its marks are unsaved, and Save makes a new drawing of them", async (when) => {
    await start();
    await draw("a");
    await save("A");
    if (when === "told of it") {
      await elsewhere([]);
      expect([studio.api.openDrawingId, studio.api.canSave, studio.api.unsaved, unsaved()]).toEqual([null, true, true, ["web"]]);
    } else localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings: [] }));
    await go(() => studio.api.save());
    expect(stored().map((d) => d.shapes.length)).toEqual([1]);
    expect([studio.api.openDrawingId, studio.api.kept, unsaved()]).toEqual([stored()[0]!.id, true, []]);
  });

  it("deleted while another document is shown: its marks stay on their document, unsaved", async () => {
    await start();
    await openPdf("guide");
    await draw("g", 1);
    await save("G");
    await openFile("lease.pdf", "%PDF lease");
    await go(() => studio.api.deleteDrawing(idOf("G")));
    expect(unsaved()).toEqual(["sample:guide"]);
    await go(() => studio.api.closePdf(studio.api.activePdfId)); // the guide comes back
    await loadPdf();
    expect([onPage(), studio.api.openDrawingId, studio.api.canSave, unsaved()]).toEqual([["1:g"], null, true, ["sample:guide"]]);
    await draw("h", 1);
    expect(studio.api.toastMessage).toBeNull();
    await go(() => studio.api.save());
    expect(stored().map((d) => d.shapes.length)).toEqual([2]);
  });

  it("deleted while another document is shown, and brought back: it is open there again", async () => {
    await start();
    await draw("a");
    await save("A");
    await openPdf("guide");
    let gone: RemovedDrawing | null = null;
    await go(() => (gone = studio.api.deleteDrawing(idOf("A"))));
    await go(() => studio.api.restoreDrawing(gone!));
    expect([studio.api.doc, unsaved()]).toEqual(["pdf", []]);
    await open("A");
    expect(studio.api.openDrawingId).toBe(idOf("A"));
    await draw("b");
    expect(marksOf("A")).toEqual(["-:a", "-:b"]);
  });

  it("with an edit that could not be saved: the edit stays on the page", async () => {
    await start();
    await draw("a");
    await save("A");
    const full = refuse();
    await draw("b");
    full.mockRestore();
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("no", "QuotaExceededError");
    });
    await go(() => studio.api.deleteDrawing(idOf("A"))); // tries the edit once more first
    write.mockRestore();
    expect([stored(), onPage(), unsaved()]).toEqual([[], ["-:a", "-:b"], ["web"]]);
  });

  it("brought back in the same moment, or while its PDF still loads: it is on the page", async () => {
    await start();
    await draw("a");
    await save("A");
    const atOnce = () => {
      const gone = studio.api.deleteDrawing(studio.api.openDrawingId!);
      studio.api.restoreDrawing(gone!);
    };
    await go(atOnce);
    expect([onPage(), studio.api.openDrawingId]).toEqual([["-:a"], idOf("A")]);

    await openPdf("guide");
    await draw("g", 1);
    await save("G");
    await openPdf("review");
    await go(() => studio.api.openDrawing(idOf("G")));
    await go(atOnce);
    await loadPdf();
    expect([onPage(), studio.api.openDrawingId]).toEqual([["1:g"], idOf("G")]);
  });

  it("“not saved” goes when the edit that failed is taken back", async () => {
    await start();
    await draw("a");
    await save("A");
    const full = refuse();
    await draw("b");
    expect([studio.api.failingIds.size, studio.api.unsaved]).toEqual([1, true]);
    await step(() => studio.api.undo());
    expect([onPage(), studio.api.failingIds.size, studio.api.kept, studio.api.toastMessage]).toEqual([["-:a"], 0, true, null]);
    await go(() => studio.api.save());
    expect(studio.api.toastMessage).toBeNull(); // there is nothing to save
    await draw("c");
    expect(studio.api.toastMessage).toBe("Not saved: no room left in this browser"); // a new problem is told
    full.mockRestore();
  });

  it("Save is off on an empty page, though marks are set aside: it would do nothing", async () => {
    localStorage.setItem(OLD_DRAWINGS_KEY, JSON.stringify([old("Any", [rect("o")])]));
    await start();
    await draw("mine");
    await go(() => studio.api.openDrawing("Any"));
    expect([onPage(), studio.api.canSave]).toEqual([["-:o"], true]); // the copy can be saved
    await go(() => studio.api.clear());
    expect([onPage(), unsaved(), studio.api.canSave]).toEqual([[], ["web"], false]);
  });

  it("Save is on for a page that was cleared while there was no room", async () => {
    await start();
    await draw("a");
    await save("A");
    const full = refuse();
    await go(() => studio.api.clear());
    expect([onPage(), studio.api.canSave]).toEqual([[], true]);
    full.mockRestore();
    await go(() => studio.api.save());
    expect([marksOf("A"), studio.api.canSave, studio.api.toastMessage]).toEqual([[], false, "Saved “A”"]);
  });

  it("stays open while the browser blocks the storage, and takes the edits when it no longer does", async () => {
    await start();
    await draw("a");
    await save("A");
    const blocked = (["getItem", "setItem"] as const).map((name) =>
      vi.spyOn(Storage.prototype, name).mockImplementation(() => {
        throw new DOMException("no", "SecurityError");
      }),
    );
    await draw("b");
    await go(() => studio.api.save());
    expect([studio.api.openDrawingName, studio.api.canSave, studio.api.toastMessage]).toEqual(["A", true, "Not saved: this browser does not let the site store anything"]);
    await go(() => studio.api.openDrawing("whatever"));
    expect(studio.api.toastMessage).toBe("Not opened: this browser does not let the site store anything");
    for (const spy of blocked) spy.mockRestore();
    await go(() => studio.api.save());
    expect([stored().length, marksOf("A")]).toEqual([1, ["-:a", "-:b"]]);
  });

  it("brought back in the moment its document was chosen: it is on the page", async () => {
    await start();
    await draw("a");
    await save("A");
    await go(() => {
      studio.api.openDoc("memo");
      studio.api.restoreDrawing(studio.api.deleteDrawing(idOf("A"))!);
    });
    expect([onPage(), studio.api.openDrawingName]).toEqual([["-:a"], "A"]);
  });
});

describe("a file that is read slowly", () => {
  /** Chooses a file whose reading lasts until the result is called. */
  async function chooseSlow(name: string) {
    let finish = () => {};
    const slow = new File(["%PDF slow"], name, { type: "application/pdf" });
    slow.slice = () => ({ arrayBuffer: () => new Promise<ArrayBuffer>((done) => (finish = () => done(new ArrayBuffer(1)))) }) as Blob;
    await step(() => void studio.internal.onFile(slow));
    return () => step(() => finish());
  }

  it("gives way to whatever the visitor chooses meanwhile", async () => {
    await start();
    await draw("a");
    await save("A");
    const others: [string, () => unknown][] = [
      ["another file, though it is no PDF", () => studio.internal.onFile(new File(["x"], "x.txt", { type: "text/plain" }))],
      ["a document", () => studio.api.openDoc("memo")],
      ["a PDF", () => studio.api.openPdf("guide")],
      ["a drawing", () => studio.api.openDrawing(idOf("A"))],
    ];
    for (const [what, other] of others) {
      const finish = await chooseSlow("slow.pdf");
      await step(other);
      await finish();
      expect(studio.api.pdfDocs.some((d) => d.own), what).toBe(false);
    }
  });

  it("is the one the drawing waited for when it was chosen, whatever “Open PDF…” does meanwhile", async () => {
    await start();
    await openFile("lease.pdf", "%PDF lease");
    await draw("l", 1);
    await save("L");
    await start();
    await go(() => studio.api.openDrawing(idOf("L")));
    const finish = await chooseSlow("other.pdf");
    await go(() => studio.api.pdf.openPicker());
    await finish();
    expect([studio.api.toastMessage, studio.api.pdfDocs.some((d) => d.own)]).toEqual(["That is not the “lease.pdf” this drawing was made on", false]);
  });
});

describe("the Save button", () => {
  const ctrlS = (init: KeyboardEventInit = {}, on: EventTarget = document.body) => {
    const e = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true, ...init });
    return go(() => on.dispatchEvent(e)).then(() => e.defaultPrevented);
  };

  it("saves the marks under a name of their own, opens the drawing and lets the visitor name it", async () => {
    await start();
    expect([studio.api.canSave, studio.api.kept]).toEqual([false, false]);
    await go(() => studio.api.save());
    expect([stored(), studio.api.naming]).toEqual([[], null]); // there is nothing to save
    await draw("a");
    expect(studio.api.canSave).toBe(true);
    await go(() => studio.api.save());
    const id = idOf("Drawing 1");
    expect([studio.api.openDrawingId, studio.api.naming, studio.api.kept]).toEqual([id, { id, fresh: true }, true]);
    await go(() => studio.api.renameDrawing(id, "Mine"));
    await go(() => studio.api.setNaming(null));
    await draw("b");
    expect([studio.api.openDrawingName, marksOf("Mine")]).toEqual(["Mine", ["-:a", "-:b"]]);
  });

  it("saves nothing more while the drawing keeps saving", async () => {
    await start();
    await draw("a");
    await go(() => studio.api.save());
    await go(() => studio.api.setNaming(null));
    await go(() => studio.api.save());
    expect([stored().length, studio.api.naming]).toEqual([1, null]);
  });

  it("shows the sidebar when it is hidden: the name is typed there", async () => {
    await start();
    await go(() => studio.api.setCollapsed(true));
    await draw("a");
    await go(() => studio.api.save());
    expect(studio.api.collapsed).toBe(false);
  });

  it("is Ctrl/⌘+S too, which never opens the browser's own dialog", async () => {
    await start();
    expect(await ctrlS()).toBe(true);
    expect(stored()).toEqual([]);
    await draw("a");
    await ctrlS({ repeat: true });
    await ctrlS({ shiftKey: true });
    expect(stored()).toEqual([]);
    expect(await ctrlS({ ctrlKey: false, metaKey: true })).toBe(true);
    expect(stored()).toHaveLength(1);
  });

  it("takes a text still being typed on the page along", async () => {
    await start();
    await type("typed");
    await ctrlS({}, document.querySelector("#memo [contenteditable]")!);
    expect(stored()[0]?.shapes).toHaveLength(1);
  });

  it("from a field elsewhere in the studio: saves, says so and leaves the focus there", async () => {
    await start();
    await draw("a");
    const field = document.body.appendChild(document.createElement("textarea"));
    field.focus();
    expect(await ctrlS({}, field)).toBe(true);
    expect([stored().length, studio.api.naming, studio.api.toastMessage]).toEqual([1, null, "Saved “Drawing 1”"]);
    expect(document.activeElement).toBe(field);

    localStorage.setItem(DRAWINGS_KEY, "[{broken");
    await go(() => studio.api.openDoc("memo"));
    await draw("b");
    await ctrlS({}, field);
    expect(studio.api.toastMessage).toMatch(/^Saved “Drawing \d”\. Older drawings could not be read and were put aside$/);
    field.remove();
  });

  it("leaves the key to the name being typed", async () => {
    await start();
    await draw("a");
    const docs = document.body.appendChild(document.createElement("div"));
    docs.className = "docs";
    const field = docs.appendChild(document.createElement("input"));
    field.className = "ni";
    await ctrlS({}, field);
    docs.remove();
    expect(stored()).toEqual([]);
  });
});

describe("old drawings", () => {
  const list = JSON.stringify([old("Any", [rect("a")])]);
  async function openOld() {
    localStorage.setItem(OLD_DRAWINGS_KEY, list);
    await start();
    await openPdf("guide");
    await go(() => studio.api.openDrawing("Any"));
  }

  it("open on the web page as a copy: no edit goes into them, and the copy can be saved under a name", async () => {
    await openOld();
    expect([studio.api.doc, onPage(), studio.api.openDrawingId]).toEqual(["memo", ["-:a"], null]);
    expect(studio.api.toastMessage).toBe("Its document wasn’t recorded, so this is a copy of its marks");
    await draw("b");
    expect(localStorage.getItem(DRAWINGS_KEY)).toBeNull();
    await save("Mine");
    expect(stored()[0]).toMatchObject({ name: "Mine", document: { kind: "web" } });
    expect(marksOf("Mine")).toEqual(["-:a", "-:b"]);
    expect(store.drawings.map((d) => d.name)).toEqual(["Any", "Mine"]);
    expect(localStorage.getItem(OLD_DRAWINGS_KEY)).toBe(list);
  });

  it("an edited copy is not lost when a drawing opens", async () => {
    await openOld();
    await draw("b");
    await go(() => studio.api.openDrawing("Any"));
    expect(onPage()).toEqual(["-:a"]);
    await go(() => studio.api.openDoc("memo"));
    expect(onPage()).toEqual(["-:a", "-:b"]);
  });

  it.each(["here", "in another tab"])("one deleted %s while its copy is shown: the copy's marks are unsaved then", async (where) => {
    await openOld();
    const unsaved = () => [studio.api.unsaved, ...studio.api.unsavedKeys];
    expect(unsaved()).toEqual([false]);
    if (where === "here") await go(() => studio.api.deleteDrawing("Any"));
    else {
      await go(() => {
        localStorage.setItem(OLD_DRAWINGS_KEY, "[]");
        window.dispatchEvent(new StorageEvent("storage", { key: OLD_DRAWINGS_KEY }));
      });
    }
    expect([onPage(), unsaved()]).toEqual([["-:a"], [true, "web"]]);
  });

  it("a deleted one stays deleted after a reload", async () => {
    await openOld();
    await go(() => store.deleteDrawing("Any"));
    await start();
    expect(store.drawings).toEqual([]);
    expect(localStorage.getItem(OLD_DRAWINGS_KEY)).toBe(list);
  });
});

describe("rename, delete and restore", () => {
  it("a restored drawing goes on taking the edits", async () => {
    await start();
    await draw("a");
    await save("A");
    await go(() => studio.api.renameDrawing(idOf("A"), " B "));
    await draw("b");
    expect(marksOf("B")).toEqual(["-:a", "-:b"]);
    const undo = await remove("B");
    expect([stored(), studio.api.openDrawingId, onPage()]).toEqual([[], null, []]); // its marks go with it
    expect(studio.api.unsavedKeys.size).toBe(0);
    await go(undo);
    expect([studio.api.openDrawingId, onPage()]).toEqual([idOf("B"), ["-:a", "-:b"]]);
    await draw("c");
    expect(marksOf("B")).toEqual(["-:a", "-:b", "-:c"]);
  });

  it("the drawer stays open through a delete and its Undo: the visitor is still in the list", async () => {
    await start();
    await draw("a");
    await save("A");
    await go(() => studio.api.setDrawer(true));
    const undo = await remove("A");
    expect(studio.api.drawer).toBe(true);
    await go(undo);
    expect([studio.api.drawer, onPage()]).toEqual([true, ["-:a"]]);
  });

  /** Deletes a drawing; the result brings it back. */
  async function remove(name: string) {
    let gone: RemovedDrawing | null = null;
    await go(() => (gone = studio.api.deleteDrawing(idOf(name))));
    return () => void studio.api.restoreDrawing(gone!);
  }

  it("the document's own marks take the place of a deleted drawing, and stay where they are when it is brought back", async () => {
    await start();
    await draw("a");
    await save("A");
    await go(() => studio.api.openDoc("memo"));
    await draw("mine");
    await open("A");
    const undo = await remove("A");
    expect([onPage(), [...studio.api.unsavedKeys]]).toEqual([["-:mine"], ["web"]]);
    await go(undo);
    expect(onPage()).toEqual(["-:a"]);
    await go(() => studio.api.openDoc("memo"));
    expect(onPage()).toEqual(["-:mine"]);
  });

  it("a drawing that is not open leaves the page alone, also when it is brought back", async () => {
    await start();
    await draw("a");
    await save("A");
    await save("B");
    await draw("b");
    await go(await remove("A"));
    expect([studio.api.openDrawingName, onPage()]).toEqual(["B", ["-:a", "-:b"]]);
    const undo = await remove("B");
    await open("A");
    await go(undo); // another one is open by now
    expect([studio.api.openDrawingName, onPage()]).toEqual(["A", ["-:a"]]);
    expect(stored().map((d) => d.name).sort()).toEqual(["A", "B"]);
  });

  it("says why it could not", async () => {
    await start();
    await draw("a");
    await save("A");
    const undo = await remove("A");
    await save("B"); // nothing is on the page
    expect(stored()).toEqual([]);
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("no", "QuotaExceededError");
    });
    await go(undo);
    expect(studio.api.toastMessage).toBe("Not brought back: no room left in this browser");
    full.mockRestore();
    await go(undo);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("no", "SecurityError");
    });
    await go(() => studio.api.renameDrawing(idOf("A"), "Other"));
    expect(studio.api.toastMessage).toMatch(/^Not renamed: /);
    await go(() => expect(studio.api.deleteDrawing(idOf("A"))).toBeNull());
    expect(studio.api.toastMessage).toMatch(/^Not deleted: /);
    expect([studio.api.openDrawingName, onPage()]).toEqual(["A", ["-:a"]]);
  });

  it("an edit does not bring a drawing back that was deleted elsewhere", async () => {
    await start();
    await draw("a");
    await save("A");
    await elsewhere(stored().map((d) => ({ ...d, name: "Present name" })));
    expect(studio.api.openDrawingName).toBe("Present name");
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings: [] })); // not told yet
    await draw("b");
    expect(stored()).toEqual([]);
    expect(studio.api.toastMessage).toBe("Not saved: “Present name” was deleted");
    expect([studio.api.openDrawingId, studio.api.unsaved]).toEqual([null, true]);
  });
});

describe("Data: the JSON of a document, and Import", () => {
  const mark = (id: string) => ({ id, type: "text-highlight", rects: [{ x: 1, y: 2, width: 30, height: 10 }], text: "words", style: {} });
  const json = () => JSON.parse(studio.api.json);
  const take = async (text: unknown) => {
    let result: ReturnType<typeof studio.api.importJson> | null = null;
    await go(() => (result = studio.api.importJson(typeof text === "string" ? text : JSON.stringify(text))));
    return result;
  };

  it("on the web page: a file of doodl 26.x is converted, and shapes it cannot read are counted", async () => {
    await start();
    expect(await take({ version: 1, shapes: [mark("h"), { id: "?", type: "region" }] })).toEqual({ ok: true, dropped: 1 });
    expect(onPage()).toEqual(["-:h"]);
    expect(json()).toMatchObject({ format: "doodl.state", version: 2, pages: [{ id: "main", shapes: [{ id: "h", type: "text-markup", kind: "highlight" }] }] });
    expect(studio.api.shapeLabel(studio.api.entries[0]!.shape)).toBe("Highlight");
  });

  it("says that a newer doodl is needed", async () => {
    await start();
    await draw("a");
    expect(await take({ format: "doodl.state", version: 3, pages: [] })).toEqual({ ok: false, message: "That was saved by a newer doodl. Update @n-uf/doodl to open it" });
    expect(await take("not JSON")).toEqual({ ok: false, message: "That is not valid doodl JSON" });
    expect(onPage()).toEqual(["-:a"]);
  });

  it("on a PDF: the pages of a 26.x file, and not a drawing of the web page", async () => {
    await start();
    await openPdf("guide");
    expect(await take({ version: 1, pages: [{ pageNumber: 2, shapes: [mark("h")] }] })).toEqual({ ok: true, dropped: 0 });
    expect(onPage()).toEqual(["2:h"]);
    expect(json().pages.map((p: { id: string }) => p.id)).toEqual(["2"]);
    expect(await take({ version: 1, shapes: [rect("web")] })).toEqual({ ok: false, message: "That is not valid doodl JSON" });
    expect(onPage()).toEqual(["2:h"]);
  });
});
