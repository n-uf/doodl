// What scripts/build-design.mjs made for the pages in this build. Read by the pages while Astro builds them.
import { readdirSync, readFileSync } from "node:fs";

const manifest = (): Record<string, string> => JSON.parse(readFileSync("public/_design/manifest.json", "utf8"));

/** Where the site serves a file of the design: `home/home.js` under a name that carries its hash. */
export function address(key: string): string {
  const at = manifest()[key];
  if (!at) throw new Error(`design: ${key} was not built (run scripts/build-design.mjs)`);
  return at;
}

/** Live's room file, named by its build after what is in it. */
export function roomFile(): string {
  const room = readdirSync("public").find((name) => /^doodl-notes-room-[A-Z0-9]+\.js$/.test(name));
  if (!room) throw new Error("design: public/ has no doodl-notes-room-*.js (run scripts/build-design.mjs)");
  return room;
}
