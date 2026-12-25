/** The options a script tag gives in its `data-*` attributes, for `doodl-notes.js` and `doodl-notes.loader.js` (see `doodl-notes.ts` for what each means). */

import type { MountOptions } from "./overlay-state";

const isOff = (value: string | undefined): boolean => /^(none|off|false)$/i.test(value ?? "");

export function optionsOfTag(data: DOMStringMap): MountOptions {
  const key = data.key?.trim();
  const theme = data.theme?.trim().toLowerCase();
  return {
    // (`mount` takes a value it does not know, and none, as the default.)
    position: data.position?.trim().toLowerCase() as NonNullable<MountOptions["position"]>,
    ...(key ? { toggleKey: isOff(key) ? (false as const) : key } : {}),
    ...(isOff(data.keys?.trim()) ? { keys: false } : {}),
    ...(theme === "light" || theme === "dark" || theme === "auto" ? { theme } : {}),
  };
}
