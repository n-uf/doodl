// @vitest-environment jsdom
/** What a session does over page loads, other paths, lost connections and someone who means harm (a made-up network, see `page.ts`). */

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Note } from "@n-uf/doodl-notes";
import { live } from "../index";
import { SESSION_KEY, makeRoom, readInvite, saidByHost, signAs } from "../memory";
import type { Room, RoomKey } from "../room";
import { AGAIN_MS, GRACE_MS } from "../session";
import { Network, Tab, note } from "./page";

vi.mock("../pointers", async () => (await import("./page")).madeUpPointers);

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

const tick = setTimeout;
/** Keys, hashes and signatures are made outside the made-up clock: this many are under way. */
let busy = 0;
for (const name of ["digest", "generateKey", "exportKey", "importKey", "sign", "verify"] as const) {
  const made = (crypto.subtle[name] as (...args: unknown[]) => Promise<unknown>).bind(crypto.subtle);
  Object.defineProperty(crypto.subtle, name, { configurable: true, value: (...args: unknown[]) => (busy++, made(...args).finally(() => busy--)) });
}
const quiet = async (): Promise<void> => {
  for (let still = 0; still < 5; still = busy ? 0 : still + 1) await new Promise((done) => tick(done, 0));
};
/** (In steps: what is signed in the middle takes no made-up time.) */
const settle = async (ms = 300): Promise<void> => {
  await quiet();
  for (let left = ms; left > 0; left -= 500) {
    await vi.advanceTimersByTimeAsync(Math.min(left, 500));
    await quiet();
  }
};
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

/** What the list says of someone. */
const about = (of: Tab, name: string): string | null | undefined => {
  people(of);
  return [...of.panel!.content.querySelectorAll("li")].find((row) => row.querySelector(".live-name")!.textContent === name)?.querySelector(".live-note")!.textContent;
};
const keyOf = (link: string): RoomKey => readInvite(link.split("#doodl-live=")[1])!.key;
const said = (id: string, over: object = {}) => ({ id, name: id, color: 1, host: false, since: 5, away: false, ...over });

/** One person with two notes on /a starts a session, and another joins. */
async function two(): Promise<{ ann: Tab; bob: Tab; link: string }> {
  const [ann, bob] = [tab("ann"), tab("bob")];
  ann.notes.set("/a", [note("one", "1"), note("two", "2")]);
  load(ann);
  ann.press();
  await settle();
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
    expect(cat.panel!.content.textContent).toContain("your IP address");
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

  it("starting one says the same, and what else the others see", () => {
    const ann = tab("ann");
    load(ann);
    ann.press();
    expect(ann.panel!.content.textContent).toContain("IP address");
    expect(ann.panel!.content.textContent).toContain("pointers and clicks, and who has the page in front of them");
    expect(net.asked).toBe(0);
  });

  it("it says that the notes are on no server only where this package connects the browsers itself", () => {
    const connect = net.connect({ name: "x", run: (work) => work() });
    const says = (options: Parameters<typeof live>[0]): string => {
      const ann = tab("ann");
      ann.load(live(options));
      ann.press();
      return ann.panel!.content.textContent!;
    };
    expect(says({})).toContain("the notes are on no server");
    expect(says({ relays: ["wss://relay.test"] })).not.toContain("public");
    expect(says({ connect })).not.toContain("on no server");
    expect(says({ connect, privacy: "Our server keeps them for a day." })).toContain("Our server keeps them for a day.");
  });

  it("an invitation that was not answered is still there after a reload, until Join or Not now", async () => {
    const { link } = await two();
    const cat = tab("cat");
    load(cat, "/a", link);
    load(cat);
    expect(cat.panel!.content.textContent).toContain("ann invites you");
    cat.pick("Not now");
    load(cat);
    expect(cat.panel).toBeUndefined();
    expect(cat.button!.text).toBe("Live");
    await join(cat, link);
    cat.pick("Leave");
    load(cat);
    expect(cat.panel).toBeUndefined();
  });
});

describe("what stays in the browser", () => {
  const kept = (of: Tab): string[] => [of.session, of.local].map((store) => JSON.stringify([...store]));

  it("the link's key is only with the tab, and after Leave neither it nor the host's own key is anywhere", async () => {
    const { ann, bob, link } = await two();
    const { id, key } = keyOf(link);
    const { secret } = JSON.parse(ann.session.get(SESSION_KEY)!) as { secret: string };
    for (const each of [ann, bob]) {
      expect(kept(each)[0]).toContain(key);
      expect(kept(each)[1]).not.toContain(key);
    }
    expect(kept(ann)[1]).toContain(secret);
    people(ann);
    ann.pick("Leave");
    await settle();
    expect(kept(ann).join("")).not.toContain(key);
    expect(kept(ann).join("")).not.toContain(secret);
    expect(kept(ann)[1]).toContain(id);
    // They come back by the link as who they were, and like anyone else: nobody can be removed without that key.
    await join(ann, link);
    expect(people(bob)).toEqual(["bob", "ann"]);
    expect(about(bob, "ann")).toBe("");
    expect(ann.panel!.content.querySelector(".live-remove")).toBeNull();
  });
});

