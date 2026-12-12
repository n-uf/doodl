/** What a session does over page loads, other paths, lost connections and someone who means harm (a made-up network, see `page.ts`). */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { live } from "../index";
import { Network, Tab, note } from "./page";

let net: Network;
const tabs: Tab[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  net = new Network();
});
afterEach(() => {
  for (const tab of tabs.splice(0)) tab.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = () => vi.advanceTimersByTimeAsync(200);
const addonOf = (name: string) => live({ connect: net.connect(name) });
const tab = (name: string): Tab => {
  const made = new Tab(name);
  tabs.push(made);
  return made;
};
const fragmentOf = (link: string): string => link.split("#doodl-live=")[1]!;

/** One person with two notes on /a starts a session, and another joins. */
async function two(): Promise<{ ann: Tab; bob: Tab; link: string }> {
  const [ann, bob] = [tab("ann"), tab("bob")];
  ann.notes.set("/a", [note("one", "1"), note("two", "2")]);
  ann.load(addonOf("ann"));
  ann.pick("Start live session");
  await settle();
  const link = ann.copied[0]!;
  bob.load(addonOf("bob"), "/a", fragmentOf(link));
  await settle();
  expect(bob.comments()).toEqual({ one: "1", two: "2" });
  return { ann, bob, link };
}

describe("other pages of the site", () => {
  it("a load of another page leaves the session alone, and coming back goes back in with everything", async () => {
    const { ann, bob } = await two();
    const asked = net.asked;
    ann.load(addonOf("ann"), "/other");
    await settle();
    expect(net.asked).toBe(asked);
    bob.edit({ put: [note("one", "by bob")] });
    await settle();
    ann.load(addonOf("ann"), "/a");
    await settle();
    expect(ann.comments()).toEqual({ one: "by bob", two: "2" });
    ann.edit({ put: [note("two", "by ann")] });
    await settle();
    expect(bob.comments()).toEqual({ one: "by bob", two: "by ann" });
    // Someone new gets it all from someone who was away.
    bob.close();
    const cat = tab("cat");
    cat.load(addonOf("cat"), "/a", fragmentOf(ann.copied[0]!));
    await settle();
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
    ann.load(addonOf("ann"), "/b");
    ann.route("/a");
    await settle();
    expect(ann.comments()).toEqual({ one: "by bob again" });
    expect(bob.comments()).toEqual({ one: "by bob again" });
  });

  it("the link is the one of the page the session is for, wherever it is copied", async () => {
    const { ann, link } = await two();
    ann.route("/b");
    ann.pick("Copy live link");
    await settle();
    expect(ann.copied.at(-1)).toBe(link);
    expect(link.startsWith("https://site.test/a#")).toBe(true);
  });
});

describe("the person's own notes", () => {
  it("one they changed after they left is kept as a copy when they come back by the link", async () => {
    const { ann, bob, link } = await two();
    bob.pick("Leave live session");
    bob.edit({ put: [note("one", "bob's own")] });
    bob.load(addonOf("bob"), "/a", fragmentOf(link));
    await settle();
    const comments = Object.values(bob.comments()).sort();
    expect(comments).toEqual(["1", "2", "bob's own"]);
    expect(bob.comments().one).toBe("1");
    expect(bob.said.at(-1)).toContain("copies");
    // The copy is theirs alone.
    expect(ann.comments()).toEqual({ one: "1", two: "2" });
  });

  it("one that was never shared does not go with a deletion of its id, not after a time on another path either", async () => {
    const { ann } = await two();
    ann.edit({ put: [] });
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
  ann.pick("Leave live session");
  const asked = net.asked;
  ann.load(addonOf("ann"));
  await settle();
  expect(net.asked).toBe(asked);
});
