/**
 * One person's connection, loaded in a frame of its own: each frame is a browser page to the library, with its own name.
 * Not a test; `rejoin.browser.test.ts` loads it. (The browsers are on one machine: no outside server finds their address.)
 */

import { connectPeers } from "../room";
import type { RoomKey } from "../room";

const Connection = window.RTCPeerConnection;
window.RTCPeerConnection = class extends Connection {
  constructor(config?: RTCConfiguration) {
    super({ ...config, iceServers: [] });
  }
};

export function enter(relays: string[], key: RoomKey) {
  const peers = new Set<string>();
  const room = connectPeers({ relays }, key, {
    message: () => undefined,
    joined: (peer) => void peers.add(peer),
    left: (peer) => void peers.delete(peer),
    failed: () => undefined,
  });
  return { peers, room };
}
