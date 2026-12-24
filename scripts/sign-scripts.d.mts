import type { Options } from "tsup";

interface Manifest {
  name: string;
  version: string;
  license: string;
  homepage: string;
}

export const REQUIRED_NOTICE: string;
export function bannerOf(manifest: Manifest): string;
export function packageFolderOf(file: string): string | undefined;
export function licenceComment(folders: Iterable<string>): string;
/** An esbuild plugin: each built script begins with its package's banner, and the licences of what was bundled into it. */
export function signScripts(manifest: Manifest): NonNullable<Options["esbuildPlugins"]>[number];
