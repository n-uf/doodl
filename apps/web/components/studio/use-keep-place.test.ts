import { describe, expect, it } from "vitest";
import { keepPlace, placeAt, scrollToPlace, type Span } from "./use-keep-place";
import { HANDHELD_QUERY, PHONE_QUERY } from "./use-media-query";

const at = (blocks: readonly Span[], line: number) => placeAt(blocks.length, (i) => blocks[i]!, line);

describe("a place in the document", () => {
  const blocks: Span[] = [
    { top: -300, bottom: -200 },
    { top: 0, bottom: 0 }, // not drawn
    { top: -180, bottom: 20 },
    { top: 40, bottom: 90 },
  ];
  it("is the block at the line, and how far into it", () => {
    expect(at(blocks, -20)).toEqual({ index: 2, part: 0.8, gap: 0 });
  });
  it("is the next block, when the line lies between two", () => {
    expect(at(blocks, 30)).toEqual({ index: 3, part: 0, gap: 10 });
  });
  it("is the last one, with the space under it, at the very end", () => {
    const place = at(blocks, 120)!;
    expect(place).toEqual({ index: 3, part: 1, gap: -30 });
    expect(scrollToPlace(blocks[3]!, place, 120)).toBe(0);
  });
  it("is the inner one of a block in a block", () => {
    const nested = [{ top: 0, bottom: 300 }, { top: 10, bottom: 80 }, { top: 90, bottom: 290 }];
    expect(at(nested, 100)).toMatchObject({ index: 2 });
  });
  it("is none without a block that is drawn", () => {
    expect(at([], 0)).toBeNull();
    expect(at([{ top: 0, bottom: 0 }, { top: 0, bottom: 0 }], 0)).toBeNull();
  });
  it("is found again after the text has wrapped anew", () => {
    const place = at(blocks, -20)!;
    const wrapped = { top: 500, bottom: 620 };
    const by = scrollToPlace(wrapped, place, 8);
    expect(at([{ top: wrapped.top - by, bottom: wrapped.bottom - by }], 8)!.part).toBeCloseTo(place.part);
    expect(scrollToPlace(blocks[2]!, place, -20)).toBeCloseTo(0);
  });
  it("takes a few measures, not one of every block", () => {
    let measured = 0;
    const box = (i: number) => (measured++, { top: i * 40, bottom: i * 40 + 30 });
    expect(placeAt(1000, box, 20_010)).toEqual({ index: 500, part: 1 / 3, gap: 0 });
    expect(measured).toBeLessThan(40);
  });
});

/**
 * A window with a document in a desk, without a browser: blocks whose height follows the width (as text does, or a page
 * once it is fitted), a scroll place that is cut as a browser cuts it, and the events of a frame in the browser's order.
 */
function studio({ doc = "memo", blocks = 60, blockHeight = (width: number) => 40_000 / width } = {}) {
  const win = new EventTarget() as EventTarget & Record<string, unknown>;
  const size = { width: 390, height: 844 };
  let clock = 0;
  let heightFor = blockHeight(390);
  let top = 0;
  let noted: (() => void)[] = [];
  /** A `scroll` waits for the next frame. */
  let scrolled = false;
  const sideways = () => size.width > 640 && size.width <= 960 && size.height <= 500;
  const matches = (query: string) => (query === PHONE_QUERY ? size.width <= 640 : query === HANDHELD_QUERY && (size.width <= 640 || sideways()));
  const deskHeight = () => (sideways() ? size.height - 16 : size.height - 158);
  const most = () => Math.max(0, blocks * heightFor - deskHeight());
  /** The browser's own cut, whenever it lays the page out. */
  const cut = () => {
    if (top <= most()) return;
    top = most();
    scrolled = true;
  };
  const block = (i: number) => ({
    getBoundingClientRect: () => {
      cut();
      return { top: i * heightFor - top, bottom: (i + 1) * heightFor - top, height: heightFor };
    },
  });
  const all = Array.from({ length: blocks }, (_, i) => block(i));
  const desk = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ top: 0, bottom: deskHeight() }),
    querySelectorAll: () => all,
    firstElementChild: {},
    scrollTop: 0,
  });
  Object.defineProperty(desk, "scrollTop", {
    get: () => (cut(), top),
    set: (v: number) => {
      const to = Math.min(Math.max(0, v), most());
      if (to !== top) scrolled = true;
      top = to;
    },
  });
  Object.assign(win, {
    matchMedia: (query: string) => Object.defineProperty(new EventTarget(), "matches", { get: () => matches(query) }),
    ResizeObserver: class {
      constructor(run: () => void) {
        noted.push(run);
      }
      observe() {}
      disconnect() {
        noted = [];
      }
    },
    performance: { now: () => clock },
    setTimeout: () => 0,
    clearTimeout: () => {},
  });
  Object.defineProperty(win, "innerWidth", { get: () => size.width });
  const root = { ownerDocument: { defaultView: win }, dataset: { doc }, querySelector: () => null, setAttribute() {}, removeAttribute() {} };
  const stop = keepPlace(root as unknown as HTMLElement, desk as unknown as HTMLElement);

  /** A frame: what waits is told, then the page is laid out, then the observers hear of a new size. */
  const frame = ({ resized = false, observed = false } = {}) => {
    clock += 16;
    if (resized) win.dispatchEvent(new Event("resize"));
    if (scrolled) {
      scrolled = false;
      desk.dispatchEvent(new Event("scroll"));
    }
    if (observed) for (const run of noted) run();
  };
  return {
    stop,
    frame,
    wait: (ms: number) => void (clock += ms),
    end: () => most(),
    place: () => top / heightFor,
    /** Text wraps at once, and the browser lays out (and cuts) before the frame's events. */
    turn(width: number, height: number, { fitsLater = 0 } = {}) {
      Object.assign(size, { width, height });
      if (!fitsLater) heightFor = blockHeight(width);
      cut();
      frame({ resized: true, observed: true });
      // a PDF gets its new scale from a script, frames later, and the page is laid out before the next `scroll` is told
      for (let i = 1; i <= fitsLater; i++) {
        if (i === fitsLater) {
          heightFor = blockHeight(width);
          cut();
        }
        frame({ observed: i === fitsLater });
      }
      frame();
      frame();
    },
    scrollTo(y: number) {
      desk.scrollTop = y;
      frame();
    },
    hand: (type: string, more: object = {}) => {
      const event = new Event(type);
      for (const [name, value] of Object.entries(more)) Object.defineProperty(event, name, { value });
      win.dispatchEvent(event);
    },
  };
}

