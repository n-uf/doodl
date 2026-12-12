// @vitest-environment jsdom
/** What a session does over page loads, other paths, lost connections and someone who means harm (a made-up network, see `page.ts`). */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { live } from "../index";
import { Network, Tab, note } from "./page";

let net: Network;
const tabs: Tab[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  net = new Network();
});
afterEach(() => {
  for (const tab of tabs.splice(0)) tab.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = () => vi.advanceTimersByTimeAsync(300);
const tab = (name: string): Tab => {
  const made = new Tab(name);
  tabs.push(made);
  return made;
};
const load = (of: Tab, path?: string, link?: string): void => of.load(live({ connect: net.connect(of) }), path, link?.split("#doodl-live=")[1]);
async function join(of: Tab, link: string, name = of.name): Promise<void> {
  load(of, "/a", link);
  of.pick("Join", name);
  await settle();
}
/** Who this tab has in its list, the person first. */
const people = (of: Tab): (string | null)[] => {
  if (!of.panel) of.press();
  return [...of.panel!.content.querySelectorAll("li")].map((row) => row.querySelector("input")?.value ?? row.querySelector(".live-name")!.textContent);
};

/** One person with two notes on /a starts a session, and another joins. */
async function two(): Promise<{ ann: Tab; bob: Tab; link: string }> {
  const [ann, bob] = [tab("ann"), tab("bob")];
  ann.notes.set("/a", [note("one", "1"), note("two", "2")]);
  load(ann);
  ann.press();
  ann.pick("Start and copy link", "ann");
  await settle();
  const link = ann.copied[0]!;
  await join(bob, link);
  expect(bob.comments()).toEqual({ one: "1", two: "2" });
  return { ann, bob, link };
}

describe("before a session", () => {
  it("nothing connects until Join, and the card says first who sees one's IP address", async () => {
    const { link } = await two();
    const asked = net.asked;
    const cat = tab("cat");
    load(cat, "/a", link);
    expect(cat.panel!.content.textContent).toContain("ann invites you");
    expect(cat.panel!.content.textContent).toMatch(/people in the session, and the public servers .* see your IP address/);
    cat.pick("Not now");
    await settle();
    expect(net.asked).toBe(asked);
    // It can still be answered, on the page it came with and not on another.
    cat.route("/b");
    expect(cat.button!.text).toBe("Live");
    cat.route("/a");
    expect(cat.button!.text).toBe("Join live");
    cat.press();
    cat.pick("Join", "cat");
    await settle();
    expect(people(cat)).toEqual(["cat", "ann", "bob"]);
    expect(net.asked).toBe(asked + 1);
  });

  it("starting one says the same", () => {
    const ann = tab("ann");
    load(ann);
    ann.press();
    expect(ann.panel!.content.textContent).toContain("see your IP address");
    expect(net.asked).toBe(0);
  });
});

describe("other pages of the site", () => {
  it("a load of another page leaves the session alone, and coming back goes back in with everything", async () => {
    const { ann, bob, link } = await two();
    const asked = net.asked;
    load(ann, "/other");
    await settle();
    expect(net.asked).toBe(asked);
    bob.edit({ put: [note("one", "by bob")] });
    await settle();
    load(ann, "/a");
    await settle();
    expect(ann.comments()).toEqual({ one: "by bob", two: "2" });
    ann.edit({ put: [note("two", "by ann")] });
    await settle();
    expect(bob.comments()).toEqual({ one: "by bob", two: "by ann" });
    // Someone new gets it all from someone who was away.
    bob.close();
    const cat = tab("cat");
    await join(cat, link);
    expect(cat.comments()).toEqual({ one: "by bob", two: "by ann" });
  });

  it("what comes in on another path of a single-page app waits, and is not lost by a reload there", async () => {
    const { ann, bob } = await two();
    ann.route("/b");
    bob.edit({ put: [note("one", "by bob")], remove: ["two"] });
    await settle();
    expect(ann.comments()).toEqual({});
    ann.route("/a");
    expect(ann.comments()).toEqual({ one: "by bob" });

    ann.route("/b");
    bob.edit({ put: [note("one", "by bob again")] });
    await settle();
    load(ann, "/b");
    ann.route("/a");
    await settle();
    expect(ann.comments()).toEqual({ one: "by bob again" });
    expect(bob.comments()).toEqual({ one: "by bob again" });
  });

  it("the link is the one of the page the session is for, wherever it is copied", async () => {
    const { ann, link } = await two();
    ann.route("/b");
    if (!ann.panel) ann.press();
    ann.pick(ann.panel!.content.querySelector("button.primary")!.textContent!);
    await settle();
    expect(ann.copied.at(-1)).toBe(link);
    expect(link.startsWith("https://site.test/a#")).toBe(true);
  });
});

describe("the person's own notes", () => {
  it("one they changed after they left is kept as a copy when they come back by the link", async () => {
    const { ann, bob, link } = await two();
    bob.pick("Leave");
    bob.edit({ put: [note("one", "bob's own")] });
    ann.edit({ put: [note("one", "ann's")] });
    await settle();
    await join(bob, link);
    expect(Object.values(bob.comments()).sort()).toEqual(["2", "ann's", "bob's own"]);
    expect(bob.comments().one).toBe("ann's");
    expect(bob.said.at(-1)).toContain("copies");
    // The copy is theirs alone.
    expect(ann.comments()).toEqual({ one: "ann's", two: "2" });
  });

  it("the host who comes back when nobody is there still has the session's notes for who comes next", async () => {
    const { ann, bob, link } = await two();
    bob.close();
    ann.close();
    await settle();
    ann.session.clear();
    ann.notes.set("/a", [note("one", "changed meanwhile"), note("two", "2"), note("new", "3")]);
    await join(ann, link);
    expect(people(ann)).toEqual(["ann"]);
    const cat = tab("cat");
    await join(cat, link);
    expect(people(cat)).toEqual(["cat", "ann"]);
    expect(cat.comments()).toEqual({ one: "changed meanwhile", two: "2", new: "3" });
  });

  it("one that was never shared does not go with a deletion of its id, not after a time on another path either", async () => {
    const { ann } = await two();
    ann.notes.set("/a", [...ann.here(), note("mine", "mine")]);
    ann.route("/b");
    net.inject({ v: 1, entries: [{ id: "mine", clock: [900, "x"], note: null }] });
    ann.route("/a");
    expect(ann.comments().mine).toBe("mine");
    ann.route("/b");
    net.inject({ v: 1, entries: [{ id: "mine2", clock: [901, "x"], note: note("mine2", "theirs") }] });
    net.inject({ v: 1, entries: [{ id: "mine2", clock: [902, "x"], note: null }] });
    ann.notes.set("/a", [...ann.notes.get("/a")!, note("mine2", "mine too")]);
    ann.route("/a");
    expect(ann.comments().mine2).toBe("mine too");
  });
});

describe("pointers", () => {
  it("go to the others with the name and colour, a press counts, and one that leaves the page is gone", async () => {
    const { ann, bob } = await two();
    bob.point("0.5/0.5//1");
    expect(ann.pointers).toEqual([expect.objectContaining({ id: "bob", at: "0.5/0.5//1", label: "bob", presses: 0 })]);
    bob.point("0.5/0.5//1", true);
    expect(ann.pointers[0]!.presses).toBe(1);
    expect(bob.pointers).toEqual([]);
    bob.point(undefined);
    expect(ann.pointers).toEqual([]);
  });

  it("are for the session's page, and only from someone who said who they are", async () => {
    const { ann, bob } = await two();
    net.inject({ v: 1, at: "0/0//" });
    expect(ann.pointers).toEqual([]);
    for (const at of [{ selector: "p" }, 1, "x".repeat(5000)]) net.inject({ v: 1, me: { id: "s", name: "S", color: 1, host: false, since: 1, away: false }, at });
    expect(ann.pointers).toEqual([]);
    ann.route("/b");
    bob.point("0.5/0.5//1");
    expect(ann.pointers).toEqual([]);
    bob.route("/b");
    ann.route("/a");
    bob.point("0.5/0.5//1");
    expect(ann.pointers).toEqual([]);
  });
});

it("a change missed while the connection was gone arrives by itself when it is back, in both directions", async () => {
  const { ann, bob } = await two();
  net.cut("bob");
  ann.edit({ put: [note("one", "missed by bob")] });
  bob.edit({ put: [note("three", "missed by ann")], remove: ["two"] });
  await settle();
  expect(bob.comments().one).toBe("1");
  net.heal("bob");
  await settle();
  expect(bob.comments()).toEqual({ one: "missed by bob", three: "missed by ann" });
  expect(ann.comments()).toEqual(bob.comments());
});

it("leaving forgets the session: a reload does not go back in", async () => {
  const { ann } = await two();
  ann.pick("Leave");
  const asked = net.asked;
  load(ann);
  await settle();
  expect(net.asked).toBe(asked);
});
