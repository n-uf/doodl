// @ts-check
import { deflateRawSync } from "node:zlib";

/**
 * A share link as the product makes one (packages/doodl-notes/src/share.ts): the notes' JSON, deflated, as base64url in
 * the fragment. Runs in the build only.
 * @param {string} page the address of the page the notes are on
 * @param {unknown} notes a notes document
 */
export const shareLink = (page, notes) => `${page}#doodl=${deflateRawSync(JSON.stringify(notes), { level: 9 }).toString("base64url")}`;
