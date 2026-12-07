/**
 * The core's entry with `createDoodl` on the facade on the document (engine stage 6a).
 *
 * A test switch only: doodl-notes' `scripts/try.mjs` bundles this file in place of `@n-uf/doodl` when
 * `DOODL_FACADE=next`, so its e2e suite runs the overlay on the new facade before stage 6b swaps `createDoodl`
 * itself. It lives here, in the core, because doodl-notes reaches the core by its package name only. Never
 * shipped; goes with 6b.
 */
export * from "../../../index";
export { createDoodlNext as createDoodl } from "../../doodl-next";
