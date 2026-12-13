// @vitest-environment jsdom
/** What the connection is asked for. (The connection itself is tried in real browsers: `scripts/three-browsers.mjs`.) */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STAYS_MS, connectPeers as connect } from "../room";

const joinRoom = vi.hoisted(() => vi.fn());
vi.mock("@trystero-p2p/nostr", () => ({ joinRoom }));

const events = { message: vi.fn(), joined: vi.fn(), left: vi.fn(), failed: vi.fn() };
const key = { id: "room", key: "secret" };
let receive: (text: string, from: { peerId: string }) => void;
/** (A room listens to the page until it is left.) */
const open: ReturnType<typeof connect>[] = [];
const connectPeers: typeof connect = (...how) => {
  const room = connect(...how);
  open.push(room);
  return room;
};
afterEach(() => open.splice(0).forEach((room) => room.leave()));
beforeEach(() => {
  vi.clearAllMocks();
  joinRoom.mockReturnValue({
    makeAction: () => ({ send: async () => undefined, onMessage: (listener: typeof receive) => void (receive = listener) }),
    onPeerJoin: vi.fn(),
    onPeerLeave: vi.fn(),
    onError: vi.fn(),
    leave: async () => undefined,
    getSelf: async () => ({ peerId: "me" }),
  });
});

it("twelve public relays, everyone connected to everyone, and a limit on what is taken in", () => {
  connectPeers({}, key, events);
  expect(joinRoom).toHaveBeenCalledWith({ appId: "doodl-notes-live", password: "secret", maxReceiveBytes: 8_000_000, relayConfig: { redundancy: 12 } }, "room");
});

it("asks for the others again by coming in again, and sends to the room it is in now", () => {
  const rooms: { leave: ReturnType<typeof vi.fn>; send: ReturnType<typeof vi.fn> }[] = [];
  const made = joinRoom() as object;
  joinRoom.mockClear();
  joinRoom.mockImplementation(() => {
    const room = { leave: vi.fn(async () => undefined), send: vi.fn(async () => undefined) };
    rooms.push(room);
    return { ...made, leave: room.leave, makeAction: () => ({ send: room.send, onMessage: vi.fn() }) };
  });
  const room = connectPeers({}, key, events);
  room.again!();
  expect(joinRoom.mock.calls[1]).toEqual(joinRoom.mock.calls[0]);
  room.send("hi");
  expect(rooms.map(({ leave, send }) => [leave.mock.calls.length, send.mock.calls.length])).toEqual([[1, 0], [0, 1]]);
  room.leave();
  expect(rooms[1]!.leave).toHaveBeenCalledOnce();
});

describe("a page that may go", () => {
  let leaves = 0;
  let room: ReturnType<typeof connectPeers>;
  beforeEach(() => {
    vi.useFakeTimers();
    leaves = 0;
    let meet: (from: { peerId: string }) => void;
    const made = joinRoom() as object;
    joinRoom.mockClear();
    joinRoom.mockImplementation(() => ({ ...made, onPeerJoin: (listener: typeof meet) => void (meet = listener), leave: async () => void leaves++ }));
    room = connectPeers({}, key, events);
    meet!({ peerId: "ann" });
    meet!({ peerId: "bob" });
  });
  afterEach(() => void vi.useRealTimers());
  const say = (type: string, persisted = false): void => void window.dispatchEvent(Object.assign(new Event(type), { persisted }));
  const entered = (): number => joinRoom.mock.calls.length;

  it("and stays (a download, a mail link, \"Stay\") comes in again, once, and everyone is gone until they are met again", () => {
    say("beforeunload");
    say("beforeunload");
    vi.advanceTimersByTime(STAYS_MS - 1);
    expect([entered(), events.left.mock.calls]).toEqual([1, []]);
    vi.advanceTimersByTime(STAYS_MS * 3);
    expect([entered(), events.left.mock.calls]).toEqual([2, [["ann"], ["bob"]]]);
    say("beforeunload");
    vi.advanceTimersByTime(STAYS_MS);
    expect([entered(), events.left.mock.calls.length]).toEqual([3, 2]);
  });

  it("and goes leaves, also when the next page was slow to come or there was no word before", () => {
    say("beforeunload");
    vi.advanceTimersByTime(STAYS_MS);
    const before = leaves;
    say("pagehide");
    expect(leaves).toBe(before + 1);
    vi.advanceTimersByTime(STAYS_MS * 3);
    expect(entered()).toBe(2);
  });

  it("and is shown again as it was comes in again; a page that loads does not", () => {
    say("pageshow");
    expect(entered()).toBe(1);
    say("beforeunload");
    say("pagehide", true);
    vi.advanceTimersByTime(STAYS_MS * 3);
    expect(entered()).toBe(1);
    say("pageshow", true);
    expect([entered(), events.left.mock.calls]).toEqual([2, [["ann"], ["bob"]]]);
  });

  it("does nothing for a session that was left", () => {
    say("beforeunload");
    room.leave();
    vi.advanceTimersByTime(STAYS_MS * 3);
    for (const type of ["beforeunload", "pagehide", "pageshow"]) say(type, true);
    vi.advanceTimersByTime(STAYS_MS * 3);
    expect([entered(), leaves]).toEqual([1, 1]);
  });
});

it("only the relays and the TURN servers that are named", () => {
  const turn = [{ urls: "turn:turn.test" }];
  connectPeers({ relays: ["wss://relay.test"], turn }, key, events);
  expect(joinRoom.mock.calls[0]![0]).toMatchObject({ relayConfig: { urls: ["wss://relay.test"] }, turnConfig: turn });
});

it("gives what others send as data, drops what does not read, and knows its own name", async () => {
  const room = connectPeers({}, key, events);
  receive("{not json", { peerId: "x" });
  receive('{"v":1}', { peerId: "x" });
  expect(events.message.mock.calls).toEqual([[{ v: 1 }, "x"]]);
  expect(await room.self!()).toBe("me");
});

it("says who could not be connected to, and when nobody can be found", () => {
  connectPeers({}, key, events);
  const [[onError]] = (joinRoom.mock.results[0]!.value as { onError: ReturnType<typeof vi.fn> }).onError.mock.calls as [[(error: object) => void]];
  onError({ code: "peer-connect-failed", peerId: "eve" });
  onError({ code: "relay-failed" });
  onError({ code: "decrypt-failed", peerId: "x" });
  expect(events.failed.mock.calls).toEqual([["peer", "eve"], ["relay"]]);
});
