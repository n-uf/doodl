import type { DocumentPlugin, EffectsOptions } from "../contracts";
import { createEffects } from "./create-effects";
import { halo } from "./halo";
import { locateFlash } from "./locate-flash";
import { ping } from "./ping";
import { pulse } from "./pulse";
import { spotlight } from "./spotlight";

/**
 * Animations that show where a shape is, for `createDocument({ plugins })` and `doc.locate(id, { ping: true })`, or
 * where anything else is on a page: `doc.effects.pingBounds(bounds, pageId)`.
 * A type that is not known plays the default one. All five built-in ones are in it; `createEffects` has those you name.
 */
export const effectsPlugin = ({ defaultType = "ping", animations: own }: EffectsOptions = {}): DocumentPlugin => {
  const animations = { ping, locateFlash, pulse, halo, spotlight, ...own };
  // (not left to `createEffects`, which plays the first one: an own name like "1" comes before `ping`)
  return createEffects({ defaultType: Object.hasOwn(animations, defaultType) ? defaultType : "ping", animations });
};
