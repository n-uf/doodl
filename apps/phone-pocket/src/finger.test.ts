// @vitest-environment jsdom
// The events the framed page hears and what comes of them, on a simulated page: it has no layout and no capture of its
// own, so sizes, scrolling and capture are played here. What only a browser shows is checked in one (apps/web's checks).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachFinger, type Finger } from "./finger";

type Realm = Window & typeof globalThis;
const view = (globalThis as unknown as { jsdom: { window: Realm } }).jsdom.window;
const doc = view.document;

/** The visitor's own events: a test has no trusted ones. */
const input = new WeakSet<Event>();
let now = 0;
let log: string[] = [];
let frames: (FrameRequestCallback | null)[] = [];
let captured: Element | null = null;
let finger: Finger;
let page: AbortController;

const $ = (id: string) => doc.getElementById(id)!;
const spot = () => doc.querySelector(".pp-finger[data-on]");
const mouseOnes = () => log.filter((l) => l.startsWith("mouse") || l === "click");

function scrolls(el: HTMLElement, client: number, scroll: number): void {
  let top = 0;
  const set = (v: number) => (top = Math.max(0, Math.min(scroll - client, v)));
  Object.defineProperties(el, {
    clientHeight: { value: client, configurable: true },
    scrollHeight: { value: scroll, configurable: true },
    scrollTop: { get: () => top, set, configurable: true },
    scrollTo: { value: (o: ScrollToOptions) => o.top !== undefined && set(o.top), configurable: true },
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  doc.body.innerHTML = `<div id="desk" style="overflow-y:auto"><p id="text">text</p><canvas id="draws" style="touch-action:none"></canvas>
    <canvas id="keeps" style="touch-action:pan-x pan-y"></canvas><button id="button">Button</button><input id="field"></div>`;
  now = 0;
  log = [];
  frames = [];
  captured = null;
  scrolls($("desk"), 500, 2000);
  view.matchMedia = ((query: string) => ({ matches: false, media: query })) as unknown as typeof view.matchMedia;
  view.requestAnimationFrame = (run) => frames.push(run);
  view.cancelAnimationFrame = (id) => void (frames[id - 1] = null);
  view.setTimeout = globalThis.setTimeout as unknown as typeof view.setTimeout;
  view.focus = () => {};
  const take = (el: Element) => void (captured = el);
  view.Element.prototype.setPointerCapture = function (this: Element) {
    take(this);
  };
  view.Element.prototype.releasePointerCapture = () => void (captured = null);
  finger = attachFinger(view, { isInput: (e) => input.has(e) });
  page = new view.AbortController();
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "touchstart", "touchmove", "touchend", "touchcancel", "mousedown", "mousemove", "mouseup", "click"]) {
    doc.addEventListener(type, (e) => log.push(e.type.startsWith("pointer") ? `${e.type}:${(e as PointerEvent).pointerType}` : e.type), { signal: page.signal });
  }
  $("keeps").addEventListener("touchmove", (e) => e.preventDefault());
});
afterEach(() => {
  finger.detach();
  page.abort();
  vi.useRealTimers();
});

function send(event: Event, target: EventTarget): Event {
  input.add(event);
  Object.defineProperty(event, "timeStamp", { value: now });
  target.dispatchEvent(event);
  return event;
}
type Where = [id: string, x: number, y: number];
const base = ([, x, y]: Where) => ({ bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y });
/** A captured pointer's events go to the element that has it. */
const pointer = (type: string, at: Where, more: PointerEventInit = {}) =>
  send(new view.PointerEvent(type, { ...base(at), pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 1, ...more }), captured ?? $(at[0]));
const mouse = (type: string, at: Where, more: MouseEventInit = {}) => send(new view.MouseEvent(type, { ...base(at), buttons: 1, detail: 1, ...more }), captured ?? $(at[0]));
const click = (at: Where, pointerType = "mouse", detail = 1) =>
  send(new view.PointerEvent("click", { ...base(at), pointerId: 1, pointerType, detail }), $(at[0])).defaultPrevented;

function down(...at: Where): Event {
  pointer("pointerdown", at);
  return mouse("mousedown", at);
}
function move(...at: Where): void {
  now += 10;
  pointer("pointermove", at);
  mouse("mousemove", at);
}
/** The release and its click, in one turn as in a browser. True: the click was swallowed. */
function up(...at: Where): boolean {
  pointer("pointerup", at, { buttons: 0 });
  captured = null;
  mouse("mouseup", at, { buttons: 0 });
  const swallowed = click(at);
  vi.runAllTimers();
  return swallowed;
}
function drag(id: string, by: number, steps = 10): void {
  for (let i = 1; i <= steps; i++) move(id, 100, 300 - (by * i) / steps);
}

