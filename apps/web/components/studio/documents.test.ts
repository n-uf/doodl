// @vitest-environment jsdom
// The Documents list with the real store of drawings; the rest of the studio is played by `Page`.
import { act, createElement as h, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioProvider, useStudio } from "@/components/providers";
import { DRAWINGS_KEY, type DrawingDocument } from "@/lib/drawings";
import { Documents } from "./documents";
import type { StudioApi } from "./types";

const LEASE: DrawingDocument = { kind: "file", name: "lease.pdf", fingerprint: "1" };
const record = (id: string, document: DrawingDocument = { kind: "web" }) => ({ id, name: id, version: 2, document, shapes: [], createdAt: 1, updatedAt: 1 });
const store = (...drawings: object[]) => localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings }));
const stored = (): string[] => JSON.parse(localStorage.getItem(DRAWINGS_KEY)!).drawings.map((d: { name: string }) => d.name);

let root: Root;
let api: StudioApi;
const calls = { picker: vi.fn(), openDrawing: vi.fn(), openDoc: vi.fn(), setDrawer: vi.fn() };

/** What the studio does for the list. */
function Page({ pdfs, unsaved }: { pdfs: string[]; unsaved: string[] }) {
  const { renameDrawing, deleteDrawing, restoreDrawing } = useStudio();
  const [naming, setNaming] = useState<StudioApi["naming"]>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [open, setOpen] = useState(pdfs);
  api = {
    doc: "memo",
    pdfDocs: open.map((name) => ({ id: name, name, own: true, document: { ...LEASE, name } })),
    activePdfId: open[0],
    openDrawingId: openId,
    naming,
    setNaming,
    unsavedKeys: new Set(unsaved),
    failingIds: new Set<string>(),
    textScale: 1,
    setDrawer: calls.setDrawer,
    openDoc: calls.openDoc,
    openDrawing: (id: string) => {
      calls.openDrawing(id);
      setOpenId(id);
    },
    closePdf: (id: string) => setOpen((was) => was.filter((name) => name !== id)),
    renameDrawing,
    deleteDrawing: (id: string) => {
      const gone = deleteDrawing(id);
      return gone.ok ? { id, deleted: gone.deleted, openOn: null } : null;
    },
    restoreDrawing: ({ deleted }: { deleted: Parameters<typeof restoreDrawing>[0] }) => restoreDrawing(deleted).ok,
    pdf: { openPicker: calls.picker },
  } as unknown as StudioApi;
  return h("section", { id: "studio" }, h("aside", { className: "sb" }, h(Documents, { api }), h("div", { className: "sbsplit" })));
}

const $ = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector)!;
const row = (id: string) => $(`[data-id="${id}"]`);
const names = () => [...document.querySelectorAll(".dw .nm")].map((el) => el.textContent);
const press = (el: Element) => act(async () => (el as HTMLElement).click());
const key = async (on: Element, init: KeyboardEventInit) => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  await act(async () => void on.dispatchEvent(e));
  return e;
};
const rename = async (id: string, to: string) => {
  await press(row(id).querySelector('[title="Rename"]')!);
  const field = row(id).querySelector<HTMLInputElement>(".ni")!;
  field.value = to;
  return field;
};
const remove = (id: string) => press(row(id).querySelector('[title="Delete"]')!);

async function start({ pdfs = [] as string[], unsaved = [] as string[] } = {}) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(h(StudioProvider, null, h(Page, { pdfs, unsaved }))));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  localStorage.clear();
  for (const call of Object.values(calls)) call.mockClear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the list", () => {
  it("has nothing but the documents before the first save", async () => {
    await start({ pdfs: ["lease.pdf"] });
    expect(document.querySelectorAll(".dc")).toHaveLength(2);
    expect(document.querySelectorAll(".dw, .dmo, .kids, .loose")).toHaveLength(0);
    expect($(".sr").textContent).toBe("");
  });

  it("marks what is open: the document, or its drawing", async () => {
    store(record("a"), record("b"));
    await start();
    const current = () => [...document.querySelectorAll("[aria-current]")].map((el) => el.textContent);
    expect(current()).toEqual(["doodl.n-uf.com"]);
    await press(row("a").querySelector(".o")!);
    expect(calls.openDrawing).toHaveBeenCalledWith("a");
    expect(current()).toEqual(["a"]);
    await press(row("a").querySelector(".o")!); // it is open
    expect(calls.openDrawing).toHaveBeenCalledTimes(1);
  });

  it("choosing a drawing or a document closes the drawer; renaming, deleting and Undo do not", async () => {
    store(record("a"));
    await start();
    await key(await rename("a", "New"), { key: "Enter" });
    await remove("a");
    await press(row("a").querySelector(".un")!);
    expect(calls.setDrawer).not.toHaveBeenCalled();
    await press(row("a").querySelector(".o")!);
    await press($('[data-key="web"] .o'));
    expect(calls.setDrawer.mock.calls).toEqual([[false], [false]]);
  });

  it("says which document has unsaved marks", async () => {
    await start({ unsaved: ["web"] });
    expect($(".dc.loose .o").getAttribute("aria-label")).toBe("doodl.n-uf.com, unsaved marks");
  });

  it("shows the newest of many, and all on request", async () => {
    store(...Array.from({ length: 20 }, (_, i) => record(`d${i + 1}`)));
    await start();
    expect(names()).toEqual(["d20", "d19", "d18"]);
    const more = $("[data-more]");
    expect(more.textContent).toBe("17 more");
    await press(more);
    expect([names().length, more.textContent, more.isConnected]).toEqual([20, "Fewer", true]);
    await press(more);
    expect(names()).toHaveLength(3);
  });

  it("folds a document's drawings away", async () => {
    store(record("a"));
    await start();
    await press($(".tw"));
    expect([names(), $(".tw").getAttribute("aria-expanded"), $(".tw").textContent]).toEqual([[], "false", "1"]);
  });

  it("keeps a closed PDF for its drawings; choosing it asks for the file", async () => {
    store(record("l", LEASE));
    await start({ pdfs: ["lease.pdf"] });
    await press($(".dx"));
    expect($(".gone .tag").textContent).toBe("NOT OPEN");
    expect(document.activeElement).toBe($(".gone .o"));
    await press($(".gone .o"));
    expect(calls.picker).toHaveBeenCalledTimes(1);
  });

  it("closing a PDF without drawings puts the focus on the row before", async () => {
    await start({ pdfs: ["lease.pdf"] });
    await press($(".dx"));
    expect(document.querySelectorAll(".dc")).toHaveLength(1);
    expect(document.activeElement).toBe($('[data-key="web"] .o'));
  });
});

