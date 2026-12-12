/**
 * `@n-uf/doodl-notes-live`: several people work on the notes of one page at the same time.
 *
 *   import { live } from "@n-uf/doodl-notes-live";
 *   overlay.use(live());                          // or mount({ addons: [live()] })
 *
 * One person presses Live in the dock, gives a name and sends the link (`<page>#doodl-live=<room>.<key>.<name>`).
 * Whoever opens it is asked to join, and after that what one adds, types, moves or deletes shows on the others' pages,
 * with their pointers. The notes go from browser to browser and are on no server; public relays only introduce the
 * browsers to each other, and cannot read the introduction.
 *
 * This entry is small and is all that loads with the page. The code that connects (`room.ts`) loads when a session is
 * started or joined.
 *
 * What is shared: the notes of the page at the moment a session is started, and every change after that. Someone who
 * joins shares only what they add or change from then on: notes they already had on the page stay theirs. A session is
 * for one path; on another path of a single-page app it waits. A reload goes back in.
 */

import type { NotesAddon } from "@n-uf/doodl-notes";
import { DIRECT, OTHER_WAY } from "./panels";
import type { Connect, PeerOptions } from "./room";
import { setupLive } from "./session";

export type { Connect, PeerOptions, Room, RoomEvents, RoomKey } from "./room";

export interface LiveOptions extends PeerOptions {
  /** Another way to connect the browsers (a relay server of your own). Default: peer to peer, see `room.ts`. */
  connect?: Connect;
  /**
   * What the cards tell people, before anything connects, of who sees the notes and their IP address. Default: what holds
   * for the connection peer to peer, and with `connect` that the site may see both.
   */
  privacy?: string;
}

export function live(options: LiveOptions = {}): NotesAddon {
  const connect: Connect = options.connect ?? (async (key, events) => (await import("./room")).connectPeers(options, key, events));
  const privacy = options.privacy ?? (options.connect ? OTHER_WAY : DIRECT);
  return { name: "live", setup: (host) => setupLive(host, connect, privacy) };
}
