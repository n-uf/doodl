import type { Options } from "tsup";

/** An esbuild plugin: a second minifying pass, by terser, over each finished script. */
export function minifyAgain(): NonNullable<Options["esbuildPlugins"]>[number];