describe("who is there", () => {
  it("someone whose browser does not say who they are is in the list and counted, and the host can leave them behind", async () => {
    const { ann, bob, link } = await two();
    const eve = net.stranger("eve", keyOf(link));
    await settle();
    expect(eve.heard.some(({ entries }) => Array.isArray(entries) && entries.length === 2)).toBe(true);
    expect(people(ann)).toEqual(["ann", "bob", "Someone"]);
    expect(people(bob)).toEqual(["bob", "ann", "Someone"]);
    expect(ann.button!.label).toContain("3 people");
    ann.run(() => ann.panel!.content.querySelector<HTMLElement>('[aria-label="Remove Someone"]')!.click());
    await settle(1500);
    expect(people(ann)).toEqual(["ann", "bob"]);
    expect(people(bob)).toEqual(["bob", "ann"]);
    expect(eve.heard.some((message) => "move" in message)).toBe(false);
  });

  it("alone with one person, that one too", async () => {
    const { ann, bob, link } = await two();
    bob.pick("Leave");
    net.stranger("eve", keyOf(link));
    await settle();
    expect(people(ann)).toEqual(["ann", "Someone"]);
    expect(ann.button!.label).toContain("2 people");
  });

  it("only the host is shown as the host, also when someone takes their name and sends on their proof", async () => {
    const { ann, bob, link } = await two();
    await settle();
    expect(about(bob, "ann")).toBe("Host");
    const eve = net.stranger("eve", keyOf(link), { v: 1, me: said("eve", { name: "Ann", host: true, since: 0 }), entries: [] });
    await settle();
    const proof = eve.heard.find(({ host }) => host !== undefined)!.host;
    for (const host of [proof, true, {}]) eve.say({ v: 1, host });
    await settle();
    // (The real one was there first, whatever the other says.)
    expect(people(bob)).toEqual(["bob", "ann", "Ann 2"]);
    expect([about(bob, "ann"), about(bob, "Ann 2")]).toEqual(["Host", ""]);
    expect(people(ann)).toEqual(["ann", "bob", "Ann 2"]);
    eve.say({ v: 1, me: said("eve", { name: "Host" }) });
    expect(people(bob)).toEqual(["bob", "ann", "Guest"]);
  });

  it("someone who says they are a person who is reconnecting, under another name, does not take their place unseen", async () => {
    const { ann, bob, link } = await two();
    const { id } = (JSON.parse(bob.session.get(SESSION_KEY)!) as { me: { id: string } }).me;
    people(ann);
    ann.press();
    bob.close();
    net.stranger("eve", keyOf(link), { v: 1, me: said(id, { name: "Eve" }), entries: [] });
    await settle(600);
    expect(ann.said.at(-1)).toBe("Eve joined.");
    expect(people(ann)).toEqual(["ann", "bob", "Eve"]);
  });
});

it("two whose networks do not let them connect are told who, and see each other as not connected for as long as both are there", async () => {
  const { ann, bob, link } = await two();
  const cat = tab("cat");
  net.blocks = (a, b) => [a, b].sort().join() === "bob,cat";
  await join(cat, link);
  await settle(5000);
  expect(cat.said.at(-1)).toBe("A network is blocking the direct connection between you and bob: you don't see each other's changes. Copy share link still works.");
  expect(bob.said.at(-1)).toContain("between you and cat:");
  expect([people(cat), about(cat, "bob"), people(bob), about(bob, "cat")]).toEqual([["cat", "ann", "bob"], "Not connected", ["bob", "ann", "cat"], "Not connected"]);
  expect(about(ann, "cat")).toBe("");
  // (What another says does not put anyone on the list whom this browser did not try to connect to.)
  net.inject({ v: 1, with: [["zed", said("zed")]] });
  await settle();
  expect(people(cat)).toEqual(["cat", "ann", "bob"]);
  bob.pick(bob.panel ? "Leave" : (bob.press(), "Leave"));
  await settle();
  expect(people(cat)).toEqual(["cat", "ann"]);
});

it("two who cannot connect still see each other as not connected, by name, after the host removed someone", async () => {
  const { ann, bob, link } = await two();
  const [cat, dan] = [tab("cat"), tab("dan")];
  net.blocks = (a, b) => [a, b].sort().join() === "cat,dan";
  await join(cat, link);
  await join(dan, link);
  await settle(5000);
  remove(ann, "bob");
  await settle(6000);
  expect([about(cat, "dan"), about(dan, "cat")]).toEqual(["Not connected", "Not connected"]);
  expect([...cat.said, ...dan.said].filter((text) => text.includes("someone in this session"))).toEqual([]);
  expect(bob.said.at(-1)).toContain("removed you");
});

it("what someone said of who they are connected to goes with them", async () => {
  const { ann, link } = await two();
  const [cat, dan] = [tab("cat"), tab("dan")];
  // (Only the stranger can connect to Dan, and it names him.)
  net.blocks = (a, b) => a !== b && [a, b].includes("dan") && ![a, b].includes("zed");
  await join(cat, link);
  const zed = net.stranger("zed", keyOf(link), { v: 1, with: [["dan", said("dan", { name: "Ghost" })]] });
  await join(dan, link);
  await settle(5000);
  expect(about(cat, "Ghost")).toBe("Not connected");
  zed.leave();
  await settle();
  expect(people(cat)).toEqual(["cat", "ann", "bob"]);
  expect(people(ann)).toEqual(["ann", "bob", "cat"]);
});

