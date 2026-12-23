// The pictures of a run (run.mjs). With an output folder given by hand each one is written there as it is taken, a PNG.
// A run whose output has to travel (`failedOnly`) keeps none of a green scene, and of the red ones only so many that the
// result stays small enough to be fetched.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** What travels: the number of pictures, and their bytes in all. */
export const MOST = 12;
export const MOST_BYTES = 4.5 * 1024 * 1024;

/**
 * Which pictures of the red scenes go along: one of each scene in turn, so that every scene has some, until there are
 * `most` of them. One that no longer fits in `bytes` is passed over.
 */
export function choose(scenes, most = MOST, bytes = MOST_BYTES) {
  const chosen = [];
  let room = bytes;
  for (let turn = 0; scenes.some((pictures) => turn < pictures.length); turn++) {
    for (const pictures of scenes) {
      const picture = pictures[turn];
      if (!picture || chosen.length >= most || picture.data.length > room) continue;
      chosen.push(picture);
      room -= picture.data.length;
    }
  }
  return chosen;
}

/** `take(target, name)` pictures a page or an element. `scene(run)` groups what is taken and what fails in it. */
export function album(out, { failedOnly, failed }) {
  const red = [];
  let now = [];
  return {
    async take(target, name) {
      if (failedOnly) now.push({ name: `${name}.jpg`, data: await target.screenshot({ type: "jpeg", quality: 70 }) });
      else await target.screenshot({ path: join(out, `${name}.png`) });
    },
    async scene(run) {
      const before = failed();
      now = [];
      let ended = false;
      try {
        await run();
        ended = true;
      } finally {
        // a scene that threw is a red one too
        if (!ended || failed() > before) red.push(now);
        now = [];
      }
    },
    /** Writes what goes along, and says what became of the pictures. */
    finish() {
      if (!failedOnly) return `pictures: all in ${out}`;
      const taken = red.flat().length;
      if (!taken) return "pictures: none (only those of failed checks are kept)";
      const chosen = choose(red);
      if (chosen.length) mkdirSync(out, { recursive: true });
      for (const { name, data } of chosen) writeFileSync(join(out, name), data);
      const size = (chosen.reduce((sum, { data }) => sum + data.length, 0) / 1024 / 1024).toFixed(1);
      const left = taken - chosen.length;
      return `pictures: ${chosen.length} of the failed checks, ${size} MB${left ? `; ${left} more were left out to keep the result small` : ""}`;
    },
  };
}
