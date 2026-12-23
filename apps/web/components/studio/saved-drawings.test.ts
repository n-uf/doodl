// @vitest-environment jsdom
// The studio's controller with its real provider, storage, canvas and page layers; only react-pdf is left out.
import type { DrawShape } from "@n-uf/doodl";
import { Doodl, PageAnnotationLayer } from "@n-uf/doodl-react";
import { act, createElement as h, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioProvider, useStudio } from "@/components/providers";
import { DRAWINGS_KEY } from "@/lib/drawings";
import { useStudioController } from "./use-studio";

interface StoredDrawing {
  id: string;
  name: string;
  document?: unknown;
  shapes: { page?: number; shape: DrawShape }[];
}

const PASSAGE = "doodl is a React annotation library with a vanilla TypeScript core. You draw shapes and highlight text on a canvas.";
const PAGES = 3;

const rect = (id: string, x = 10) => ({ id, type: "rect", x, y: 10, width: 20, height: 20, style: {} }) as unknown as DrawShape;
const marker = (text: string) =>
  ({ id: "h", type: "text-highlight", rects: [{ x: 1, y: 2, width: 30, height: 4 }], text, style: {} }) as unknown as DrawShape;
const old = (id: string, shapes: DrawShape[]) => ({ id, name: id, shapes, createdAt: 1, updatedAt: 1 });

const stored = (): StoredDrawing[] => JSON.parse(localStorage.getItem(DRAWINGS_KEY) ?? "[]");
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
        withTextLayer: true,
        textLayerContent: h("p", { "data-text-layer": "" }, PASSAGE),
        onShapesChange: internal.onMemoShapes,
        onHistoryChange: internal.onMemoHistory,
      }),
    ),
    h(
      "div",
      { key: `${internal.pdfFileKey}-${internal.pdfMarksKey}` },
      studio.api.pdf.pageCount > 0 &&
        Array.from({ length: PAGES }, (_, i) => i + 1).map((n) =>
          h(PageAnnotationLayer, {
            key: n,
            pageWidth: 600,
            pageHeight: 800,
            scale: 1,
            shapes: internal.annotations.get(n),
            controllerRef: internal.getPageRef(n),
            onShapesChange: (shapes) => internal.onPageShapes(n, shapes),
            onHistoryChange: (history) => internal.onPageHistory(n, history),
          }),
        ),
    ),
  );
}

/** Runs something as the visitor would, then lets the studio settle. */
async function go(run: () => unknown) {
  await act(async () => {
    await run();
  });
  await act(() => new Promise((done) => setTimeout(done, 5)));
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
const draw = (id: string, page?: number) =>
  go(() =>
    page === undefined
      ? studio.internal.doodlRef.current!.doodl!.addShape(rect(id))
      : studio.internal.getPageRef(page).current!.addShape(rect(id), { asEdit: true }),
  );
const save = (name: string) => go(() => studio.api.saveDrawing(name));
const idOf = (name: string) => stored().find((d) => d.name === name)!.id;
const open = (name: string) => go(() => studio.api.openDrawing(idOf(name)));
const onPage = () => studio.api.entries.map((e) => `${e.page ?? "-"}:${e.shape.id}`);
/** Another tab writes the list. */
const elsewhere = (list: unknown) =>
  go(() => {
    localStorage.setItem(DRAWINGS_KEY, typeof list === "string" ? list : JSON.stringify(list));
    window.dispatchEvent(new StorageEvent("storage", { key: DRAWINGS_KEY }));
  });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const context: unknown = new Proxy({}, { get: (_, name) => (name === "measureText" ? () => ({ width: 10 }) : () => context), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as null);
  localStorage.clear();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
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

  it("on the visitor's own PDF: asks for the file, and knows it by its content", async () => {
    await start();
    await openFile("lease.pdf", "%PDF lease");
    await draw("l", 2);
    await save("L");
    expect(localStorage.getItem(DRAWINGS_KEY)).not.toContain("%PDF");
    await start();
    expect(studio.api.openDrawing(idOf("L"))).toBe("needs-file");
    await openFile("lease.pdf", "%PDF another");
    expect(onPage()).toEqual([]);
    await go(() => studio.api.openDrawing(idOf("L")));
    expect(studio.api.toastMessage).toBe("Open “lease.pdf” to see this drawing");
    await openFile("renamed.pdf", "%PDF lease");
    expect(onPage()).toEqual(["2:l"]);
  });

  it("the undo history of what was on the page does not reach into the drawing", async () => {
    await start();
    for (const page of [undefined, 1]) {
      const name = `on page ${page}`;
      if (page) await openPdf("guide");
      await draw("a", page);
      await save(name);
      await openPdf("review");
      await (page ? openPdf("guide") : go(() => studio.api.openDoc("memo")));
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

  it("coming back to the document writes into no drawing", async () => {
    await start();
    await draw("a");
    await save("A");
    await openPdf("guide");
    await go(() => studio.api.openDoc("memo"));
    await draw("b");
    expect(onPage()).toEqual(["-:a", "-:b"]);
    expect(marksOf("A")).toEqual(["-:a"]);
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

describe("marks that are in no drawing", () => {
  it("are set aside when a drawing opens, and come back when the visitor chooses the document", async () => {
    await start();
    await draw("a");
    await save("A");
    await start();
    await draw("mine");
    await open("A");
    expect(onPage()).toEqual(["-:a"]);
    expect(studio.api.toastMessage).toMatch(/unsaved marks are kept/);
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
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify([old("Other", [rect("o")])])); // its event has not come yet
    await save("Mine");
    expect(stored().map((d) => d.name)).toEqual(["Other", "Mine"]);
  });

  it("the list follows the other tab", async () => {
    await start();
    await elsewhere([old("Other", [rect("o")])]);
    expect(store.drawings.map((d) => d.name)).toEqual(["Other"]);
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
  it("one with a long passage of the web document opens there; its record changes with the first edit", async () => {
    const list = [old("Web", [rect("a"), marker(PASSAGE.slice(0, 90))])];
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify(list));
    await start();
    await open("Web");
    expect(onPage()).toEqual(["-:a", "-:h"]);
    expect(stored()).toEqual(list);
    await draw("b");
    expect(stored()[0]).toMatchObject({ version: 2, document: { kind: "web" }, createdAt: 1 });
    expect(marksOf("Web")).toEqual(["-:a", "-:h", "-:b"]);
  });

  it("one that could be from any document is kept and not opened", async () => {
    const list = [old("Any", [rect("a")])];
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify(list));
    await start();
    expect(studio.api.documentOf(store.drawings[0]!)).toBeNull();
    await open("Any");
    expect(studio.api.toastMessage).toMatch(/document of this drawing is not known/);
    await draw("b");
    expect(onPage()).toEqual(["-:b"]);
    expect(stored()).toEqual(list);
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
    await go(() => store.deleteDrawing(idOf("A")));
    await draw("b");
    expect(stored()).toEqual([]);
    expect(studio.api.toastMessage).toBe("Not saved: “A” was deleted");
  });
});
