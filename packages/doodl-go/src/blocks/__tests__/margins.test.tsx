// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFreehand, createLine, createRect, createText, createTextMarkup } from "@n-uf/doodl/shapes";
import type { AnnotationShape } from "@n-uf/doodl-react";
import React, { act, createRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePdfMode } from "../../headless/__tests__/harness";
import { createMarkIndex, useMarkIndex } from "../../headless/mark-index";
import { useStudioController } from "../../headless/studio-controller";
import type { MarkEntry, MarkIndex, StudioController, StudioOptions } from "../../headless/types";
import { DataPanel } from "../data-panel";
import { MarginCard, type MarginCardProps } from "../margin-card";
import { MarginPeekBar, MarginRail, type MarginRailProps } from "../margin-rail";
import { MarginStream, type MarginStreamProps } from "../margin-stream";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LONG = "The margins hold what a reader has marked, ".repeat(5) + "to the last word.";
const box = (y: number, x = 40) => [{ x, y, width: 200, height: 14 }];
const SHAPES: Readonly<Record<string, readonly AnnotationShape[]>> = {
  "1": [
    createTextMarkup({ id: "hl", kind: "highlight", rects: box(40), text: "Iron gall ink bites the paper", style: { fill: "#f5c82e", stroke: "none" } }),
    createRect({ id: "box", x: 40, y: 200, width: 100, height: 50, text: "A drawn note", style: { fill: "none", stroke: "#2b5fa8" } }),
  ],
  "2": [
    createTextMarkup({ id: "ul", kind: "underline", rects: box(60), text: LONG, style: { fill: "none", stroke: "#b3322b" } }),
    createLine({ id: "arrow", start: { x: 10, y: 300 }, end: { x: 90, y: 340 }, endHead: "arrow", style: { stroke: "#b3322b" } }),
  ],
  "3": [createText({ id: "note", text: "Ask about the gall", x: 20, y: 20, fontSize: 13, fontFamily: "serif", locked: true, style: { fill: "#1f2a38" } })],
};
const READING = ["hl", "box", "ul", "arrow", "note"];

let host: HTMLDivElement;
let root: Root;
let studio: StudioController;
const writeText = vi.fn<(text: string) => Promise<void>>();
const saved: { blob: Blob; name: string }[] = [];

function Studio({ options, children }: { readonly options?: StudioOptions; readonly children: (controller: StudioController, index: MarkIndex) => ReactNode }): ReactNode {
  const controller = useStudioController(options);
  const index = useMarkIndex(controller.doc);
  React.useLayoutEffect(() => {
    studio = controller;
  });
  return <div className="dg-root">{children(controller, index)}</div>;
}
const PDF = fakePdfMode();
const show = (children: (controller: StudioController, index: MarkIndex) => ReactNode, options: StudioOptions = { pdf: PDF }): void =>
  act(() => root.render(<Studio options={options}>{children}</Studio>));
const fill = (shapes = SHAPES): void =>
  act(() => void studio.doc.transact("Add", (tx) => Object.entries(shapes).forEach(([pageId, list]) => list.forEach((shape) => tx.add(pageId, shape))), { recordHistory: false }));