describe("a drag", () => {
  it("scrolls, tells the page that the touch is gone, and is no click", () => {
    expect(down("text", 100, 300).defaultPrevented).toBe(true);
    drag("text", 200);
    now += 200;
    expect(up("text", 100, 100)).toBe(true);
    // the slop is lost
    expect($("desk").scrollTop).toBeCloseTo(192, 0);
    expect(log.filter((l) => l === "pointercancel:touch")).toHaveLength(1);
    expect(mouseOnes()).toEqual([]);
    expect(frames.filter(Boolean)).toHaveLength(0);
  });

  it.each(["draws", "keeps"])("is the page's own where the page keeps it (%s)", (id) => {
    down(id, 100, 300);
    drag(id, 100, 5);
    expect(up(id, 100, 200)).toBe(true);
    expect($("desk").scrollTop).toBe(0);
    expect(log).not.toContain("pointercancel:touch");
    expect(log.filter((l) => l === "pointermove:touch")).toHaveLength(5);
    expect(log).toContain("pointerup:touch");
  });

  it("runs on when it is let go, until a press, which is no click either", () => {
    down("text", 100, 300);
    drag("text", 100);
    up("text", 100, 200);
    const released = $("desk").scrollTop;
    for (const ms of [0, 16, 32, 100]) frames.at(-1)!(1000 + ms);
    const ran = $("desk").scrollTop;
    expect(ran).toBeGreaterThan(released + 50);
    down("text", 100, 300);
    expect(frames.at(-1)).toBeNull();
    expect(up("text", 100, 300)).toBe(true);
    expect($("desk").scrollTop).toBe(ran);
  });
});

describe("a tap", () => {
  it("is a finger's, then a mouse's, with the focus, and its click passes", () => {
    down("button", 10, 10);
    expect(up("button", 11, 10)).toBe(false);
    expect(doc.activeElement).toBe($("button"));
    expect(log).toEqual(["pointerdown:touch", "touchstart", "pointerup:touch", "touchend", "mousemove", "mousedown", "mouseup", "click"]);
  });

  it("in a field is the mouse's alone", () => {
    expect(down("field", 1, 1).defaultPrevented).toBe(false);
    expect(log).toEqual(["pointerdown:mouse", "mousedown"]);
  });
});

describe("a click is swallowed only with the release it belongs to", () => {
  it("not the next one, when a drag was let go where no click comes", () => {
    down("text", 100, 300);
    drag("text", 100);
    pointer("pointerup", ["text", 100, 200], { buttons: 0 });
    vi.runAllTimers();
    expect(click(["button", 10, 10])).toBe(false);
  });

  it("not one of a finger, a pen or an accessibility tool, even in that turn", () => {
    for (const kind of ["touch", "pen", ""]) {
      down("text", 100, 300);
      drag("text", 100);
      pointer("pointerup", ["text", 100, 200], { buttons: 0 });
      captured = null;
      expect(click(["button", 10, 10], kind)).toBe(false);
      vi.runAllTimers();
    }
  });

  it("not after the window lost the focus, or a finger came: but the release of that press makes none", () => {
    for (const end of [() => send(new view.Event("blur"), view), () => pointer("pointerdown", ["button", 10, 10], { pointerType: "touch", pointerId: 9 })]) {
      down("text", 100, 300);
      drag("text", 100);
      end();
      expect(click(["button", 10, 10], "touch")).toBe(false);
      expect(up("text", 100, 200)).toBe(true);
      expect(click(["button", 10, 10])).toBe(false);
    }
  });
});

describe("the capture", () => {
  it("is taken again when the page lets go of it at the end of its touch, so the scroll goes on outside the frame", () => {
    $("keeps").addEventListener("pointerdown", (e) => $("keeps").setPointerCapture(e.pointerId));
    for (const id of ["text", "keeps"]) $(id).addEventListener("pointercancel", (e) => $(id).releasePointerCapture(e.pointerId));
    down("text", 100, 300);
    drag("text", 50, 5);
    expect(captured).toBe($("text"));
    const inside = $("desk").scrollTop;
    // over another element, and out of the window
    move("button", 100, 150);
    move("button", 100, -200);
    expect($("desk").scrollTop).toBeGreaterThan(inside + 300);
  });

  it("is kept when Escape ends the page's own drag, so the release is still heard", () => {
    $("draws").addEventListener("pointercancel", (e) => $("draws").releasePointerCapture(e.pointerId));
    down("draws", 100, 300);
    drag("draws", 40, 4);
    send(new view.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }), doc.body);
    expect(captured).toBe($("draws"));
    expect(up("button", 10, 10)).toBe(true);
  });

  it("decides who hears the end: the element that has the pointer", () => {
    const heard: string[] = [];
    for (const id of ["text", "button"]) $(id).addEventListener("pointercancel", () => heard.push(id));
    $("text").style.touchAction = "none";
    down("text", 100, 300);
    $("button").setPointerCapture(1);
    move("text", 100, 250);
    send(new view.Event("blur"), view);
    expect(heard).toEqual(["button"]);
  });
});

