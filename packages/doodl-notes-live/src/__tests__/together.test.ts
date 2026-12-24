// @vitest-environment jsdom
/** What the people of a session see of each other at this moment: gestures, typing, what each has on the screen, and following (a made-up network, see `page.ts`). */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BEAT_MS, GESTURE_MS, HANDOVER_MS, IDLE_MS } from "../activity";
import { live } from "../index";
import { readInvite } from "../memory";
import { VIEW_MS, createFollower, differenceOf } from "../views";
import { Network, Tab, note } from "./page";

vi.mock("../pointers", async () => (await import("./page")).madeUpPointers);

let net: Network;
let ann: Tab;
let bob: Tab;
let link: string;
/** Every message anyone was sent, by who got it. */
let sent: { to: string; data: Record<string, unknown> }[];
const tabs: Tab[] = [];
const scrolled = vi.fn<(options: ScrollToOptions) => void>();

const tick = setTimeout;
const settle = async (ms = 300): Promise<void> => {
  // (Keys and signatures are made outside the made-up clock.)
  for (let i = 0; i < 10; i++) await new Promise((done) => tick(done, 1));
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 10; i++) await new Promise((done) => tick(done, 1));
};
const join = async (name: string): Promise<Tab> => {
  const made = new Tab(name);
  tabs.push(made);
  made.load(live({ connect: net.connect(made) }), "/a", link.split("#doodl-live=")[1]);
  made.pick("Join", name);
  await settle(1000);
  return made;
};
/** An element of the page, `top` px down in the window. (There is no layout here.) */
function put(id: string, { top = 0, height = 100, html = "" } = {}): HTMLElement {
  const made = document.createElement("section");
  made.id = id;
  made.innerHTML = html;
  made.getBoundingClientRect = () => ({ left: 0, top, right: 200, bottom: top + height, width: 200, height, x: 0, y: top }) as DOMRect;
  document.body.append(made);
  return made;
}
const gestures = (to = "bob") => sent.filter((one) => one.to === to && "gesture" in one.data).map(({ data }) => data.gesture as { cursor: { x: number } } | null);
const row = (of: Tab, name: string): HTMLElement => {
  if (!of.panel) of.press();
  return [...of.panel!.content.querySelectorAll<HTMLElement>(".live-person")].find((one) => one.querySelector(".live-name")!.textContent === name)!;
};
const says = (of: Tab, name: string): string | null => row(of, name).querySelector(".live-note")!.textContent;
const cues = (of: Tab): string[] => [...of.over].flatMap((box) => [...box.querySelectorAll(".live-cue:not(.gone)")].map(({ textContent }) => textContent!));
/** A message as it comes from someone whose browser says what it likes. */
const stranger = async (greeting: object = {}) => {
  const eve = net.stranger("eve", readInvite(link.split("#doodl-live=")[1])!.key, { v: 1, me: { id: "eve", name: "Eve", color: 1, since: 5, away: false }, entries: [], ...greeting });
  await settle(1000);
  return eve;
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  window.scrollTo = scrolled as never;
  Object.defineProperties(document.documentElement, { scrollHeight: { configurable: true, value: 5000 }, clientHeight: { configurable: true, value: 768 } });
  sent = [];
  net = new Network();
  net.loses = (data, to) => (sent.push({ to, data: structuredClone(data) }), false);
  put("one", { html: "<script>code()</script><p>First <b>words</b></p>" });
  ann = new Tab("ann");
  tabs.push(ann);
  ann.notes.set("/a", [note("one", "1")]);
  ann.load(live({ connect: net.connect(ann) }));
  ann.press();
  await settle();
  ann.pick("Start and copy link", "ann");
  await settle();
  link = ann.copied[0]!;
  bob = await join("bob");
  for (const each of tabs) each.panel?.close();
  sent.length = 0;
  scrolled.mockClear();
});
afterEach(() => {
  for (const tab of tabs.splice(0)) tab.close();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a gesture", () => {
  it("shows for the others with the person's name and colour, and goes when the mark is done", async () => {
    ann.draw("start");
    expect(bob.gestures.get("ann")).toMatchObject({ kind: "draw", tool: "freehand", label: "ann", color: expect.stringMatching(/^#[0-9a-f]{6}$/) as string, anchor: { selector: "#one" }, cursor: { x: 3, y: 4 } });
    expect(bob.gestures.get("ann")).not.toHaveProperty("words");
    expect(ann.gestures.size).toBe(0);
    ann.draw("commit");
    // (The note is on its way: the mark does not blink.)
    ann.edit({ put: [note("new", "")] });
    await settle(HANDOVER_MS - 1);
    expect(bob.comments()).toHaveProperty("new");
    expect(bob.gestures.size).toBe(1);
    await settle(1);
    expect(bob.gestures.size).toBe(0);
  });

  it("goes out a few times a second however often the pointer moves, and the last place always does", async () => {
    ann.draw("start");
    for (let x = 1; x <= 1000; x++) {
      ann.draw("move", { cursor: { x, y: 0 } });
      if (x % 10 === 0) await vi.advanceTimersByTimeAsync(10);
    }
    await vi.advanceTimersByTimeAsync(GESTURE_MS);
    const told = gestures();
    // (A second.)
    expect(told.length).toBeGreaterThan(14);
    expect(told.length).toBeLessThanOrEqual(1000 / GESTURE_MS + 3);
    expect(told.at(-1)!.cursor.x).toBe(1000);
    expect(bob.gestures.get("ann")!.cursor!.x).toBe(1000);
  });

  it("that is done stays as it was in the end, also when the last one went out a moment before", async () => {
    ann.draw("start");
    await vi.advanceTimersByTimeAsync(GESTURE_MS / 2);
    ann.draw("move", { cursor: { x: 50, y: 0 } });
    expect(bob.gestures.get("ann")!.cursor!.x).toBe(3);
    ann.draw("commit", { cursor: { x: 70, y: 0 } });
    expect(bob.gestures.get("ann")!.cursor!.x).toBe(70);
    await settle(HANDOVER_MS - 1);
    expect(bob.gestures.get("ann")!.cursor!.x).toBe(70);
    await settle(BEAT_MS * 2);
    // (The start, the end, and that it is over: nothing goes out after that.)
    expect(gestures().map((one) => one?.cursor.x)).toEqual([3, 70, undefined]);
    // The next one begins at once.
    ann.draw("start", { cursor: { x: 90, y: 0 } });
    expect(bob.gestures.get("ann")!.cursor!.x).toBe(90);
  });

  it("that is given up goes at once, and what still waited is not sent", async () => {
    ann.draw("start");
    ann.draw("move");
    ann.draw("cancel");
    expect(bob.gestures.size).toBe(0);
    await settle(BEAT_MS * 2);
    expect(gestures().at(-1)).toBeNull();
    expect(gestures()).toHaveLength(2);
  });

  it("stays while the pointer is held still, and goes when their browser says nothing more", async () => {
    ann.draw("start");
    await settle(IDLE_MS * 3);
    expect(bob.gestures.size).toBe(1);
    net.loses = () => true;
    await settle(IDLE_MS - BEAT_MS - 100);
    expect(bob.gestures.size).toBe(1);
    await settle(IDLE_MS);
    expect(bob.gestures.size).toBe(0);
  });

  it.each(["their connection is lost", "they leave", "they go to another path", "the other does"])("goes when %s", async (why) => {
    ann.draw("start");
    ann.type({ noteId: "one", text: "typ" });
    expect([bob.gestures.size, bob.drafts.size]).toEqual([1, 1]);
    if (why === "their connection is lost") net.cut("ann");
    else if (why === "they leave") {
      ann.press();
      ann.pick("Leave");
    } else (why === "the other does" ? bob : ann).route("/b");
    expect([bob.gestures.size, bob.drafts.size]).toEqual([0, 0]);
  });

  it("has the person's pointer: their arrow is not there as well, and is back after it", async () => {
    ann.point("0.5/0.5/0");
    expect(bob.pointers).toHaveLength(1);
    ann.draw("start");
    expect(bob.pointers).toHaveLength(0);
    ann.point("0.6/0.5/0");
    expect(bob.pointers).toHaveLength(0);
    ann.draw("cancel");
    expect(bob.pointers).toHaveLength(1);
  });

  it("is not sent to nobody, nor from another path", async () => {
    net.cut("bob");
    await settle(9000);
    sent.length = 0;
    ann.draw("start");
    ann.type({ noteId: "one", text: "typ" });
    await settle(BEAT_MS * 2);
    expect(sent).toEqual([]);
  });
});

describe("a comment as it is typed", () => {
  it("shows with who types it, and goes when they stop, or say nothing more", async () => {
    ann.type({ noteId: "one", text: "<b>Hel" });
    expect(bob.drafts.get("ann")).toEqual({ noteId: "one", text: "<b>Hel", author: "ann", color: expect.stringMatching(/^#[0-9a-f]{6}$/) as string });
    ann.type(null);
    expect(bob.drafts.size).toBe(0);
    ann.type({ noteId: "one", text: "x".repeat(5000) });
    expect(bob.drafts.get("ann")!.text).toHaveLength(2000);
    await settle(IDLE_MS);
    expect(bob.drafts.size).toBe(0);
  });
});

describe("a part of the page that is not shown here", () => {
  it("someone draws on: the others are told, with its first words as plain text, and no mark is drawn", async () => {
    ann.draw("start");
    const one = document.querySelector<HTMLElement>("#one")!;
    one.remove();
    await settle(600);
    ann.draw("move");
    expect(bob.gestures.size).toBe(0);
    expect(cues(bob)).toEqual(["Different viewann is drawing on a part of the page that is not shown here: “First words”"]);
    expect(says(bob, "ann")).toBe("Host, Different view");
    expect(row(bob, "ann").title).toContain("ann works on a part of the page that is not shown here.");
    // It is opened here: the mark is drawn, and the line goes.
    document.body.append(one);
    await settle(600);
    ann.draw("move");
    expect([bob.gestures.size, cues(bob)]).toEqual([1, []]);
    await settle(200);
    expect(bob.over.size).toBe(0);
  });

  it("someone writes on, in a section that is closed here", async () => {
    const one = document.querySelector("#one")!;
    const closed = document.createElement("details");
    closed.append(document.createElement("summary"), one);
    document.body.append(closed);
    const on = { ...note("one", "1"), target: { selectors: [{ type: "CssSelector", value: "#one" }] } } as never;
    for (const each of [ann, bob]) each.notes.set("/a", [on]);
    ann.type({ noteId: "one", text: "Hel" });
    expect(cues(bob)[0]).toContain("ann is writing on a part of the page that is not shown here");
    ann.type(null);
    expect(cues(bob)).toEqual([]);
  });

  it("someone goes from one such place straight to the next: the line has the words of the new one", async () => {
    const eve = await stranger();
    const at = (selector: string, words?: string) => eve.say({ v: 1, gesture: { kind: "draw", tool: "rect", noteIds: [], anchor: { selector, width: 5, height: 5 }, shapes: [], cursor: { x: 1, y: 1 }, words } });
    at("#none", "Prices");
    expect(cues(bob)).toEqual([expect.stringContaining("“Prices”")]);
    at("#nothing", "Opening hours");
    expect(cues(bob)).toEqual([expect.stringContaining("“Opening hours”")]);
    at("#nowhere");
    expect(cues(bob)).toEqual([expect.stringMatching(/not shown here\.$/)]);
    eve.say({ v: 1, gesture: null });
    // What is typed too.
    const on = (id: string) => ({ ...note(id, ""), target: { selectors: [{ type: "CssSelector", value: `#no-${id}` }] } }) as never;
    bob.notes.set("/a", [on("a"), on("b")]);
    eve.say({ v: 1, draft: { noteId: "a", text: "x", words: "Prices" } });
    expect(cues(bob)).toEqual([expect.stringContaining("“Prices”")]);
    eve.say({ v: 1, draft: { noteId: "b", text: "x", words: "Opening hours" } });
    expect(cues(bob)).toEqual([expect.stringContaining("“Opening hours”")]);
  });

  it("whatever the words are, they are never markup", async () => {
    const eve = await stranger();
    eve.say({ v: 1, gesture: { kind: "draw", tool: "rect", noteIds: [], anchor: { selector: "#none", width: 5, height: 5 }, shapes: [], cursor: { x: 1, y: 1 }, words: "<img src=x onerror=alert(1)>" } });
    expect(cues(bob)[0]).toContain("“<img src=x onerror=alert(1)>”");
    expect([...bob.over].some((box) => box.querySelector("img"))).toBe(false);
  });
});

describe("what each has on the screen", () => {
  it("is compared: a window of another width and other open sections show in the list, small differences do not", async () => {
    expect(says(bob, "ann")).toBe("Host");
    ann.view = { ...ann.view, width: 1200 };
    window.dispatchEvent(new Event("resize"));
    await settle();
    expect(says(bob, "ann")).toBe("Host");
    ann.view = { ...ann.view, width: 390, disclosures: [{ selector: "#more", open: true }, { selector: "#less", open: false }] };
    window.dispatchEvent(new Event("resize"));
    await settle();
    expect(says(bob, "ann")).toBe("Host, Different view");
    expect(row(bob, "ann").title).toBe("Follow ann\nann's window is 390 px wide, yours 1280 px. One section or tab is not as here.");
    ann.view = { ...ann.view, width: 1280, disclosures: [] };
    window.dispatchEvent(new Event("resize"));
    await settle();
    expect(says(bob, "ann")).toBe("Host");
  });

  it("a section that only one of the two pages has counts when it is open, whichever page that is", () => {
    const view = (disclosures?: { selector: string; open: boolean }[]) => ({ width: 1280, height: 800, scrollY: 0, ...(disclosures ? { disclosures } : {}) });
    const [open, shut] = [[{ selector: "#a", open: true }], [{ selector: "#a", open: false }]];
    const one = "One section or tab is not as here.";
    expect(differenceOf("Ann", view([]), view(open))).toBe(one);
    expect(differenceOf("Ann", view(open), view([]))).toBe(one);
    expect(differenceOf("Ann", view(open), view(shut))).toBe(one);
    expect(differenceOf("Ann", view(open), view([{ selector: "#b", open: true }]))).toBe("2 sections or tabs are not as here.");
    for (const [mine, theirs] of [[open, open], [shut, []], [[], shut], [open, undefined]] as const) expect(differenceOf("Ann", view(mine as never), view(theirs as never))).toBeUndefined();
  });

  it("is told a few times a second at most, only when it changed, and the sections only when one of them did", async () => {
    ann.view.disclosures = [{ selector: "#more", open: false }];
    bob.looked = ann.looked = 0;
    for (let y = 1; y <= 100; y++) {
      ann.view.scrollY = y;
      window.dispatchEvent(new Event("scroll"));
      await vi.advanceTimersByTimeAsync(10);
    }
    await settle(VIEW_MS);
    const views = sent.filter(({ to, data }) => to === "bob" && "view" in data).map(({ data }) => data.view as object);
    expect(views.length).toBeLessThanOrEqual(1000 / VIEW_MS + 1);
    expect(ann.looked).toBe(views.length);
    expect(views.map((view) => "disclosures" in view)).toEqual([true, ...views.slice(1).map(() => false)]);
    expect(views.at(-1)).toMatchObject({ scrollY: 100 });
    // (Bob's did not change.)
    expect(sent.filter(({ to, data }) => to === "ann" && "view" in data)).toEqual([]);
  });

  it("a section that is opened on the page is a change", async () => {
    const more = document.createElement("details");
    document.body.append(more);
    ann.view.disclosures = [{ selector: "details", open: true }];
    more.open = true;
    await settle();
    expect(says(bob, "ann")).toBe("Host, Different view");
  });

  it("someone who comes knows it at once, and forgets it when the other goes to another path", async () => {
    ann.view.width = 390;
    const cat = await join("cat");
    expect(says(cat, "ann")).toBe("Host, Different view");
    ann.route("/b");
    expect(says(cat, "ann")).toBe("Host");
    expect(row(cat, "ann").localName).toBe("div");
    ann.route("/a");
    await settle();
    expect(says(cat, "ann")).toBe("Host, Different view");
  });
});

describe("following someone", () => {
  /** Bob follows Ann, whose window has `#two` in its middle, 2000 px down on this page. */
  async function followed(): Promise<void> {
    put("two", { top: 2000 });
    ann.view = { ...ann.view, scrollY: 1700, centre: { selector: "#two", y: 0.5 }, disclosures: [{ selector: "#more", open: true }] };
    bob.view.disclosures = [{ selector: "#more", open: false }, { selector: "#mine", open: true }];
    window.dispatchEvent(new Event("scroll"));
    await settle();
    bob.run(() => row(bob, "ann").click());
  }
  const middle = 2050 - 384;

  it("a click on them in the list goes where they are, opens what they have open, and says so with a Stop", async () => {
    await followed();
    expect(bob.panel!.title).toBe("Following ann");
    expect(bob.opened).toEqual([["#more", true]]);
    expect(scrolled).toHaveBeenLastCalledWith({ top: middle, behavior: "smooth" });
    scrolled.mockClear();
    ann.view.centre = { selector: "#two", y: 1 };
    window.dispatchEvent(new Event("scroll"));
    await settle();
    expect(scrolled).toHaveBeenLastCalledWith({ top: middle + 50, behavior: "smooth" });
    bob.pick("Stop");
    expect(bob.panel).toBeUndefined();
    scrolled.mockClear();
    ann.view.centre = { selector: "#two", y: 0 };
    window.dispatchEvent(new Event("scroll"));
    await settle();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("opens and closes only what they did since, not what the person here did", async () => {
    await followed();
    bob.view.disclosures[0]!.open = false;
    ann.view = { ...ann.view, scrollY: 1701, disclosures: [{ selector: "#more", open: true }, { selector: "#mine", open: false }, { selector: "#unknown", open: true }] };
    window.dispatchEvent(new Event("scroll"));
    await settle();
    expect(bob.opened).toEqual([["#more", true], ["#mine", false]]);
  });

  it.each([
    ["the wheel", new Event("wheel")],
    ["a finger", new Event("touchmove")],
    ["a press", new Event("pointerdown")],
    ["a key", new KeyboardEvent("keydown", { key: "PageDown" })],
  ])("ends with %s", async (_what, event) => {
    await followed();
    document.body.dispatchEvent(event);
    expect(bob.panel).toBeUndefined();
  });

  it("does not end with a scroll of the page's own, nor with a press on the card, and does when the card is closed", async () => {
    await followed();
    window.dispatchEvent(new Event("scroll"));
    bob.panel!.content.querySelector("p")!.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));
    expect(bob.panel!.title).toBe("Following ann");
    bob.panel!.close();
    scrolled.mockClear();
    ann.view.centre = { selector: "#two", y: 0 };
    window.dispatchEvent(new Event("scroll"));
    await settle();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("says when they look at something that is not shown here, and does not scroll", async () => {
    await followed();
    document.querySelector("#two")!.remove();
    scrolled.mockClear();
    ann.view.centre = { selector: "#two", y: 0 };
    window.dispatchEvent(new Event("scroll"));
    await settle(1000);
    expect(bob.panel!.content.textContent).toContain("ann looks at a part of the page that is not shown here.");
    expect(scrolled).not.toHaveBeenCalled();
  });

  describe("a tab that is filled in a moment after it was chosen", () => {
    const NOT_HERE = "ann looks at a part of the page that is not shown here.";
    const said: string[] = [];
    /** Bob follows Ann to `#late`, which is on his page `ms` after its tab was chosen. What the card says is kept in `said`. */
    async function followedTo(ms: number): Promise<void> {
      ann.view = { ...ann.view, scrollY: 1700, centre: { selector: "#late", y: 0.5 }, disclosures: [{ selector: "#tab", open: true }] };
      bob.view.disclosures = [{ selector: "#tab", open: false }];
      window.dispatchEvent(new Event("scroll"));
      await settle();
      scrolled.mockClear();
      bob.run(() => row(bob, "ann").click());
      window.setTimeout(() => put("late", { top: 2000 }), ms);
      said.length = 0;
      const line = bob.panel!.content.querySelector("p")!;
      new MutationObserver(() => said.push(line.textContent!)).observe(line, { childList: true, characterData: true, subtree: true });
    }

    it.each([50, 150])("is not said to be not shown here (%i ms), and is scrolled to", async (ms) => {
      await followedTo(ms);
      expect(bob.opened).toEqual([["#tab", true]]);
      expect(scrolled).not.toHaveBeenCalled();
      await settle(1000);
      expect(scrolled).toHaveBeenLastCalledWith({ top: middle, behavior: "smooth" });
      // (A real tab says that it is chosen now, and the page is looked at again.)
      window.dispatchEvent(new Event("scroll"));
      await settle(1000);
      expect(said).not.toContain(NOT_HERE);
      expect(bob.panel!.content.textContent).toContain("You see the same part of the page.");
    });

    it("that stays empty is said to be not shown here", async () => {
      await followedTo(60_000);
      await settle(1000);
      expect(bob.panel!.content.textContent).toContain(NOT_HERE);
    });
  });

  describe("the follower's second look", () => {
    const view = { width: 1280, height: 800, scrollY: 0, centre: { selector: "#late", y: 0.5 }, disclosures: [{ selector: "#tab", open: true }] };
    const settled = vi.fn<(found: boolean) => void>();
    const follower = (onPress: () => void = () => undefined) =>
      createFollower({ getViewportState: () => ({ ...view, dpr: 1, scrollX: 0, hidden: [], disclosures: [{ selector: "#tab", open: false }] }), applySafeDisclosure: () => (onPress(), true) }, () => false, () => undefined, settled);
    beforeEach(() => settled.mockClear());

    it("is once, a moment after something was opened, for where they are then", async () => {
      const made = follower();
      expect(made.go(view)).toBe(false);
      await vi.advanceTimersByTimeAsync(100);
      // (They scrolled on: the sections are the same.)
      expect(made.go({ ...view, centre: { selector: "#later", y: 0.5 } })).toBe(false);
      put("later", { top: 900 });
      await vi.advanceTimersByTimeAsync(1000);
      expect(settled.mock.calls).toEqual([[true]]);
      expect(made.go({ ...view, scrollY: 5 })).toBe(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(settled).toHaveBeenCalledOnce();
      made.stop();
    });

    it("is not after the following ended, also when the press itself ended it", async () => {
      const one = follower();
      one.go(view);
      one.stop();
      const two = follower(() => two.stop());
      expect(two.go(view)).toBe(false);
      put("late");
      await vi.advanceTimersByTimeAsync(1000);
      expect(settled).not.toHaveBeenCalled();
      expect(scrolled).not.toHaveBeenCalled();
    });
  });

  it("ends when they leave, and when either goes to another path", async () => {
    await followed();
    ann.press();
    ann.pick("Leave");
    expect(bob.panel).toBeUndefined();
  });

  it.each(["ann", "bob"])("ends when %s goes to another path", async (who) => {
    await followed();
    (who === "ann" ? ann : bob).route("/b");
    expect(bob.panel).toBeUndefined();
  });

  it("without motion for who asked for none", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    await followed();
    expect(scrolled).toHaveBeenLastCalledWith({ top: middle, behavior: "instant" });
  });
});

describe("a browser with an older version", () => {
  it("is followed by where it points, has no view that differs, and gets nothing in a field it knows", async () => {
    const old = await stranger();
    expect(says(bob, "Eve")).toBe("");
    expect(row(bob, "Eve").localName).toBe("div");
    bob.panel!.close();
    old.say({ v: 1, at: "0.5/0.5/0" });
    expect(row(bob, "Eve").localName).toBe("button");
    bob.run(() => row(bob, "Eve").click());
    // (Its place is at the top of the window here: see `openPointers` in `page.ts`.)
    expect(scrolled).toHaveBeenCalledWith({ top: -384, behavior: "smooth" });
    old.heard.length = 0;
    ann.draw("start");
    ann.type({ noteId: "one", text: "Hel" });
    ann.point("0.5/0.5/0");
    const known = ["entries", "me", "host", "at", "pressed", "bye", "with", "move", "removed", "ended"];
    expect(old.heard.map((message) => Object.keys(message).filter((key) => known.includes(key)))).toEqual([[], [], ["at"]]);
    expect(old.heard.every(({ v }) => v === 1)).toBe(true);
  });
});

it("what does not read is the end of it, and breaks nothing", async () => {
  const eve = await stranger();
  const good = { kind: "draw", tool: "rect", noteIds: [], anchor: { selector: "#one", width: 5, height: 5 }, shapes: [], cursor: { x: 1, y: 1 } };
  for (const bad of [5, "x", [], {}, { ...good, anchor: null }, { ...good, cursor: { x: "1", y: 1 } }, { ...good, anchor: { selector: "a".repeat(5000), width: 1, height: 1 } }]) {
    eve.say({ v: 1, gesture: good });
    expect(bob.gestures.size).toBe(1);
    eve.say({ v: 1, gesture: bad, draft: bad, view: bad });
    expect([bob.gestures.size, bob.drafts.size]).toEqual([0, 0]);
  }
  // A selector that is none is looked for and not found.
  eve.say({ v: 1, gesture: { ...good, anchor: { ...good.anchor, selector: "]]" } } });
  expect(bob.gestures.size).toBe(0);
  // Someone who has not said who they are shows nothing.
  net.inject({ v: 1, gesture: good, draft: { noteId: "one", text: "x" }, view: { width: 5, height: 5 } });
  expect([bob.gestures.size, bob.drafts.size]).toEqual([0, 0]);
});
