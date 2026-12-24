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
  /**
   * `peer`: this browser and `peer` found each other, and their networks would not let them connect. `relay`: nobody can
   * be found.
   */
  failed(what: "peer" | "relay", peer?: string): void;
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
 * and the site's origin, so no more than that does it (the README and docs/behaviour.md say so).
 */
const PUBLIC_RELAYS = 12;

/** The most that is taken in at once, in bytes: a page full of notes (2 million characters) is under it. The library's own limit is 256 MB. */
const MAX_RECEIVE_BYTES = 8_000_000;

/** A page that said it may go and is here after this long has stayed. */
export const STAYS_MS = 500;

export function connectPeers({ relays, turn }: PeerOptions, { id, key }: RoomKey, events: RoomEvents): Room {
  const peers = new Set<string>();
  const enter = () => {
    const room = joinRoom(
      {
        appId: "doodl-notes-live",
        password: key,
        maxReceiveBytes: MAX_RECEIVE_BYTES,
        // (Every browser connects to every other. The library's `scale()`, which passes messages on through a third, kept
        // someone who came back out of a group of three or more: see `_agent/notes-addons-design.md`.)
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
    room.onPeerJoin(({ peerId }) => {
      peers.add(peerId);
      events.joined(peerId);
    });
    room.onPeerLeave(({ peerId }) => {
      peers.delete(peerId);
      events.left(peerId);
    });
    // (The library also logs "Trystero peer error: OperationError" at times: a channel that the other side closed. No
    // message is lost with it.)
    room.onError((error) => {
      if (error.code === "peer-connect-failed") events.failed("peer", error.peerId);
      if (error.code === "relay-failed") events.failed("relay");
    });
    return { room, notes };
  };
  let now = enter();
  const leave = (): void => void now.room.leave().catch(() => undefined);
  const again = (): void => {
    leave();
    now = enter();
  };

  // The library leaves its rooms on `beforeunload`, without a word to this code. But the page may stay: the link was a
  // download or a mail address, or the person chose "Stay". So if it is still here a moment later, it comes in again.
  let back: number | undefined;
  const comeBack = (): void => {
    for (const peer of peers) events.left(peer);
    peers.clear();
    again();
  };
  const mayGo = (): void => {
    window.clearTimeout(back);
    back = window.setTimeout(comeBack, STAYS_MS);
  };
  // (It goes after all: the next page took longer than that to come. Or there was no `beforeunload`, as on a phone.)
  const goes = (): void => {
    window.clearTimeout(back);
    leave();
  };
  // (Back by the browser's Back button, the page as it was.)
  const shows = ({ persisted }: PageTransitionEvent): void => void (persisted && comeBack());
  const listen = (set: "addEventListener" | "removeEventListener"): void => {
    window[set]("beforeunload", mayGo);
    window[set]("pagehide", goes);
    window[set]("pageshow", shows as EventListener);
  };
  listen("addEventListener");

  return {
    // (A peer that left while it was sent to: it gets everything when it is back.)
    send: (data, to) => void now.notes.send(JSON.stringify(data), to ? { target: to } : {}).catch(() => undefined),
    leave() {
      window.clearTimeout(back);
      listen("removeEventListener");
      leave();
    },
    again,
    self: async () => (await now.room.getSelf()).peerId,
  };
}