describe("what ends a press", () => {
  const ends: [string, () => void][] = [
    ["Escape", () => expect(send(new view.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }), doc.body).defaultPrevented).toBe(true)],
    ["the right button", () => mouse("mousedown", ["draws", 100, 260], { button: 2, buttons: 3 })],
    ["a button that was let go unseen", () => pointer("pointermove", ["draws", 100, 250], { buttons: 0 })],
    ["the window's blur", () => send(new view.Event("blur"), view)],
    ["the end of the stage", () => finger.rest()],
  ];
  it.each(ends)("%s: once, and the page hears no more of it", (_name, end) => {
    down("draws", 100, 300);
    drag("draws", 40, 4);
    end();
    expect(log.filter((l) => l === "pointercancel:touch")).toHaveLength(1);
    expect(log.filter((l) => l === "touchcancel")).toHaveLength(1);
    const heard = log.length;
    pointer("pointermove", ["draws", 100, 200]);
    pointer("pointerup", ["draws", 100, 200], { buttons: 0 });
    expect(log).toHaveLength(heard);
  });
});

describe("other pointers", () => {
  it("a mousedown without a pointerdown stays the browser's", () => {
    pointer("pointermove", ["text", 5, 5], { buttons: 0 });
    const press = mouse("mousedown", ["button", 10, 10]);
    expect(press.defaultPrevented).toBe(false);
    mouse("mouseup", ["button", 10, 10], { buttons: 0 });
    expect(mouseOnes()).toEqual(["mousedown", "mouseup"]);
    // and the next real press is a finger's again
    expect(down("text", 100, 300).defaultPrevented).toBe(true);
  });

  it("a pen that hovers lets a fling run, one that touches stops it", () => {
    down("text", 100, 300);
    drag("text", 100);
    up("text", 100, 200);
    const pen = { pointerType: "pen", pointerId: 5, buttons: 0 };
    for (const type of ["pointerover", "pointerenter", "pointermove"]) pointer(type, ["text", 50, 50], pen);
    expect(frames.at(-1)).not.toBeNull();
    pointer("pointerdown", ["text", 50, 50], { ...pen, buttons: 1 });
    expect(frames.at(-1)).toBeNull();
  });

  it("a finger's own events pass untouched", () => {
    pointer("pointerdown", ["text", 1, 1], { pointerType: "touch", pointerId: 9 });
    mouse("mousedown", ["text", 1, 1]);
    expect(log).toEqual(["pointerdown:touch", "mousedown"]);
  });
});

describe("the spot and the page's own pointer", () => {
  const hidden = () => doc.documentElement.hasAttribute("data-pp-finger");
  const over = (id: string, more: PointerEventInit = {}) => pointer("pointermove", [id, 50, 50], { buttons: 0, ...more });

  it("take turns: the arrow is hidden only while the spot shows", () => {
    expect(hidden()).toBe(false);
    over("text");
    expect([!!spot(), hidden()]).toEqual([true, true]);
    over("field");
    expect([!!spot(), hidden()]).toEqual([false, false]);
    over("text");
    over("text", { pointerType: "pen", pointerId: 5 });
    expect([!!spot(), hidden()]).toEqual([false, false]);
    over("text");
    finger.rest();
    expect([!!spot(), hidden()]).toEqual([false, false]);
    expect(doc.querySelector<HTMLElement>(".pp-finger")!.hidden).toBe(true);
    over("text");
    expect(!!spot()).toBe(true);
    finger.detach();
    expect([doc.querySelector(".pp-finger"), hidden()]).toEqual([null, false]);
  });
});

it("a page of another origin is left alone", () => {
  const closed = {
    get document(): Document {
      throw new DOMException("Blocked a frame", "SecurityError");
    },
  } as unknown as Window;
  const none = attachFinger(closed);
  expect(() => (none.rest(), none.detach())).not.toThrow();
});