describe("a turn", () => {
  it("shows the same place, and brings the old one back", () => {
    const page = studio();
    page.scrollTo(20 * (40_000 / 390) + 30);
    const place = page.place();
    page.turn(844, 390);
    expect(page.place()).toBeCloseTo(place, 5);
    page.wait(5000);
    page.turn(390, 844);
    expect(page.place()).toBeCloseTo(place, 5);
  });

  it("near the end of the document, which the browser cuts first, brings the old place back too", () => {
    const page = studio();
    page.scrollTo(page.end() - 5);
    const place = page.place();
    page.turn(844, 390);
    // as far as it goes there: the last block stands at the bottom
    expect(page.place()).toBeLessThan(place);
    page.wait(5000);
    page.turn(390, 844);
    expect(page.place()).toBeCloseTo(place, 5);
  });

  it("deep in a PDF, whose pages are fitted frames later, keeps the page", () => {
    // the page is as high as it is wide, so it shrinks when the phone stands up
    const page = studio({ doc: "pdf", blocks: 12, blockHeight: (width) => width * 1.3 });
    page.turn(844, 390, { fitsLater: 2 });
    page.wait(5000);
    page.scrollTo(9.2 * 844 * 1.3);
    page.turn(390, 844, { fitsLater: 2 });
    expect(page.place()).toBeCloseTo(9.2, 5);
    page.wait(5000);
    page.turn(844, 390, { fitsLater: 2 });
    expect(page.place()).toBeCloseTo(9.2, 5);
  });

  it("right after a scroll keeps the place of that scroll", () => {
    const page = studio();
    page.scrollTo(900);
    page.scrollTo(3000);
    const place = page.place();
    page.turn(844, 390);
    expect(page.place()).toBeCloseTo(place, 5);
  });

  it("from 640 to 744 px, where the desk keeps its width, is one too", () => {
    const page = studio({ blockHeight: (width) => (width === 744 ? 90 : 60) });
    page.turn(640, 900);
    page.wait(5000);
    page.scrollTo(1230);
    const place = page.place();
    page.turn(744, 390);
    expect(page.place()).toBeCloseTo(place, 5);
  });

  it.each(["touchstart", "pointerdown", "wheel", "keydown"])("is over once the visitor scrolls (%s): their place is the one that counts", (type) => {
    const page = studio();
    page.scrollTo(2000);
    page.turn(844, 390);
    page.hand(type);
    page.scrollTo(300);
    const place = page.place();
    page.wait(5000);
    page.turn(390, 844);
    expect(page.place()).toBeCloseTo(place, 5);
  });

  const finger = (...ys: number[]) => ({ touches: ys.map((clientY) => ({ clientX: 100, clientY })), cancelable: false });
  it("is over once a finger that was down already has scrolled the page", () => {
    const page = studio();
    page.scrollTo(2000);
    page.turn(844, 390);
    page.hand("touchmove", finger(200));
    page.hand("touchmove", finger(215));
    page.scrollTo(985);
    const place = page.place();
    page.wait(5000);
    page.turn(390, 844);
    expect(page.place()).toBeCloseTo(place, 5);
  });

  it.each([
    ["the next small move of a finger that was down already", "touchmove", [finger(200), finger(206)]],
    ["a pinch", "touchmove", [finger(200, 300), finger(240, 260)]],
    ["a mark that is dragged", "touchmove", [finger(200), finger(260)].map((f) => ({ ...f, cancelable: true }))],
    ["a key held down", "keydown", [{ repeat: true }]],
  ])("goes on under %s", (_name, type, moves) => {
    const page = studio();
    page.scrollTo(page.end() - 5);
    const place = page.place();
    page.turn(844, 390);
    // the browser moves the page a little with it
    for (const more of moves) page.hand(type, more);
    page.scrollTo(page.end() - 40);
    page.wait(5000);
    page.turn(390, 844);
    expect(page.place()).toBeCloseTo(place, 5);
  });
});
