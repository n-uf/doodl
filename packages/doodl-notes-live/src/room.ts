/**
 * The way to the other browsers: a WebRTC room, with the introduction done over public Nostr relays (Trystero). This is
 * the only file that knows Trystero, and it is loaded only when a session starts. Another way to connect (a relay of
 * one's own) is another `Connect`.
 */

import { joinRoom } from "@trystero-p2p/nostr";

export interface RoomKey {
  id: string;
  /** Encrypts the introduction, so a relay can neither read it nor join. */
  key: string;
}

export interface RoomEvents {
  message(data: unknown, from: string): void;
  joined(peer: string): void;
  left(peer: string): void;
  /** `peer`: two browsers found each other and their networks would not let them connect. `relay`: nobody can be found. */
  failed(what: "peer" | "relay"): void;
}

export interface Room {
  /** To everyone, or to one. */
  send(data: unknown, to?: string): void;
  leave(): void;
}

export type Connect = (key: RoomKey, events: RoomEvents) => Room | Promise<Room>;

export interface PeerOptions {
  /** Nostr relays to use instead of the public ones (`wss://…`). */
  relays?: string[];
  /** TURN servers, for networks that do not let two browsers connect directly. */
  turn?: { urls: string | string[]; username?: string; credential?: string }[];
}

export function connectPeers({ relays, turn }: PeerOptions, { id, key }: RoomKey, events: RoomEvents): Room {
  const room = joinRoom(
    {
      appId: "doodl-notes-live",
      password: key,
      ...(relays ? { relayConfig: { urls: relays } } : {}),
      ...(turn ? { turnConfig: turn } : {}),
    },
    id,
  );
  // (Text: a note has optional fields, which the library's own JSON type does not take.)
  const notes = room.makeAction<string>("notes");
  notes.onMessage((text, { peerId }) => {
    try {
      events.message(JSON.parse(text), peerId);
    } catch {
      // Not ours.
    }
  });
  room.onPeerJoin(({ peerId }) => events.joined(peerId));
  room.onPeerLeave(({ peerId }) => events.left(peerId));
  room.onError(({ code }) => {
    if (code === "peer-connect-failed") events.failed("peer");
    if (code === "relay-failed") events.failed("relay");
  });
  return {
    // (A peer that left while it was sent to: it gets everything when it is back.)
    send: (data, to) => void notes.send(JSON.stringify(data), to ? { target: to } : {}).catch(() => undefined),
    leave: () => void room.leave().catch(() => undefined),
  };
}