const all = (selector: string): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(selector)];
const one = (selector: string): HTMLElement => {
  const found = host.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`No ${selector}`);
  return found;
};
const card = (id: string): HTMLElement => one(`[data-dg-mark-id="${id}"]`);
const named = (name: string, within: Element = host): HTMLButtonElement => {
  const found = [...within.querySelectorAll("button")].find((button) => (button.getAttribute("aria-label") ?? button.textContent) === name);
  if (!found) throw new Error(`No button "${name}"`);
  return found;
};
const cards = (): (string | undefined)[] => all(".dg-card").map((element) => element.dataset.dgMarkId);
const click = (element: Element): void => act(() => element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })) as unknown as void);
const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.activeElement!): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => void target.dispatchEvent(event));
  return event;
};
const focus = (element: HTMLElement): void => act(() => element.focus());
const type = (field: HTMLElement, value: string): void =>
  act(() => {
    const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const pointer = (element: Element, name: string, at: { clientX?: number; clientY?: number } = {}): void =>
  act(() => void element.dispatchEvent(new PointerEvent(name, { bubbles: true, pointerId: 1, isPrimary: true, ...at })));
const stops = (): HTMLElement[] => [...one(".dg-stream").querySelectorAll<HTMLElement>("*")].filter((element) => element.tabIndex === 0);
/** An element of a size in its own pixels, drawn at `scale`. */
const size = (element: HTMLElement, width: number, height: number, scale = 1): void => {
  Object.defineProperty(element, "offsetWidth", { value: width, configurable: true });
  Object.defineProperty(element, "offsetHeight", { value: height, configurable: true });
  element.getBoundingClientRect = () => new DOMRect(0, 0, width * scale, height * scale);
};

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  vi.stubGlobal("DOMRect", class { constructor(readonly x: number, readonly y: number, readonly width: number, readonly height: number) {} });
  saved.length = 0;
  let last: Blob;
  URL.createObjectURL = (blob) => ((last = blob as Blob), "blob:test");
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ blob: last, name: this.download });
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("MarginCard", () => {
  const entries = createMarkIndex({ pages: new Map(Object.entries(SHAPES)) }).byId;
  const get = (id: string, changes: Partial<MarkEntry> = {}): MarkEntry => ({ ...entries.get(id)!, ...changes });
  const render = (props: MarginCardProps): void => act(() => root.render(<MarginCard {...props} />));

  it("shows marked text on a specimen of the page, in the mark's own look", () => {
    render({ entry: get("hl"), isSelected: true, isCurrent: true, tabIndex: 0 });
    const article = one("article.dg-card");
    expect(article.getAttribute("role")).toBe("option");
    expect(article.getAttribute("aria-selected")).toBe("true");
    expect(article.getAttribute("aria-current")).toBe("true");
    expect(article.tabIndex).toBe(0);
    expect(article.style.getPropertyValue("--dg-tint")).toBe("#f5c82e");
    expect(one(".dg-chip").textContent).toBe("P1");
    expect(one(".dg-card-kind").textContent).toBe("Highlight");
    expect(one("p.dg-quote.dg-quote-chip > span").dataset.dgMark).toBe("text-highlight");
    expect(host.querySelector(".dg-thumb")).toBeNull();
    render({ entry: get("ul", { pageNumber: null }), isTree: true });
    expect(card("ul").getAttribute("role")).toBe("treeitem");
    expect(card("ul").style.getPropertyValue("--dg-tint")).toBe("#b3322b");
    expect(one(".dg-chip").textContent).toBe("Sheet");
  });

  it("draws the other marks in small, with the page's text on paper and typed text without", () => {
    render({ entry: get("box") });
    expect(one("svg.dg-thumb").getAttribute("viewBox")).toBe("0 0 54 38");
    expect(one(".dg-quote").className).toBe("dg-quote");
    render({ entry: get("box", { text: "under it", textSource: "text-layer" }) });
    expect(one(".dg-quote").className).toBe("dg-quote dg-quote-chip");
    render({ entry: get("arrow") });
    // The line, and the two sides of its head
    expect(one(".dg-thumb path").getAttribute("d")!.match(/M/g)).toHaveLength(2);
    expect(host.querySelector(".dg-quote")).toBeNull();
    const points = Array.from({ length: 2000 }, (_, i) => ({ x: i, y: (i * 7) % 50 }));
    const [ink] = createMarkIndex({ pages: new Map([["1", [createFreehand({ id: "ink", points, closed: false })]]]) }).entries;
    render({ entry: ink! });
    const numbers = one(".dg-thumb path").getAttribute("d")!.match(/-?[\d.]+/g)!.map(Number);
    expect(numbers.length).toBeLessThan(130);
    for (let i = 0; i < numbers.length; i += 2) {
      expect(numbers[i]!).toBeGreaterThanOrEqual(0);
      expect(numbers[i]!).toBeLessThanOrEqual(54);
      expect(numbers[i + 1]!).toBeGreaterThanOrEqual(0);
      expect(numbers[i + 1]!).toBeLessThanOrEqual(38);
    }
  });

  it("marks what is searched for, whatever is in the query", () => {
    render({ entry: get("hl", { text: "Cost (a+b) or COST" }), query: "cost" });
    expect(all("mark.dg-hit").map((hit) => hit.textContent)).toEqual(["Cost", "COST"]);
    render({ entry: get("hl", { text: "Cost (a+b) or COST" }), query: "(a+b)" });
    expect(all("mark.dg-hit").map((hit) => hit.textContent)).toEqual(["(a+b)"]);
    expect(one(".dg-quote").textContent).toBe("Cost (a+b) or COST");
    // On paper the stylesheet's colours, off it the theme's own, so that it shows in the dark too
    expect(one(".dg-hit").style.background).toBe("");
    render({ entry: get("note"), query: "gall" });
    expect(one(".dg-hit").style.background).toBe("var(--dg-ink)");
    expect(one(".dg-hit").style.color).toBe("var(--dg-panel)");
  });

  it("keeps to one line in the type tree", () => {
    render({ entry: get("hl"), isTree: true });
    expect(one(".dg-quote").dataset.dgClip).toBe("true");
    expect(card("hl").getAttribute("aria-expanded")).toBe("false");
    render({ entry: get("hl"), isTree: true, isExpanded: true });
    expect(one(".dg-quote").dataset.dgClip).toBeUndefined();
  });

  it("cuts a text of more than 140 characters, with a button for the rest", () => {
    const onActivate = vi.fn();
    render({ entry: get("hl", { text: "x".repeat(140) }), onActivate });
    expect(host.querySelector(".dg-card-more")).toBeNull();
    expect(one(".dg-quote").dataset.dgClip).toBeUndefined();
    render({ entry: get("hl", { text: "x".repeat(141) }), onActivate });
    expect(one(".dg-quote").dataset.dgClip).toBe("true");
    click(named("Show more"));
    expect(one(".dg-quote").dataset.dgClip).toBeUndefined();
    click(named("Show less"));
    expect(one(".dg-quote").dataset.dgClip).toBe("true");
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("always has its three buttons, which are no tab stops and do not activate the card", () => {
    const calls = { onActivate: vi.fn(), onCopy: vi.fn(), onLocate: vi.fn(), onDelete: vi.fn() };
    render({ entry: get("hl"), ...calls });
    for (const [name, call] of [["Copy", calls.onCopy], ["Locate", calls.onLocate], ["Delete", calls.onDelete]] as const) {
      expect(named(name).tabIndex).toBe(-1);
      expect(named(name).hasAttribute("aria-disabled")).toBe(false);
      click(named(name));
      expect(call).toHaveBeenCalledTimes(1);
    }
    expect(calls.onActivate).not.toHaveBeenCalled();
    click(card("hl"));
    expect(calls.onActivate).toHaveBeenCalledTimes(1);
  });

  it("does not delete what is read-only, locked or cannot be deleted", () => {
    const onDelete = vi.fn();
    const pinned = { ...SHAPES["1"]![1]!, behavior: { persisted: true, selectable: true, editable: true, tracked: true, deletable: false, zOrder: 0, styleMode: "normal" } } as AnnotationShape;
    for (const props of [{ entry: get("hl"), readOnly: true }, { entry: get("note") }, { entry: get("box", { shape: pinned }) }]) {
      render({ ...props, onDelete });
      expect(named("Delete").getAttribute("aria-disabled")).toBe("true");
      expect(named("Delete").disabled).toBe(false);
      click(named("Delete"));
    }
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("has room for the host's note and buttons, whose clicks are the host's", () => {
    const onActivate = vi.fn();
    render({ entry: get("hl"), onActivate, renderNote: ({ id }) => <button>{`Reply to ${id}`}</button>, renderActions: () => <button>Share</button> });
    click(named("Reply to hl"));
    click(named("Share", one(".dg-card-actions")));
    expect(onActivate).not.toHaveBeenCalled();
  });
});

describe("MarginStream", () => {
  const search = createRef<HTMLInputElement>();
  const list = createRef<HTMLDivElement>();
  const render = (props: Partial<MarginStreamProps> = {}, options?: StudioOptions): void => {
    show((controller, index) => <MarginStream controller={controller} index={index} searchInputRef={search} streamRef={list} {...props} />, options);
    if (!studio.doc.getPageSnapshot("1").length) fill();
  };

  it("goes by page in reading order, and says which page is shown", () => {
    render();
    expect(list.current).toBe(one('.dg-stream[data-dg-order="reading"][role="listbox"]'));
    expect(cards()).toEqual(READING);
    expect(all(".dg-stream-group-name").map((name) => name.textContent)).toEqual(["Page 1", "Page 2", "Page 3"]);
    expect(one("h2.dg-stream-summary").textContent).toBe("5 marks");
    act(() => studio.doc.setActivePage("2"));
    expect(all('[data-dg-current="true"]').map((page) => page.firstChild!.textContent)).toEqual(["Page 2"]);
  });

  it("goes by type in a tree whose branches fold, one or all", () => {
    render();
    expect(named("Expand all").parentElement!.style.visibility).toBe("hidden");
    click(named("Type"));
    expect(named("Type").getAttribute("aria-pressed")).toBe("true");
    expect(one('.dg-stream[data-dg-order="type"]').getAttribute("role")).toBe("tree");
    expect(named("Expand all").parentElement!.style.visibility).toBe("visible");
    const heads = () => all("button.dg-stream-group");
    const open = () => heads().map((head) => head.getAttribute("aria-expanded"));
    expect(heads().map((head) => head.querySelector(".dg-stream-group-name")!.textContent)).toEqual(["Highlight", "Underline", "Text", "Line / Arrow", "Shapes"]);
    expect(one(".dg-stream-group > .dg-twisty")).toBeTruthy();
    expect(open()).toEqual(Array(5).fill("true"));
    click(heads()[0]!);
    expect(open()[0]).toBe("false");
    expect(card("hl").closest<HTMLElement>(".dg-stream-cards")!.style.visibility).toBe("hidden");
    click(named("Collapse all"));
    expect(open()).toEqual(Array(5).fill("false"));
    click(named("Expand all"));
    expect(open()).toEqual(Array(5).fill("true"));
  });

  it("searches text, kind and page in any case, and opens a card whose hit is far down", () => {
    render();
    type(search.current!, "GALL");
    expect(cards()).toEqual(["hl", "note"]);
    expect(one("h2").textContent).toBe("2 of 5 marks");
    expect(all(".dg-hit").map((hit) => hit.textContent)).toEqual(["gall", "gall"]);
    type(search.current!, "arrow");
    expect(cards()).toEqual(["arrow"]);
    for (const query of ["p2", "Page 2", "2"]) {
      type(search.current!, query);
      expect(cards()).toEqual(["ul", "arrow"]);
    }
    expect(one(".dg-quote").dataset.dgClip).toBe("true");
    type(search.current!, "last word");
    expect(one(".dg-quote").dataset.dgClip).toBeUndefined();
    type(search.current!, "nowhere");
    expect(one(".dg-empty > .dg-empty-title").textContent).toBe("No mark matches");
    expect(one(".dg-stream").hasAttribute("role")).toBe(false);
    type(search.current!, "");
    expect(cards()).toEqual(READING);
  });

  it("has one tab stop, through keys, folding, searching and the other order", () => {
    render();
    const check = (focused?: string): void => {
      expect(stops()).toHaveLength(1);
      if (focused) expect(document.activeElement).toBe(card(focused));
    };
    check();
    focus(card("hl"));
    for (const [key, id] of [["ArrowDown", "box"], ["End", "note"], ["ArrowDown", "note"], ["ArrowUp", "arrow"], ["Home", "hl"]] as const) {
      expect(press(key).defaultPrevented).toBe(true);
      check(id);
      expect(stops()).toEqual([card(id)]);
    }
    click(named("Type"));
    check();
    const [head] = all("button.dg-stream-group");
    focus(head!);
    press("ArrowLeft");
    expect(head!.getAttribute("aria-expanded")).toBe("false");
    press("ArrowDown");
    expect(document.activeElement!.textContent).toContain("Underline");
    check();
    press("ArrowDown");
    check("ul");
    press("ArrowRight");
    expect(card("ul").getAttribute("aria-expanded")).toBe("true");
    click(named("Collapse all"));
    check();
    type(search.current!, "gall");
    check();
    type(search.current!, "nowhere");
    expect(stops()).toHaveLength(0);
  });

  it("goes to a mark, copies it, and leaves keys with a modifier or of a field alone", async () => {
    render({ renderNote: ({ id }) => id === "hl" && <textarea className="reply" /> });
    focus(card("ul"));
    press("Enter");
    expect(studio.doc.getSelection().ids).toEqual(["ul"]);
    expect(card("ul").getAttribute("aria-current")).toBe("true");
    expect(press("c", { metaKey: true }).defaultPrevented).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
    await act(async () => void press("c"));
    expect(writeText).toHaveBeenCalledWith(LONG);
    expect(named("Copied", card("ul"))).toBeTruthy();
    const reply = one("textarea.reply");
    focus(reply);
    expect(press("Backspace").defaultPrevented).toBe(false);
    expect(press("c").defaultPrevented).toBe(false);
    expect(cards()).toEqual(READING);
    // A line has no text to copy
    expect(named("Copy", card("arrow")).getAttribute("aria-disabled")).toBe("true");
  });

  it("moves the focus on before it deletes, so that the page never has it", () => {
    render();
    act(() => studio.doc.transact("Unlock", (tx) => tx.update("note", { locked: false }), { recordHistory: false }) as unknown as void);
    const seen: (Element | null)[] = [];
    const stop = studio.doc.on("change", () => seen.push(document.activeElement));
    focus(card("ul"));
    press("Delete");
    expect(cards()).toEqual(["hl", "box", "arrow", "note"]);
    expect(document.activeElement).toBe(card("arrow"));
    press("Backspace");
    expect(document.activeElement).toBe(card("note"));
    press("Delete");
    expect(document.activeElement).toBe(card("box"));
    click(named("Delete", card("hl")));
    expect(document.activeElement).toBe(card("box"));
    click(named("Delete", card("box")));
    expect(cards()).toEqual([]);
    expect(document.activeElement).toBe(search.current);
    expect(one(".dg-empty-title").textContent).toBe("No marks yet");
    // (already at the time of the change, not after it)
    expect(seen).toHaveLength(5);
    for (const element of seen) expect(element).not.toBe(document.body);
    stop();
  });

  it("goes to the next branch when the last mark of one is deleted", () => {
    render({ defaultOrder: "type" });
    focus(card("hl"));
    press("Delete");
    expect(document.activeElement!.className).toBe("dg-stream-group");
    expect(document.activeElement!.textContent).toContain("Underline");
    expect(stops()).toEqual([document.activeElement]);
  });

  it("keeps the focus in the list when a mark goes without it, by an undo for instance", () => {
    render();
    focus(card("box"));
    act(() => studio.doc.transact("Remote", (tx) => tx.remove("box"), { origin: "sync" }) as unknown as void);
    expect(document.activeElement).toBe(card("ul"));
    act(() => search.current!.focus());
    act(() => studio.doc.transact("Remote", (tx) => tx.remove("ul"), { origin: "sync" }) as unknown as void);
    expect(document.activeElement).toBe(search.current);
  });

  it("deletes nothing that is locked, and nothing of a read-only document", () => {
    render();
    focus(card("note"));
    expect(press("Delete").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(card("note"));
    act(() => studio.doc.setReadOnly(true));
    focus(card("hl"));
    press("Delete");
    click(named("Delete", card("hl")));
    expect(cards()).toEqual(READING);
    expect(all('.dg-card [aria-label="Delete"]').every((button) => button.getAttribute("aria-disabled") === "true")).toBe(true);
  });

  it("makes one step of undo of a delete", () => {
    render();
    focus(card("hl"));
    press("Delete");
    act(() => studio.doc.setActivePage("1"));
    act(() => void studio.undo());
    expect(cards()).toEqual(READING);
  });
});

describe("DataPanel", () => {
  const render = (): void => {
    show((controller) => <DataPanel controller={controller} />);
    fill();
  };
  const field = (): HTMLTextAreaElement => one("textarea.dg-code") as HTMLTextAreaElement;

  it("follows the document until somebody types", () => {
    render();
    expect(field().getAttribute("aria-label")).toBe("Annotations JSON");
    expect(field().value).toBe(studio.exportJSON());
    expect(named("Import").getAttribute("aria-disabled")).toBe("true");
    type(field(), "mine");
    act(() => studio.doc.transact("Remove", (tx) => tx.remove("hl")) as unknown as void);
    expect(field().value).toBe("mine");
    click(named("Revert"));
    expect(field().value).toBe(studio.exportJSON());
    expect(field().value).not.toContain("Iron gall");
  });

  it("says in place what is wrong with a text, and keeps both", () => {
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    render();
    const before = studio.exportJSON();
    type(field(), "{ not json");
    click(named("Import"));
    expect(one('p.dg-error[role="alert"]').textContent).not.toBe("");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().value).toBe("{ not json");
    expect(studio.exportJSON()).toBe(before);
    expect(alert).not.toHaveBeenCalled();
    type(field(), "{ not json either");
    expect(host.querySelector(".dg-error")).toBeNull();
  });

  it("imports as one step of undo", () => {
    render();
    const before = studio.exportJSON();
    type(field(), before.replace("Iron gall ink", "Walnut ink"));
    click(named("Import"));
    expect(studio.doc.getShape("hl")!.text).toBe("Walnut ink bites the paper");
    expect(one('.dg-status[role="status"]').textContent).toBe("Imported.");
    act(() => studio.doc.setActivePage("1"));
    act(() => void studio.undo());
    expect(studio.exportJSON()).toBe(before);
    expect(field().value).toBe(before);
  });

  it("imports nothing into a read-only document", () => {
    render();
    act(() => studio.doc.setReadOnly(true));
    const before = studio.exportJSON();
    type(field(), before.replace("Iron gall ink", "Walnut ink"));
    expect(named("Import").getAttribute("aria-disabled")).toBe("true");
    click(named("Import"));
    expect(studio.exportJSON()).toBe(before);
  });

  it("does not take a draft into the other mode's document", () => {
    render();
    type(field(), "mine");
    act(() => studio.setMode("text"));
    expect(field().value).toBe(studio.exportJSON("text"));
  });

  it("copies and saves", async () => {
    render();
    await act(async () => click(named("Copy JSON")));
    expect(writeText).toHaveBeenCalledWith(studio.exportJSON());
    expect(one(".dg-status").textContent).toBe("Copied.");
    click(named("Download"));
    await act(async () => click(named("SVG")));
    expect(saved.map(({ name }) => name)).toEqual(["annotations.json", "annotations-1.svg"]);
    expect(saved[1]!.blob.type).toBe("image/svg+xml");
    writeText.mockRejectedValueOnce(new Error("denied"));
    await act(async () => click(named("Copy JSON")));
    expect(one(".dg-status").textContent).toBe("Not copied: denied");
  });
});

describe("MarginRail", () => {
  const onWidthChange = vi.fn<(width: number) => void>();
  const onResizingChange = vi.fn<(isResizing: boolean) => void>();
  const render = (props: Partial<MarginRailProps> = {}, options?: StudioOptions): void => {
    show(
      (controller, index) => (
        <MarginRail controller={controller} index={index} tier={{ width: "xl", height: "tall" }} width={356} onWidthChange={onWidthChange} onResizingChange={onResizingChange} {...props} />
      ),
      options
    );
    fill();
  };
  beforeEach(() => {
    onWidthChange.mockReset();
    onResizingChange.mockReset();
  });
  const tabs = (): HTMLElement[] => all('.dg-tabs > [role="tablist"] > [role="tab"]');
  const selected = (): string[] => tabs().filter((tab) => tab.getAttribute("aria-selected") === "true").map((tab) => tab.textContent!);

  it("puts the resizer beside the margins, both in the grid", () => {
    render();
    expect([...one(".dg-root").children].map((child) => child.className)).toEqual(["dg-resizer", "dg-margins"]);
    expect(one("aside.dg-margins").getAttribute("aria-label")).toBe("Margins");
    const resizer = one('.dg-resizer[role="separator"]');
    expect(["orientation", "valuemin", "valuemax", "valuenow"].map((name) => resizer.getAttribute(`aria-${name}`))).toEqual(["vertical", "260", "520", "356"]);
    expect(resizer.tabIndex).toBe(0);
  });

  it("has a tab for each view, and the host's", () => {
    render({ extraTabs: [{ id: "history", label: "History", render: ({ controller, tier }) => <p className="mine">{`${controller.mode} ${tier.width}`}</p> }] });
    expect(tabs().map((tab) => tab.textContent)).toEqual(["Margins", "Data", "Keys", "History"]);
    expect(one('[role="tabpanel"] .dg-stream')).toBeTruthy();
    click(tabs()[1]!);
    expect(one('[role="tabpanel"] .dg-code')).toBeTruthy();
    expect(studio.marginsTab).toBe("data");
    focus(tabs()[1]!);
    press("ArrowRight");
    expect(selected()).toEqual(["Keys"]);
    expect(document.activeElement).toBe(tabs()[2]);
    expect(one('[role="tabpanel"] .dg-keys')).toBeTruthy();
    press("End");
    expect(one(".mine").textContent).toBe("pdf xl");
    press("ArrowRight");
    expect(selected()).toEqual(["Margins"]);
    expect(tabs().filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
    expect(one('[role="tabpanel"]').getAttribute("aria-labelledby")).toBe(tabs()[0]!.id);
    // A list of tabs has nothing else in it: the button is beside it, in the same row
    expect([...one('[role="tablist"]').children].every((child) => child.getAttribute("role") === "tab")).toBe(true);
    expect(named("Close margins").parentElement).toBe(one(".dg-tabs"));
    click(named("Close margins"));
    expect(studio.marginsOpen).toBe(false);
  });

  describe("a text that was typed in the Data tab", () => {
    const field = (): HTMLTextAreaElement => one("textarea.dg-code") as HTMLTextAreaElement;
    const open = (label: string): void => click(tabs().find((tab) => tab.textContent === label)!);
    /** To another tab, which takes the panel away, and back. */
    const goBy = (label: string): void => {
      open(label);
      expect(host.querySelector(".dg-code")).toBeNull();
      open("Data");
    };

    it("is still there after another tab, with what was wrong with it", () => {
      render();
      open("Data");
      type(field(), "{ not json");
      goBy("Keys");
      expect([field().value, host.querySelector(".dg-error")]).toEqual(["{ not json", null]);
      expect(named("Import").getAttribute("aria-disabled")).toBeNull();
      click(named("Import"));
      const problem = one(".dg-error").textContent;
      expect(problem).not.toBe("");
      goBy("Margins");
      expect([field().value, one(".dg-error").textContent, field().getAttribute("aria-invalid")]).toEqual(["{ not json", problem, "true"]);
      // The whole margins go too, in a layout of the host's
      show(() => null);
      render();
      expect(field().value).toBe("{ not json");
    });

    it("is gone once it is imported, reverted or typed back", () => {
      render();
      open("Data");
      const walnut = studio.exportJSON().replace("Iron gall ink", "Walnut ink");
      type(field(), walnut);
      goBy("Keys");
      click(named("Import"));
      expect(studio.doc.getShape("hl")!.text).toBe("Walnut ink bites the paper");
      goBy("Keys");
      expect([field().value, named("Import").getAttribute("aria-disabled")]).toEqual([studio.exportJSON(), "true"]);
      type(field(), "mine");
      goBy("Margins");
      click(named("Revert"));
      goBy("Margins");
      expect(field().value).toBe(studio.exportJSON());
      type(field(), "mine");
      type(field(), studio.exportJSON());
      goBy("Keys");
      // (it follows the document again)
      act(() => studio.doc.transact("Remove", (tx) => tx.remove("hl")) as unknown as void);
      expect(field().value).not.toContain("Walnut");
    });

    it("is of its document alone, in each mode", () => {
      render();
      open("Data");
      type(field(), "of the PDF");
      act(() => studio.setMode("text"));
      expect(field().value).toBe(studio.exportJSON("text"));
      type(field(), "of the sheet");
      act(() => studio.setMode("pdf"));
      expect(field().value).toBe("of the PDF");
      goBy("Keys");
      act(() => studio.setMode("text"));
      expect(field().value).toBe("of the sheet");
      click(named("Revert"));
      act(() => studio.setMode("pdf"));
      expect(field().value).toBe("of the PDF");
    });
  });

  it("keeps the order of the marks while another tab is open, and gives the host's notes the studio", () => {
    render({ renderNote: ({ id }, { tier }) => <i className="mine">{`${id} ${tier.height}`}</i> });
    expect(one(".mine").textContent).toBe("hl tall");
    click(named("Type"));
    click(tabs()[1]!);
    click(tabs()[0]!);
    expect(one(".dg-stream").dataset.dgOrder).toBe("type");
  });

  it("changes the width with keys, within its limits", () => {
    render();
    const resizer = one(".dg-resizer");
    for (const key of ["ArrowLeft", "ArrowRight", "Home", "End"]) expect(press(key, {}, resizer).defaultPrevented).toBe(true);
    expect(press("ArrowUp", {}, resizer).defaultPrevented).toBe(false);
    expect(onWidthChange.mock.calls.flat()).toEqual([372, 340, 260, 520]);
    onWidthChange.mockReset();
    // The stylesheet holds it at 300: the next step is from there
    size(one(".dg-margins-inner"), 300, 600);
    press("ArrowRight", {}, resizer);
    expect(onWidthChange).toHaveBeenLastCalledWith(284);
  });

  it("follows the pointer in its own pixels, also in a studio that is scaled", () => {
    render();
    const resizer = one(".dg-resizer");
    size(one(".dg-margins-inner"), 356, 600, 0.5);
    pointer(resizer, "pointermove", { clientX: 10 });
    expect(onWidthChange).not.toHaveBeenCalled();
    pointer(resizer, "pointerdown", { clientX: 500 });
    pointer(resizer, "pointermove", { clientX: 480 });
    expect(onWidthChange).toHaveBeenLastCalledWith(396);
    pointer(resizer, "pointermove", { clientX: 100 });
    expect(onWidthChange).toHaveBeenLastCalledWith(520);
    pointer(resizer, "pointermove", { clientX: 900 });
    expect(onWidthChange).toHaveBeenLastCalledWith(260);
    pointer(resizer, "pointerup");
    pointer(resizer, "pointermove", { clientX: 450 });
    expect(onWidthChange).toHaveBeenCalledTimes(3);
    expect(onResizingChange.mock.calls.flat()).toEqual([true, false]);
  });

  it("closes the sheet of a phone with a swipe down, and not with a short one", () => {
    render({}, { pdf: PDF, defaultMarginsOpen: true });
    const [grab, sheet] = [one(".dg-grab"), one(".dg-margins")];
    size(sheet, 400, 500);
    const swipe = (to: number, end = "pointerup"): void => {
      pointer(grab, "pointerdown", { clientY: 100 });
      pointer(grab, "pointermove", { clientY: to });
      expect(sheet.style.transform).toBe(`translateY(${Math.max(to - 100, 0)}px)`);
      pointer(grab, end, { clientY: to });
      expect(sheet.style.transform).toBe("");
    };
    swipe(130);
    swipe(40);
    swipe(300, "pointercancel");
    expect(studio.marginsOpen).toBe(true);
    swipe(220);
    expect(studio.marginsOpen).toBe(false);
  });

  it("never moves a control when a state changes: the classes and their order stay", () => {
    render();
    const controls = (): string[] => all(".dg-stream-head button, .dg-stream-head input, .dg-tabs button").map((control) => `${control.className} ${control.getAttribute("aria-label") ?? control.textContent}`);
    const before = controls();
    click(named("Type"));
    expect(controls()).toEqual(before);
    type(one(".dg-field"), "gall");
    expect(controls()).toEqual(before);
  });
});

describe("MarginPeekBar", () => {
  it("shows the mark the reader is at, and opens the margins", () => {
    show((controller, index) => <MarginPeekBar controller={controller} index={index} />, { pdf: PDF, defaultMarginsTab: "keys" });
    const note = (): HTMLElement => one("div.dg-peek > button.dg-btn.dg-peek-note");
    expect(note().textContent).toBe("No marks yet");
    fill();
    expect(note().textContent).toBe("P1Iron gall ink bites the paper");
    expect(one(".dg-peek-note > .dg-quote-chip > [data-dg-mark]").dataset.dgMark).toBe("text-highlight");
    act(() => studio.doc.setActivePage("3"));
    expect(note().textContent).toBe("P3Ask about the gall");
    act(() => void studio.doc.select(["arrow"]));
    expect(note().textContent).toBe("P2Arrow");
    click(note());
    expect(studio.marginsOpen).toBe(true);
    expect(studio.marginsTab).toBe("margins");
  });
});

describe("the sources", () => {
  const FILES = ["margin-card", "margin-stream", "data-panel", "margin-rail"];
  const BLOCKS = join(dirname(fileURLToPath(import.meta.url)), "..");
  const read = (name: string): string => readFileSync(join(BLOCKS, `${name}.tsx`), "utf8");

  it.each(FILES)("%s has no way to a PDF package or a stylesheet", (name) => {
    // It and all it takes from this package
    const seen = new Map<string, string>();
    const visit = (module: string): void => {
      const path = [".tsx", ".ts"].map((end) => module + end).find((file) => existsSync(file));
      if (!path) throw new Error(`No ${module}`);
      if (seen.has(path)) return;
      const code = readFileSync(path, "utf8");
      seen.set(path, code);
      for (const [, from] of code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["']([^"']+)["']/g)) {
        expect(from, path).not.toMatch(/doodl-react-pdf|react-pdf|pdfjs|(?:^|\/)pdf(?:\/|$)|\.css$/);
        if (from!.startsWith(".")) visit(join(dirname(path), from!));
      }
    };
    visit(join(BLOCKS, name));
    expect(seen.size).toBeGreaterThan(3);
  });

  it.each(FILES)("%s keeps to the studio's own box", (name) => {
    const code = read(name);
    expect(code.split("\n")[0]).toBe('"use client";');
    expect(code).not.toMatch(/position:\s*["']?fixed|outline:\s*["']?(?:none|0)|\d(?:d|s|l)?vh\b|\balert\(|\sdisabled=/);
  });

  it("gives each element a class of the studio", () => {
    show((controller, index) => <MarginRail controller={controller} index={index} tier={{ width: "xl", height: "tall" }} width={356} onWidthChange={() => {}} />);
    fill();
    const loose = (): string[] => all(".dg-root *").filter((element) => !element.closest("svg.dg-icon") && !/(?:^|\s)dg-/.test(element.getAttribute("class") ?? "")).map((element) => element.outerHTML.slice(0, 80));
    expect(loose()).toEqual([]);
    click(named("Type"));
    expect(loose()).toEqual([]);
    for (const name of ["Data", "Keys"]) {
      click(named(name));
      expect(loose()).toEqual([]);
    }
  });
});
