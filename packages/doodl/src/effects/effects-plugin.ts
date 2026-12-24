import type { DocumentPlugin, EffectsOptions } from "../contracts";

/** Animations that show where a shape is, for `createDocument({ plugins })` and `doc.locate(id, { ping: true })`. */
export const effectsPlugin: (options?: EffectsOptions) => DocumentPlugin = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
