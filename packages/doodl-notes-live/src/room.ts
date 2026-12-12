/**
 * The way to the other browsers: a WebRTC room, with the introduction done over public Nostr relays (Trystero). This is
 * the only file that knows Trystero, and it is loaded only when a session starts. Another way to connect (a relay of
 * one's own) is another `Connect`.
 */

import { joinRoom, scale } from "@trystero-p2p/nostr";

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
  /**
   * Nobody is here: ask for the others once more, as someone who comes in now. (Who comes in is announced for a few seconds
   * and then once a minute. If the first goes unheard, two people in one room do not see each other for that long. Left
   * out: this way to connect does not lose anyone.)
   */
  again?(): void;
  /**
   * What the others get as `from` for this browser: one name per page load, the same in every room. Who the host is and who
   * was removed hangs on it: the host signs it. So no browser may be able to send as another, or to pick its own (here the
   * library makes it from a key, and checks that when two browsers connect).
   */
  self(): Promise<string>;
}

/** A way to connect. Every browser in a room gets one name (`from`) that is the same for all of them: see `Room.self`. */
export type Connect =(key: RoomKey, events: RoomEvents) => Room | Promise<Room>;

export interface PeerOptions {
  /** Nostr relays to use instead of the public ones (`wss://…`). */
  relays?: string[];
  /** TURN servers, for networks that do not let two browsers connect directly. */
  turn?: { urls: string | string[]; username?: string; credential?: string }[];
}

/**
 * How many of the library's 30 public relays a session uses (everyone in it the same ones). They are other people's and
 * free, and come and go: of the five it takes by itself for this add-on, three were down on 2026-12-11, and a group of
 * eight took more than a minute to find each other over the two that were left. Each of them sees the person's IP address
 * and the site's origin, so no more than that does it (the README says so).
 */
const PUBLIC_RELAYS = 12;

/** The most that is taken in at once, in bytes: a page full of notes (2 million characters) is under it. The library's own limit is 256 MB. */
const MAX_RECEIVE_BYTES = 8_000_000;

export function connectPeers({ relays, turn }: PeerOptions, { id, key }: RoomKey, events: RoomEvents): Room {
  const enter = () => {
    const room = joinRoom(
      {
        appId: "doodl-notes-live",
        password: key,
        maxReceiveBytes: MAX_RECEIVE_BYTES,
        // Two who have not found each other yet hear each other through the people who are connected to both.
        use: [scale()],
        relayConfig: relays ? { urls: relays } : { redundancy: PUBLIC_RELAYS },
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
    return { room, notes };
  };
  let now = enter();
  const leave = (): void => void now.room.leave().catch(() => undefined);
  return {
    // (A peer that left while it was sent to: it gets everything when it is back.)
    send: (data, to) => void now.notes.send(JSON.stringify(data), to ? { target: to } : {}).catch(() => undefined),
    leave,
    again() {
      leave();
      now = enter();
    },
    self: async () => (await now.room.getSelf()).peerId,
  };
}
