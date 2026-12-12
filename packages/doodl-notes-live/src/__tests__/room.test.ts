/** What the connection is asked for. (The connection itself is tried in real browsers: `scripts/three-browsers.mjs`.) */

import { beforeEach, expect, it, vi } from "vitest";
import { connectPeers } from "../room";

const joinRoom = vi.hoisted(() => vi.fn());
vi.mock("@trystero-p2p/nostr", () => ({ joinRoom, scale: () => "scale" }));

const events = { message: vi.fn(), joined: vi.fn(), left: vi.fn(), failed: vi.fn() };
const key = { id: "room", key: "secret" };
let receive: (text: string, from: { peerId: string }) => void;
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

it("twelve public relays, people who find each other through others, and a limit on what is taken in", () => {
  connectPeers({}, key, events);
  expect(joinRoom).toHaveBeenCalledWith({ appId: "doodl-notes-live", password: "secret", maxReceiveBytes: 8_000_000, use: ["scale"], relayConfig: { redundancy: 12 } }, "room");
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
