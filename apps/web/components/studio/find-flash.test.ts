// @vitest-environment jsdom
// A match of Find flashes once: by the PDF's document (usePdfFind), without the studio's own outline over it.
import { createRect } from "@n-uf/doodl/shapes";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StudioProvider } from "@/components/providers";
import { useStudioController } from "./use-studio";

let studio: ReturnType<typeof useStudioController>;
let root: Root;
/** Every outline the studio showed. */
let outlines: unknown[];

function Studio() {
  studio = useStudioController();
  const { api, internal } = studio;
  if (api.flash) outlines.push(api.flash);
  const words = h("div", { className: "react-pdf__Page__textContent" }, h("span", null, "one lease, two leases"));
  const page = h("div", { className: "react-pdf__Page", "data-page-number": 1 }, words);
  return h("div", { ref: internal.cardRef }, h("div", { ref: internal.deskRef }, h("div", { className: "pcont", "data-pn": 1 }, page)));
}

const wait = (ms: number) => act(async () => void (await new Promise((done) => setTimeout(done, ms))));

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  // jsdom has no layout: everything has one size, and a letter is 10 px wide
  const box = (left: number, width: number) => ({ left, top: 0, width, height: 20, right: left + width, bottom: 20, x: left, y: 0 }) as DOMRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => box(0, 400));
  Range.prototype.getClientRects = function (this: Range) {
    return [box(this.startOffset * 10, (this.endOffset - this.startOffset) * 10)] as unknown as DOMRectList;
  };
  HTMLElement.prototype.scrollTo = vi.fn() as unknown as typeof HTMLElement.prototype.scrollTo;
  localStorage.clear();
  outlines = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(h(StudioProvider, null, h(Studio))));
  await act(async () => studio.api.openPdf("guide"));
  await act(async () => studio.internal.onPdfLoad(1));
  await act(async () => studio.internal.onTextLayer());
  await wait(400);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  delete (Range.prototype as Partial<Range>).getClientRects;
  delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("a match flashes by its document alone, and a mark still by the studio's outline", async () => {
  const ping = vi.spyOn(studio.internal.pdfDoc.effects!, "pingBounds");
  await act(async () => studio.api.find.setQuery("lease"));
  await wait(400);
  expect(studio.api.find.matches).toHaveLength(2);
  expect(ping).toHaveBeenCalledTimes(1);
  await act(async () => studio.api.find.next());
  expect(ping).toHaveBeenCalledTimes(2);
  // (it is still scrolled to)
  expect(HTMLElement.prototype.scrollTo).toHaveBeenCalled();
  expect(outlines).toEqual([]);

  const mark = createRect({ id: "a", x: 10, y: 10, width: 20, height: 20 });
  await act(async () => void studio.internal.pdfDoc.transact("Add", (tx) => tx.add("1", mark), { origin: "user" }));
  await act(async () => studio.api.hover("a"));
  expect(studio.api.flash).not.toBeNull();
});
