// A second pass over `doodl-notes.js`, by terser, after esbuild's own minifying. In one file of this size terser gives the
// names inside it out in a way that gzip packs better: it takes about 5 % off what a page loads, with no property renamed
// (it renames only what is local to the file) and none of terser's "unsafe" options on.
//
// Usage: `esbuildPlugins: [minifyAgain(), signScripts(manifest)]` in a tsup build (an esbuild plugin, for the finished file;
// before `signScripts`, whose comment has to stay).
//
// terser is a development dependency of this package. The builds that use this plugin from another package (the demo's)
// get the same copy, since it is resolved from here.
import { minify } from "terser";

export function minifyAgain() {
  return {
    name: "minify-again",
    setup(build) {
      build.onEnd(async (result) => {
        for (const file of result.outputFiles ?? []) {
          if (!file.path.endsWith(".js")) continue;
          // (`hoist_funs`: the function declarations of a scope stand together, which packs better, and is where they are anyway.)
          // (`ascii_only`: a page with no charset of its own may be read as Windows-1252, where a raw "⌥" shows as "âŒ¥". Escaped,
          // every character is what it should be on any page.)
          const { code } = await minify(new TextDecoder().decode(file.contents), { ecma: 2020, compress: { hoist_funs: true }, format: { ascii_only: true } });
          if (!code) throw new Error(`${file.path}: terser gave nothing back.`);
          file.contents = new TextEncoder().encode(`${code}\n`);
        }
      });
    },
  };
}
