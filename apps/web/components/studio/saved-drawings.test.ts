// @vitest-environment jsdom
// The studio's controller with its real provider, storage, canvas and page layers; only react-pdf is left out.
import type { DrawShape } from "@n-uf/doodl";
import { Doodl, PageAnnotationLayer } from "@n-uf/doodl-react";
import { act, createElement as h, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioProvider, useStudio } from "@/components/providers";
import { DRAWINGS_KEY, OLD_DRAWINGS_KEY } from "@/lib/drawings";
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
      h(Doodl, {
        ref: internal.doodlRef,
        width: 500,
        height: 500,
        onShapesChange: internal.onMemoShapes,
        onHistoryChange: internal.onMemoHistory,
        onToolChange: internal.onMemoTool,
      }),
    ),
    h(
      "div",
      { id: "pdf", key: `${internal.pdfFileKey}-${internal.pdfMarksKey}` },
      studio.api.pdf.pageCount > 0 &&
        Array.from({ length: PAGES }, (_, i) => i + 1).map((n) =>
          h(PageAnnotationLayer, {
            key: n,
            pageWidth: 600,
            pageHeight: 800,
            scale: 1,
            tool: studio.api.tool,
            shapes: internal.annotations.get(n),
            controllerRef: internal.getPageRef(n),
            onShapesChange: (shapes) => internal.onPageShapes(n, shapes),
            onHistoryChange: (history) => internal.onPageHistory(n, history),
          }),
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
const show = (page: "studio" | "gallery") =>
  go(() => root!.render(h(StrictMode, null, h(StudioProvider, null, h(Store), page === "studio" ? h(Studio) : null))));
async function start(page: "studio" | "gallery" = "studio") {
  root?.unmount();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await show(page);
}
/** react-pdf has read the file. */
const loadPdf = () => go(() => studio.internal.onPdfLoad(PAGES));
async function openPdf(id: string) {
  await go(() => studio.api.openPdf(id));
  await loadPdf();
}
async function openFile(name: string, content: string) {
  await go(() => studio.internal.onFile(new File([content], name, { type: "application/pdf" })));
  await loadPdf();
}
const canvas = () => studio.internal.doodlRef.current!.doodl!;
const add = (id: string, page?: number) =>
  page === undefined ? canvas().addShape(rect(id)) : studio.internal.getPageRef(page).current!.addShape(rect(id), { asEdit: true });
const draw = (id: string, page?: number) => go(() => add(id, page));
const pointer = (type: string, x: number, y: number, on: EventTarget = document.querySelector("#memo canvas")!) =>
  step(() => {
    const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: "mouse", isPrimary: true };
    const buttons = { button: 0, buttons: type === "pointerup" ? 0 : 1 };
    on.dispatchEvent(new PointerEvent(type, { ...init, ...buttons }));
    on.dispatchEvent(new MouseEvent(type.replace("pointer", "mouse"), { ...init, ...buttons })); // the canvas reads the mouse by these
  });
/** Opens the text editor on the document shown and types; the text is not committed. */
async function type(text: string) {
  const surface = studio.api.doc === "pdf" ? "#pdf" : "#memo";
  await step(() => studio.api.setTool("text"));
  await pointer("pointerdown", 50, 50, document.querySelector(`${surface} div[style*="cursor: text"]`)!);
  await pointer("pointerup", 50, 50, window);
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
  it("from another page: its marks come back, and an edit adds to them", async () => {
    await start();
    await draw("a");
    await draw("b");
    await save("A");
    await start("gallery"); // a reload
    await go(() => store.openDrawing(idOf("A")));
    await show("studio");
    expect(onPage()).toEqual(["-:a", "-:b"]);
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
    expect(studio.internal.getPageRef(3).current!.getShapes().map((s) => s.id)).toEqual(["three"]);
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
    await openFile("lease.pdf", "%PDF another");
    expect(studio.api.toastMessage).toBe("That is not the “lease.pdf” this drawing was made on");
    expect(onPage()).toEqual([]);
    await openFile("renamed.pdf", "%PDF lease");
    expect(onPage()).toEqual(["2:l"]);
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
    expect(canvas().getSelectedIds()).toEqual([]);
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

  it("each document has its own, and coming back goes on with it", async () => {
    await start();
    await draw("a");
    await save("A");
    await openPdf("guide");
    expect(studio.api.openDrawingId).toBeNull();
    await draw("g", 1);
    await save("G");
    await go(() => studio.api.openDoc("memo"));
    expect(studio.api.openDrawingId).toBe(idOf("A"));
    await draw("b");
    await go(() => studio.api.openPdf("guide"));
    expect(studio.api.openDrawingId).toBe(idOf("G"));
    await loadPdf();
    await draw("h", 2);
    expect([marksOf("A"), marksOf("G")]).toEqual([["-:a", "-:b"], ["1:g", "2:h"]]);
  });

  it("not after coming back to a drawing another tab has changed meanwhile", async () => {
    await start();
    await draw("a");
    await save("A");
    await openPdf("guide");
    await elsewhere(stored().map((d) => ({ ...d, shapes: [{ shape: rect("theirs") }], updatedAt: Date.now() + 1000 })));
    await go(() => studio.api.openDoc("memo"));
    await draw("b");
    expect(marksOf("A")).toEqual(["-:theirs"]);
    expect(studio.api.toastMessage).toBe("Not saved: “A” was changed in another tab");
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

  it("a change from a page of the PDF just left is not the new one's", async () => {
    await twoPdfs();
    const page = studio.internal.getPageRef(1).current!;
    await atOnce(() => {
      studio.api.openPdf("review");
      page.addShape(rect("late"), { asEdit: true });
    });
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

  it("not at each step of a drag: when it pauses, and when it has ended", async () => {
    await withDrawing();
    await pointer("pointerdown", 20, 20);
    for (const x of [40, 60, 80]) await pointer("pointermove", x, 20, window);
    expect(studio.api.entries[0]!.shape).toMatchObject({ x: 70 }); // the drag shows at once
    expect(writes()).toBe(0);
    await wait(REST);
    expect([writes(), placeOf("A")]).toEqual([1, 70]);
    await pointer("pointermove", 100, 20, window);
    await pointer("pointerup", 100, 20, window);
    await wait(REST);
    expect([writes(), placeOf("A")]).toEqual([2, 90]);
  });

  it("not at all for a drag that Escape takes back at once, and back again after a pause", async () => {
    await withDrawing();
    for (const pause of [0, REST]) {
      await pointer("pointerdown", 20, 20);
      await pointer("pointermove", 100, 20, window);
      await wait(pause);
      expect(placeOf("A")).toBe(pause ? 90 : 10);
      await escape();
      await pointer("pointerup", 100, 20, window);
      await wait(REST);
      expect(placeOf("A")).toBe(10);
      expect(writes()).toBe(pause ? 2 : 0);
    }
  });

  /** A is open on the web page and G on the guide, and a drag of A's mark is under way while the guide is shown. */
  async function dragOverTheChange() {
    await withDrawing();
    await openPdf("guide");
    await draw("g", 1);
    await save("G");
    await go(() => studio.api.openDoc("memo"));
    await go(() => canvas().select(["a"])); // showing the PDF let go of it
    await pointer("pointerdown", 20, 20);
    await pointer("pointermove", 60, 20, window);
    await step(() => studio.api.openPdf("guide"));
  }

  it("on the document now shown, while a pointer is still down from the one before", async () => {
    await dragOverTheChange();
    await step(() => add("h", 1));
    await wait(REST);
    expect(marksOf("G")).toEqual(["1:g", "1:h"]);
  });

  it("on the document before, for a drag that ends after another one is shown", async () => {
    await dragOverTheChange();
    expect(placeOf("A")).toBe(50);
    await pointer("pointermove", 100, 20, window);
    await pointer("pointerup", 100, 20, window);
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
    await step(() => studio.api.openDoc("memo"));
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
    await go(() => studio.api.openDoc("memo"));
    expect(onPage()).toEqual(["-:mine"]);
    await draw("more");
    expect(marksOf("A")).toEqual(["-:a"]);
  });

  it("choosing the document again without any changes nothing", async () => {
    await start();
    await draw("a");
    await save("A");
    await go(() => studio.api.openDoc("memo"));
    await draw("b");
    expect(marksOf("A")).toEqual(["-:a", "-:b"]);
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

  it("an edit does not replace marks changed there, and says so", async () => {
    await start();
    await draw("a");
    await save("A");
    await elsewhere(stored().map((d) => ({ ...d, shapes: [{ shape: rect("theirs") }], updatedAt: Date.now() + 1000 })));
    await draw("b");
    expect(marksOf("A")).toEqual(["-:theirs"]);
    expect(studio.api.toastMessage).toBe("Not saved: “A” was changed in another tab");
    expect(onPage()).toEqual(["-:a", "-:b"]);
    await open("A");
    await go(() => studio.api.openDoc("memo"));
    expect(onPage()).toEqual(["-:a", "-:b"]);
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
    expect(studio.api.toastMessage).toBe("Not saved: no room left in this browser");
    expect(studio.api.openDrawingId).toBeNull();
    full.mockRestore();
    await save("A");
    expect(studio.api.toastMessage).toBe("Saved “A”");
    const fullAgain = refuse("QuotaExceededError");
    await draw("b");
    expect(studio.api.toastMessage).toBe("Not saved: no room left in this browser");
    fullAgain.mockRestore();
    await draw("c");
    expect(studio.api.toastMessage).toBe("Saved “A”");
    expect(marksOf("A")).toEqual(["-:a", "-:b", "-:c"]);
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
    expect(studio.api.toastMessage).toBe("Saved “A”");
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
    await step(() => studio.api.openDoc("memo"));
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
      [() => studio.api.saveDrawing("B"), "Saved “B”"],
      [() => studio.api.openDrawing(idOf("A")), "Opened “A”. Choose the document again for your unsaved marks"],
    ] as const) {
      const full = refuse("QuotaExceededError");
      await step(() => add(message));
      await turn("hidden");
      if (message.startsWith("Saved")) full.mockRestore();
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
    expect(studio.api.toastMessage).toMatch(/^Saved “A”\. Older drawings could not be read/);
    expect(Object.values({ ...localStorage })).toContain("[{broken");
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
    await go(() => store.renameDrawing(idOf("A"), " B "));
    await draw("b");
    expect(marksOf("B")).toEqual(["-:a", "-:b"]);
    let undo = () => {};
    await go(() => {
      const gone = store.deleteDrawing(idOf("B"));
      if (gone.ok) undo = () => store.restoreDrawing(gone.deleted);
    });
    expect([stored(), studio.api.openDrawingId]).toEqual([[], null]);
    await go(undo);
    await draw("c");
    expect(marksOf("B")).toEqual(["-:a", "-:b", "-:c"]);
  });

  it("an edit does not bring a deleted drawing back", async () => {
    await start();
    await draw("a");
    await save("A");
    await go(() => store.renameDrawing(idOf("A"), "Present name"));
    await go(() => store.deleteDrawing(idOf("Present name")));
    await draw("b");
    expect(stored()).toEqual([]);
    expect(studio.api.toastMessage).toBe("Not saved: “Present name” was deleted");
  });
});