describe("a name is typed in its row", () => {
  it("with the present one selected; Enter keeps the new one and goes back to the row", async () => {
    store(record("a"));
    await start();
    const field = await rename("a", "New");
    expect(document.activeElement).toBe(field);
    expect(row("a").classList.contains("nam")).toBe(true);
    await key(field, { key: "Enter", isComposing: true }); // it ends a word of an input method
    expect(stored()).toEqual(["a"]);
    await key(field, { key: "Enter" });
    expect([stored(), names()]).toEqual([["New"], ["New"]]);
    expect(document.activeElement).toBe(row("a").querySelector(".o"));
  });

  it("begins with F2 and a double click too", async () => {
    store(record("a"));
    await start();
    const o = row("a").querySelector<HTMLElement>(".o")!;
    await key(o, { key: "F2" });
    const field = row("a").querySelector<HTMLInputElement>(".ni")!;
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["a", 0, 1]);
    await key(field, { key: "Escape" });
    await act(async () => void o.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(document.activeElement).toBe(field);
  });

  it("Escape leaves the old one, and nothing else hears the key", async () => {
    store(record("a"));
    await start();
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    const field = await rename("a", "New");
    const e = await key(field, { key: "Escape" });
    window.removeEventListener("keydown", heard);
    expect([stored(), e.defaultPrevented, heard.mock.calls.length]).toEqual([["a"], true, 0]);
    expect(row("a").classList.contains("nam")).toBe(false);
    expect(document.activeElement).toBe(row("a").querySelector(".o"));
  });

  it("Ctrl/⌘+S, the tick and leaving the field keep it; an empty one changes nothing", async () => {
    store(record("a"));
    await start();
    const save = await key(await rename("a", "By key"), { key: "s", metaKey: true });
    expect([stored(), save.defaultPrevented]).toEqual([["By key"], true]);
    await rename("a", "By tick");
    await press($(".ok"));
    expect(stored()).toEqual(["By tick"]);
    const field = await rename("a", "By leaving");
    await act(async () => field.blur());
    expect([stored(), document.activeElement]).toEqual([["By leaving"], document.body]); // the focus went elsewhere by itself
    await key(await rename("a", "   "), { key: "Enter" });
    expect(stored()).toEqual(["By leaving"]);
  });
});

describe("a deleted drawing", () => {
  it("can be brought back in its row, with the focus on it", async () => {
    store(record("a"), record("b"), record("c"));
    await start();
    await remove("b");
    expect([stored(), names()]).toEqual([["a", "c"], ["c", "b", "a"]]);
    expect(row("b").querySelector<HTMLButtonElement>(".o")!.disabled).toBe(true);
    expect(document.activeElement).toBe(row("b").querySelector(".un"));
    expect($(".sr").textContent).toBe("Deleted b");
    await press(document.activeElement!);
    expect([stored().sort(), names()]).toEqual([["a", "b", "c"], ["c", "b", "a"]]);
    expect(document.activeElement).toBe(row("b").querySelector(".o"));
  });

  it("goes after a while, and the focus to the row that takes its place", async () => {
    store(record("a"), record("b"));
    await start();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // the row is neither under the pointer nor reached by the keyboard
    vi.spyOn(HTMLElement.prototype, "matches").mockReturnValue(false);
    await remove("b");
    await act(async () => void vi.advanceTimersByTime(5900));
    expect(names()).toEqual(["b", "a"]);
    await act(async () => void vi.advanceTimersByTime(200));
    expect(names()).toEqual(["a"]);
    expect(document.activeElement).toBe(row("a").querySelector(".o"));
    await remove("a"); // the last one
    await act(async () => void vi.advanceTimersByTime(6100));
    expect([names(), document.activeElement]).toEqual([[], $('[data-key="web"] .o')]);
    vi.restoreAllMocks();
  });

  it("stays while the pointer or the keyboard is on it", async () => {
    store(record("a"));
    await start();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const on = vi.spyOn(HTMLElement.prototype, "matches").mockReturnValue(true);
    await remove("a");
    await act(async () => void vi.advanceTimersByTime(20_000));
    expect(names()).toEqual(["a"]);
    on.mockReturnValue(false);
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(names()).toEqual([]);
    vi.restoreAllMocks();
  });

  it("that the browser refuses to delete stays as it is", async () => {
    store(record("a"));
    await start();
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("no", "QuotaExceededError");
    });
    await remove("a");
    full.mockRestore();
    expect([names(), row("a").classList.contains("dead")]).toEqual([["a"], false]);
  });
});