it("the host's word on who someone is goes before a guest's", async () => {
  const { ann, link } = await two();
  const [cat, dan] = [tab("cat"), tab("dan")];
  net.blocks = (a, b) => [a, b].sort().join() === "cat,dan";
  await join(cat, link);
  await join(dan, link);
  // (A guest who says Dan is someone else, after the host did.)
  const zed = net.stranger("zed", keyOf(link));
  await settle();
  zed.say({ v: 1, with: [["dan", said("dan", { name: "Mallory" })]] });
  await settle(5000);
  expect(about(cat, "dan")).toBe("Not connected");
  expect(about(cat, "Mallory")).toBeUndefined();
});

describe("someone nobody heard coming in", () => {
  it("asks for the others once more, and then they are there", async () => {
    const { ann, link } = await two();
    const cat = tab("cat");
    net.unheard = (name, times) => name === "cat" && times < 2;
    await join(cat, link);
    expect(people(cat)).toEqual(["cat"]);
    await settle(AGAIN_MS[1]!);
    expect(net.again).toEqual(["cat", "cat"]);
    expect(people(cat)).toEqual(["cat", "ann", "bob"]);
    expect(people(ann)).toEqual(["ann", "bob", "cat"]);
    expect(cat.comments()).toEqual({ one: "1", two: "2" });
    // (And no more, now that they are.)
    await settle(AGAIN_MS.at(-1)!);
    expect(net.again).toEqual(["cat", "cat"]);
  });

  it("also after the host moved everyone because someone was removed", async () => {
    const { ann, link } = await two();
    const cat = tab("cat");
    await join(cat, link);
    net.unheard = (name, times) => name === "cat" && times < 1;
    remove(ann, "bob");
    await settle(2000);
    expect(about(cat, "ann")).toBe("Host, Reconnecting");
    await settle(AGAIN_MS[0]!);
    expect(people(cat)).toEqual(["cat", "ann"]);
    expect(about(cat, "ann")).toBe("Host");
    cat.edit({ put: [note("one", "by cat")] });
    await settle();
    expect(ann.comments().one).toBe("by cat");
  });

  /** Four in a session, and the host removes one: in the room they move to, bob and cat do not find each other. */
  async function removedAndApart(before = (): void => undefined): Promise<{ bob: Tab; cat: Tab }> {
    const { ann, bob, link } = await two();
    const [cat, dan] = [tab("cat"), tab("dan")];
    await join(cat, link);
    await join(dan, link);
    net.apart = (name, other, times) => times < 1 && [name, other].sort().join() === "bob,cat";
    before();
    remove(ann, "dan");
    await settle(2000);
    return { bob, cat };
  }

  /** The nth signature check from now on takes 60 ms of real time: which of bob, cat and dan moves last is a race. */
  function slowCheck(nth: number): () => number {
    const counted = crypto.subtle.verify;
    let calls = 0;
    const slowed = (...args: Parameters<typeof counted>): Promise<boolean> => {
      if (++calls !== nth) return counted(...args);
      busy++;
      return new Promise((done) => tick(done, 60)).then(() => counted(...args)).finally(() => busy--);
    };
    Object.defineProperty(crypto.subtle, "verify", { configurable: true, value: slowed });
    onTestFinished(() => void Object.defineProperty(crypto.subtle, "verify", { configurable: true, value: counted }));
    return () => calls;
  }

  it.each([1, 2, 3])("who was never met hears nothing, also when signature check %i of the removal is slow", async (nth) => {
    let calls = (): number => 0;
    const { bob, cat } = await removedAndApart(() => (calls = slowCheck(nth)));
    expect(calls()).toBeGreaterThanOrEqual(nth);
    expect([about(bob, "cat"), about(cat, "bob")]).toEqual(["Reconnecting", "Reconnecting"]);
  });

  it("two kept apart hear nothing from each other until they meet", async () => {
    const key = { id: "room" } as RoomKey;
    const peer = (name: string): { room: Room; heard: unknown[]; gone: string[] } => {
      const heard: unknown[] = [];
      const gone: string[] = [];
      const room = net.connect({ name, run: (work) => work() })(key, {
        message: (data) => void heard.push(data),
        joined: () => undefined,
        left: (who) => void gone.push(who),
        failed: () => undefined,
      }) as Room;
      return { room, heard, gone };
    };
    net.apart = (name, other, times) => times < 1 && [name, other].sort().join() === "bob,cat";
    const [ann, bob, cat] = [peer("ann"), peer("bob"), peer("cat")];
    await quiet();
    bob.room.send({ to: "all" });
    bob.room.send({ to: "cat" }, "cat");
    expect([ann.heard, cat.heard]).toEqual([[{ to: "all" }], []]);
    cat.room.again!();
    await quiet();
    bob.room.send({ to: "all, later" });
    expect(cat.heard).toEqual([{ to: "all, later" }]);
    // (Who was never met is not heard leaving either.)
    const dan = peer("dan");
    net.apart = (name, other) => [name, other].includes("eve");
    const eve = peer("eve");
    await quiet();
    eve.room.leave();
    expect([ann.gone, dan.gone]).toEqual([[], []]);
  });

  it("also two who do not find each other in the room they moved to, though both are with someone else", async () => {
    const { bob, cat } = await removedAndApart();
    expect([about(bob, "cat"), about(cat, "bob")]).toEqual(["Reconnecting", "Reconnecting"]);
    expect(about(bob, "ann")).toBe("Host");
    await settle(AGAIN_MS[0]!);
    expect([about(bob, "cat"), about(cat, "bob")]).toEqual(["", ""]);
    cat.edit({ put: [note("one", "by cat")] });
    await settle();
    expect(bob.comments().one).toBe("by cat");
  });

  it("also the host, when nobody hears them in the room they moved the others to", async () => {
    const { ann, link } = await two();
    const cat = tab("cat");
    await join(cat, link);
    net.unheard = (name, times) => name === "ann" && times < 1;
    remove(ann, "bob");
    await settle(2000);
    expect(about(ann, "cat")).toBe("Reconnecting");
    await settle(AGAIN_MS[0]!);
    expect(net.again).toContain("ann");
    expect(about(ann, "cat")).toBe("");
  });

  it("also when they lose everyone, and nobody hears them come back", async () => {
    const { ann, bob } = await two();
    net.cut("bob");
    await settle(AGAIN_MS[0]! - 1000);
    expect(net.again).toEqual([]);
    await settle(1000);
    expect(net.again).toEqual(expect.arrayContaining(["ann", "bob"]));
    net.heal("bob");
    await settle();
    const asked = net.again.length;
    await settle(AGAIN_MS.at(-1)!);
    expect(net.again).toHaveLength(asked);
    expect([people(ann), people(bob)]).toEqual([["ann", "bob"], ["bob", "ann"]]);
  });

  it("someone whose connection is lost for long is not said to have left, and is back when it comes", async () => {
    const { ann, bob } = await two();
    net.cut("ann");
    await settle(GRACE_MS + 1000);
    expect(bob.said.at(-1)).toBe("The connection to ann, who started the session, is lost. It goes on, and the link still works.");
    expect(ann.said.at(-1)).toBe("The connection to bob is lost.");
    // (An open list shows who is there, and nothing is said.)
    for (const one of [ann, bob]) one.panel?.close();
    net.heal("ann");
    await settle(AGAIN_MS.at(-1)!);
    expect([ann.said.at(-1), bob.said.at(-1)]).toEqual(["bob is back.", "ann is back."]);
    expect([people(ann), people(bob)]).toEqual([["ann", "bob"], ["bob", "ann"]]);
    bob.pick(bob.panel ? "Leave" : (bob.press(), "Leave"));
    await settle();
    expect(ann.said.at(-1)).toBe("bob left.");
  });

  it("stops after a few times, and at once when they leave", async () => {
    const { ann, bob, link } = await two();
    for (const one of [ann, bob]) one.pick(one.panel ? "Leave" : (one.press(), "Leave"));
    const [cat, dan] = [tab("cat"), tab("dan")];
    net.unheard = () => true;
    await join(cat, link);
    await join(dan, link);
    await settle(AGAIN_MS[0]!);
    if (!dan.panel) dan.press();
    dan.pick("Leave");
    await settle(AGAIN_MS.at(-1)! * 2);
    expect(net.again.filter((name) => name === "cat").length).toBe(AGAIN_MS.length);
    expect(net.again.filter((name) => name === "dan").length).toBe(1);
  });

  it("is never the host who waits for the first guest: nobody is there to hear it", async () => {
    const ann = tab("ann");
    load(ann);
    ann.press();
    await settle();
    ann.pick("Start and copy link", "ann");
    await settle(AGAIN_MS.at(-1)! * 2);
    expect(net.again).toEqual([]);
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

  it("what comes in while the person drags a mark waits for the release, in one go, and everyone ends up the same", async () => {
    const { ann, bob } = await two();
    const before = ann.comments();
    ann.hold();
    bob.edit({ put: [note("one", "by bob")] });
    await settle();
    const { held } = ann;
    bob.edit({ put: [note("three", "new")], remove: ["two"] });
    bob.edit({ put: [note("four", "came")] });
    await settle();
    bob.edit({ remove: ["four"] });
    await settle();
    expect(ann.comments()).toEqual(before);
    expect(ann.held).toBe(held);
    ann.release({ put: [note("one", "moved by ann")] });
    await settle();
    expect(ann.comments()).toEqual({ one: expect.stringMatching(/by (ann|bob)$/) as string, three: "new" });
    expect(bob.comments()).toEqual(ann.comments());
  });

  it("what waited for the release is not lost when the page goes to another path first", async () => {
    const { ann, bob } = await two();
    ann.hold();
    bob.edit({ put: [note("one", "by bob")] });
    await settle();
    ann.route("/b");
    ann.release();
    expect(ann.comments()).toEqual({});
    bob.edit({ put: [note("three", "new")] });
    await settle();
    ann.route("/a");
    expect(ann.comments()).toMatchObject({ one: "by bob", three: "new" });
    // (There and back while they still press.)
    ann.hold();
    bob.edit({ put: [note("one", "again")] });
    await settle();
    ann.route("/b");
    ann.route("/a");
    ann.release();
    expect(ann.comments()).toMatchObject({ one: "again", three: "new" });
    bob.edit({ put: [note("one", "and again")] });
    await settle();
    expect(ann.comments().one).toBe("and again");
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

  it("their own version is kept too when a newcomer greets them before the one who has a later version", async () => {
    const { ann, bob, link } = await two();
    bob.pick("Leave");
    bob.edit({ put: [note("one", "bob's one"), note("two", "bob's two")] });
    for (const comment of ["a", "b", "c", "ann's"]) ann.edit({ put: [note("one", comment), note("two", comment)] });
    ann.edit({ remove: ["two"] });
    await settle();
    net.cut("ann");
    net.stranger("cat", keyOf(link), { v: 1, me: said("cat"), entries: [] });
    await join(bob, link);
    expect(bob.said.at(-1)).toContain("is in the live session now");
    net.heal("ann");
    await settle();
    expect(bob.comments().one).toBe("ann's");
    expect(Object.values(bob.comments()).sort()).toEqual(["ann's", "bob's one", "bob's two"]);
    expect(bob.said.join()).toContain("copies");
    // (And that was for the greeting: a later change of Ann's makes no copy.)
    ann.edit({ put: [note("one", "ann's again")] });
    await settle();
    expect(Object.values(bob.comments()).sort()).toEqual(["ann's again", "bob's one", "bob's two"]);
  });

  describe("when the overlay has a break right after what came in was put in", () => {
    /** Ann's change is on Bob's page, and the overlay did not come to the rest yet. */
    async function inTheBreak() {
      const made = await two();
      made.bob.hold();
      made.ann.edit({ put: [note("one", "by ann"), note("three", "new")], remove: ["two"] });
      await settle();
      made.bob.takeOne();
      expect(made.bob.comments()).toEqual({ one: "by ann", three: "new" });
      return made;
    }
    /** Bob comes back to the page, and Ann changed the note once more: nothing was Bob's own, so there is no copy. */
    async function backAgain({ ann, bob }: { ann: Tab; bob: Tab }) {
      ann.edit({ put: [note("one", "by ann again")] });
      await settle();
      bob.said.length = 0;
      load(bob, "/a");
      await settle();
      expect(bob.comments()).toEqual({ one: "by ann again", three: "new" });
      expect(ann.comments()).toEqual(bob.comments());
      expect(bob.said.join()).not.toContain("copies");
    }

    it("going to another path then does not make it look like a change of theirs", async () => {
      const made = await inTheBreak();
      made.bob.route("/b");
      await backAgain(made);
    });

    it("nor does taking the notes off the page", async () => {
      const made = await inTheBreak();
      made.bob.close();
      await backAgain(made);
    });

    it("nor does closing the page", async () => {
      const made = await inTheBreak();
      made.bob.run(() => window.dispatchEvent(new Event("beforeunload")));
      const kept = new Map(made.bob.session);
      made.bob.close();
      made.bob.session = kept;
      await backAgain(made);
    });
  });

  it.each(["before", "right after"])("what the host added on their own goes out also when they go to another path %s the others said what they have", async (when) => {
    const { ann, bob } = await two();
    ann.close();
    ann.notes.set("/a", [...ann.here(), note("new", "new")]);
    load(ann);
    if (when === "before") ann.route("/b");
    else ann.hold();
    await settle();
    if (when === "right after") {
      ann.takeOne();
      ann.route("/b");
      ann.release();
    }
    await settle();
    expect(bob.comments()).toEqual({ one: "1", two: "2" });
    ann.route("/a");
    await settle();
    expect(bob.comments()).toEqual({ one: "1", two: "2", new: "new" });
  });

  it("what they did last goes out before the page closes", async () => {
    const { ann, bob } = await two();
    bob.edit({ put: [note("one", "last words")] });
    bob.run(() => window.dispatchEvent(new Event("beforeunload")));
    expect(ann.comments().one).toBe("last words");
  });

  it("the host's copies are theirs alone, also after a reload, and they are told when other notes of theirs go in", async () => {
    const { ann, bob, link } = await two();
    ann.close();
    ann.session.clear();
    ann.notes.set("/a", [note("one", "ann's own"), note("two", "2")]);
    for (const comment of ["a", "bob's"]) bob.edit({ put: [note("one", comment)] });
    await settle(9000);
    await join(ann, link);
    expect(Object.values(ann.comments()).sort()).toEqual(["2", "ann's own", "bob's"]);
    ann.notes.set("/a", [...ann.here(), note("new", "new")]);
    ann.said.length = 0;
    load(ann);
    await settle();
    expect(bob.comments()).toEqual({ one: "bob's", two: "2", new: "new" });
    expect(ann.said.join()).toContain("is in the live session now");
    // Changing the copy is sharing it, as with any note.
    const copy = ann.here().find(({ comment }) => comment === "ann's own")!;
    ann.edit({ put: [{ ...copy, comment: "for all" }] });
    await settle();
    expect(Object.values(bob.comments())).toContain("for all");
  });

  it("the host who comes back when nobody is there still has the session's notes for who comes next", async () => {
    const { ann, bob, link } = await two();
    bob.close();
    ann.close();
    await settle();
    ann.session.clear();
    ann.notes.set("/a", [note("one", "changed meanwhile"), note("two", "2"), note("new", "3")]);
    load(ann, "/a", link);
    // (The name they had there is suggested, also one that was never saved as theirs.)
    ann.local.delete("doodl-notes:live-name");
    ann.close();
    load(ann, "/a", link);
    ann.pick("Join");
    await settle();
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

describe("guests", () => {
  it("who give no name are numbered, the same for everyone and in their own list, and keep the number", async () => {
    const { ann, bob, link } = await two();
    const [one, other] = [tab("one"), tab("other")];
    await join(one, link, "Guest");
    await join(other, link, "");
    for (const each of [ann, bob]) expect(people(each).slice(-2)).toEqual(["Guest 1", "Guest 2"]);
    expect(people(other)).toEqual(["Guest 2", "ann", "bob", "Guest 1"]);
    one.pick("Leave");
    await settle();
    load(other);
    await settle();
    expect(people(other)).toEqual(["Guest 2", "ann", "bob"]);
    // The next one takes the free number, and an invitation from a guest does not name them.
    other.pick("Copy link");
    await settle();
    expect(other.copied.at(-1)!.split(".")).toHaveLength(link.split(".").length - 1);
    const third = tab("third");
    await join(third, link, "Guest");
    expect(people(third)[0]).toBe("Guest 1");
  });
});

const remove = (of: Tab, name: string): void => {
  people(of);
  of.run(() => of.panel!.content.querySelector<HTMLElement>(`[aria-label="Remove ${name}"]`)!.click());
};

describe("removing someone", () => {
  const canRemove = (of: Tab): boolean => (people(of), of.panel!.content.querySelector(".live-remove") !== null);

  it("is the host's: the others go on without the one who was removed, who gets nothing more and cannot come back", async () => {
    const { ann, bob, link } = await two();
    const cat = tab("cat");
    await join(cat, link);
    expect([ann, bob, cat].map(canRemove)).toEqual([true, false, false]);
    remove(ann, "bob");
    await settle(1500);
    expect(people(ann)).toEqual(["ann", "cat"]);
    expect(people(cat)).toEqual(["cat", "ann"]);
    expect(bob.said.at(-1)).toContain("removed you");
    expect(bob.button!.text).toBe("Live");
    expect(cat.said.at(-1)).toContain("removed bob");
    cat.edit({ put: [note("one", "after bob")] });
    await settle();
    expect(ann.comments().one).toBe("after bob");
    expect(bob.comments()).toEqual({ one: "1", two: "2" });
    // By the link they have they only hear that there is a new one.
    load(bob, "/a", link);
    bob.pick("Join");
    await settle();
    expect(bob.said.at(-1)).toContain("Ask the host for it");
    expect(bob.button!.text).toBe("Live");
    expect(people(ann)).toEqual(["ann", "cat"]);
    // The new link works, and the host can do it again, also after a reload.
    people(ann);
    ann.pick("Copy link");
    await settle();
    expect(ann.copied.at(-1)).not.toBe(link);
    const dan = tab("dan");
    await join(dan, ann.copied.at(-1)!);
    expect(dan.comments()).toEqual({ one: "after bob", two: "2" });
    load(ann);
    await settle();
    remove(ann, "dan");
    await settle(1500);
    expect(people(ann)).toEqual(["ann", "cat"]);
    expect(people(cat)).toEqual(["cat", "ann"]);
  });

  it("someone who was reloading meanwhile is told that there is a new link, and goes on by it", async () => {
    const { ann, link } = await two();
    const cat = tab("cat");
    await join(cat, link);
    cat.close();
    remove(ann, "bob");
    await settle(1500);
    load(cat);
    await settle();
    expect(cat.said.at(-1)).toContain("Ask the host for it");
    expect(cat.button!.text).toBe("Live");
    people(ann);
    ann.pick("Copy link");
    await settle();
    await join(cat, ann.copied.at(-1)!);
    // (The connection they had before is waited for, as after any move.)
    await settle(30_000);
    expect(people(ann)).toEqual(["ann", "cat"]);
    expect(cat.comments()).toEqual({ one: "1", two: "2" });
    expect(ann.comments()).toEqual({ one: "1", two: "2" });
  });

  it("a session is forgotten with its keys a week after the last change", async () => {
    const { ann } = await two();
    ann.close();
    for (const store of [ann.session, ann.local]) {
      const saved = JSON.parse(store.get(SESSION_KEY)!) as { at: number };
      store.set(SESSION_KEY, JSON.stringify({ ...saved, at: saved.at - 8 * 24 * 3_600_000 }));
    }
    const asked = net.asked;
    load(ann);
    await settle();
    expect(net.asked).toBe(asked);
    expect([ann.session, ann.local].map((store) => store.has(SESSION_KEY))).toEqual([false, false]);
  });

  it("cannot be done by someone who only says that they are the host", async () => {
    const { ann, bob, link } = await two();
    net.inject({ v: 1, me: { id: "s", name: "S", color: 1, host: true, since: 1, away: false } });
    const asked = net.asked;
    const to = { id: "A".repeat(22), key: "b".repeat(43), without: ["ann"] };
    // (A key pair of one's own signs well, but it is not the one of this room.)
    const { secret } = await makeRoom();
    const room = readInvite(link.split("#doodl-live=")[1])!.key;
    for (const signed of [{}, { by: "", sign: "" }, { by: 1, sign: {} }, await signAs(secret, room, ["move", to.id, to.key, ...to.without])]) net.inject({ v: 1, move: { ...to, ...signed } });
    for (const removed of [true, {}, await signAs(secret, room, ["removed", "bob"])]) net.inject({ v: 1, removed });
    for (const ended of [true, {}, await signAs(secret, room, ["ended"])]) net.inject({ v: 1, ended });
    await settle();
    expect(net.asked).toBe(asked);
    expect(people(bob)).toContain("ann");
    expect(people(ann)).toContain("bob");
  });

  /** Someone who says they are bob, by bob's id. */
  const idOf = (of: Tab): string => (JSON.parse(of.session.get(SESSION_KEY)!) as { me: { id: string } }).me.id;
  /** What the host signed that this one was told. (It is said until they leave the room.) */
  const words = (heard: Record<string, unknown>[]): string[] => [...new Set(heard.flatMap((message) => Object.keys(message)))].filter((key) => ["move", "removed", "ended"].includes(key));

  it("is of a connection: someone who says they are another does not take them along", async () => {
    const { ann, bob, link } = await two();
    const mal = net.stranger("mal", keyOf(link), { v: 1, me: said(idOf(bob), { name: "mal" }) });
    await settle();
    remove(ann, "mal");
    await settle(1500);
    expect(people(ann)).toEqual(["ann", "bob"]);
    expect(people(bob)).toEqual(["bob", "ann"]);
    expect(words(mal.heard)).toEqual(["removed"]);
  });

  it("holds for someone who takes another id and name right after the press, or opens a second window", async () => {
    const { ann, link } = await two();
    const mal = net.stranger("mal", keyOf(link), { v: 1, me: said("mal") });
    await settle();
    remove(ann, "mal");
    mal.say({ v: 1, me: said("other") });
    const second = net.stranger("mal-2", keyOf(link), { v: 1, me: said("second") });
    await settle(1500);
    expect(words(mal.heard)).toEqual(["removed"]);
    expect(words(second.heard)).toEqual(["ended"]);
    expect(people(ann)).toEqual(["ann", "bob"]);
  });

  it("of two, one right after the other: everyone else is over, however slow the network", async () => {
    const { ann, bob, link } = await two();
    const [cat, dan] = [tab("cat"), tab("dan")];
    for (const one of [cat, dan]) await join(one, link);
    net.slow = (name) => ({ ann: 400, cat: 4000, dan: 2000 })[name] ?? 0;
    remove(ann, "bob");
    await settle(700);
    remove(ann, "dan");
    await settle();
    // (They wait for cat.)
    expect(about(ann, "dan")).toBe("Removing");
    await settle(12_000);
    expect(people(ann)).toEqual(["ann", "cat"]);
    expect(people(cat)).toEqual(["cat", "ann"]);
    for (const one of [bob, dan]) {
      expect(one.said.at(-1)).toContain("removed you");
      expect(one.button!.text).toBe("Live");
    }
    cat.edit({ put: [note("one", "after both")] });
    await settle();
    expect([ann, bob, dan].map((one) => one.comments().one)).toEqual(["after both", "1", "1"]);
  });

  it("does not wait forever for someone who does not come, and they are still told where to go when they do", async () => {
    const { ann, bob, link } = await two();
    const [cat, dan] = [tab("cat"), tab("dan")];
    for (const one of [cat, dan]) await join(one, link);
    net.slow = (name) => (name === "cat" ? 45_000 : 0);
    remove(ann, "bob");
    await settle(1000);
    remove(ann, "dan");
    await settle(28_000);
    expect(about(ann, "dan")).toBe("Removing");
    await settle(3000);
    expect(dan.said.at(-1)).toContain("removed you");
    expect(people(ann)).toEqual(["ann"]);
    // Cat comes to the second room when everyone has gone on to the third.
    net.slow = () => 0;
    await settle(20_000);
    expect(people(cat)).toEqual(["cat", "ann"]);
    expect(people(ann)).toEqual(["ann", "cat"]);
    expect(bob.button!.text).toBe("Live");
  });

  it("is said again to who did not hear it", async () => {
    const { ann, bob, link } = await two();
    const cat = tab("cat");
    await join(cat, link);
    let lost = 0;
    net.loses = (data, to) => (to === "cat" && "move" in data) || (to === "bob" && "removed" in data) ? lost++ < 4 : false;
    remove(ann, "bob");
    await settle(1000);
    expect([bob, cat].map((one) => one.said.length)).toEqual([0, 0]);
    await settle(3500);
    expect(bob.said.at(-1)).toContain("removed you");
    expect(people(cat)).toEqual(["cat", "ann"]);
    expect([about(ann, "cat"), about(cat, "ann")]).toEqual(["", "Host"]);
  });

  it("while the host's own connection is gone: the others follow when it is back", async () => {
    const { ann, bob, link } = await two();
    const cat = tab("cat");
    await join(cat, link);
    net.cut("ann");
    await settle(1000);
    remove(ann, "bob");
    await settle(1000);
    net.heal("ann");
    await settle(1500);
    expect(people(ann)).toEqual(["ann", "cat"]);
    expect(people(cat)).toEqual(["cat", "ann"]);
    expect(bob.said.at(-1)).toContain("removed you");
  });

  it("from another path: a reload goes to the new room, not to the one that was left", async () => {
    const { ann, link } = await two();
    const cat = tab("cat");
    await join(cat, link);
    ann.route("/b");
    cat.route("/b");
    await settle();
    remove(ann, "bob");
    await settle(1500);
    const bob = net.stranger("bob-again", keyOf(link), { v: 1, me: said("bob") });
    for (const one of [ann, cat]) load(one, "/a");
    await settle(1500);
    expect(people(ann)).toEqual(["ann", "cat"]);
    ann.edit({ put: [note("one", "after the removal")] });
    await settle();
    expect(cat.comments().one).toBe("after the removal");
    expect(JSON.stringify(bob.heard)).not.toContain("after the removal");
    // (And ann is the host there.)
    expect([ann, cat].map(canRemove)).toEqual([true, false]);
  });

  it("what the host signed holds for its room, its words and nothing else", async () => {
    const [mine, other] = [await makeRoom(), await makeRoom()];
    const signed = await signAs(mine.secret, mine.key, ["removed", "bob"]);
    expect(await saidByHost(signed, mine.key, ["removed", "bob"])).toBe(true);
    expect(await saidByHost(signed, mine.key, ["removed", "ann"])).toBe(false);
    expect(await saidByHost(signed, other.key, ["removed", "bob"])).toBe(false);
    expect(await saidByHost({ ...signed, by: other.secret.split(".")[0] }, mine.key, ["removed", "bob"])).toBe(false);
    expect(await saidByHost({ ...signed, sign: "%%" }, mine.key, ["removed", "bob"])).toBe(false);
  });
});

describe("the host", () => {
  const isHost = (of: Tab, name: string): boolean => about(of, name)!.includes("Host");

  it("is the one connection that can prove it, and stays the host under another name", async () => {
    const { ann, bob, link } = await two();
    const eve = net.stranger("eve", keyOf(link), { v: 1, me: said("eve"), entries: [] });
    await settle();
    const proof = eve.heard.find((message) => message.host)!.host;
    eve.say({ v: 1, host: proof });
    await settle();
    expect([isHost(bob, "ann"), isHost(bob, "eve")]).toEqual([true, false]);
    people(ann);
    ann.run(() => {
      const field = ann.panel!.content.querySelector("input")!;
      field.value = "Anna";
      field.dispatchEvent(new Event("input"));
    });
    await settle();
    expect(isHost(bob, "Anna")).toBe(true);
  });

  it("keeps their key when the connection does not load, and when another tab of theirs is in the session or leaves it", async () => {
    const { ann, link } = await two();
    const secret = (of: Tab): unknown => (JSON.parse(of.local.get(SESSION_KEY)!) as { secret?: string }).secret;
    const had = secret(ann);
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    ann.load(live({ connect: () => Promise.reject(new Error("offline")) }));
    await settle();
    expect(ann.said.at(-1)).toContain("Could not start");
    expect(secret(ann)).toBe(had);
    load(ann);
    await settle();
    // The second tab has the site's storage in common, and came by the new link: it is not the one who made that room.
    remove(ann, "bob");
    await settle(1500);
    people(ann);
    ann.pick("Copy link");
    await settle();
    const other = tab("other");
    other.local = ann.local;
    await join(other, ann.copied.at(-1)!);
    const now = secret(ann);
    expect(now).toBeDefined();
    remove(ann, "other");
    await settle(1500);
    expect(secret(ann)).toBeDefined();
    load(ann);
    await settle();
    expect(people(ann)[0]).toBe("ann");
    expect(link).not.toBe(ann.copied.at(-1));
  });
});

it("a note the page cannot show is not passed on", async () => {
  const { ann, bob } = await two();
  bob.cannotShow = ({ comment }) => comment === "odd";
  ann.edit({ put: [note("one", "odd"), note("new", "odd")] });
  await settle();
  expect(bob.comments()).toEqual({ one: "1", two: "2" });
  ann.close();
  await settle(9000);
  const cat = tab("cat");
  people(bob);
  bob.pick("Copy link");
  await settle();
  await join(cat, bob.copied.at(-1)!);
  expect(cat.comments()).toEqual({ one: "1", two: "2" });
});

it("what an older page does not know of a note is passed on all the same", async () => {
  const { ann, bob } = await two();
  bob.reads = ({ id, comment, createdAt }) => ({ id, comment, createdAt }) as Note;
  ann.edit({ put: [{ ...note("one", "new kind"), later: true } as Note] });
  await settle();
  ann.close();
  await settle(9000);
  const cat = tab("cat");
  people(bob);
  bob.pick("Copy link");
  await settle();
  await join(cat, bob.copied.at(-1)!);
  expect(cat.here()).toContainEqual({ ...note("one", "new kind"), later: true });
});

describe("pointers", () => {
  it("go to the others with the name and colour, a press counts, and one that leaves the page is gone", async () => {
    const { ann, bob } = await two();
    bob.point("0.5/0.5//1");
    expect(ann.pointers).toEqual([expect.objectContaining({ id: "bob", at: "0.5/0.5//1", label: "bob", presses: 0 })]);
    bob.point("0.5/0.5//1", true);
    expect(ann.pointers![0]!.presses).toBe(1);
    expect(bob.pointers).toEqual([]);
    bob.point(undefined);
    expect(ann.pointers).toEqual([]);
  });

  it("are there for as long as the session is, and nothing listens to the pointer without one", async () => {
    const cat = tab("cat");
    cat.load(live({ connect: net.connect(cat) }));
    expect(cat.pointers).toBeUndefined();
    const { ann, bob } = await two();
    expect([ann.pointers, bob.pointers]).toEqual([[], []]);
    bob.pick("Leave");
    expect(bob.pointers).toBeUndefined();
    ann.close();
    expect(ann.pointers).toBeUndefined();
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

it("a change that was lost on the way when someone left arrives after all, and nothing is copied or told twice", async () => {
  const { ann, bob, link } = await two();
  const cat = tab("cat");
  await join(cat, link);
  await settle(1000);
  const told = cat.said.length;
  net.loses = (data, to) => to === "cat" && "entries" in data;
  ann.edit({ put: [note("one", "typed while bob left")] });
  await settle(100);
  net.loses = () => false;
  expect(cat.comments().one).toBe("1");
  bob.close();
  await settle(1500);
  expect(cat.comments()).toEqual({ one: "typed while bob left", two: "2" });
  expect(ann.comments()).toEqual(cat.comments());
  expect(cat.said).toHaveLength(told);
});

it("leaving forgets the session: a reload does not go back in", async () => {
  const { ann } = await two();
  ann.pick("Leave");
  const asked = net.asked;
  load(ann);
  await settle();
  expect(net.asked).toBe(asked);
});
