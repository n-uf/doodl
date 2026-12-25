/**
 * Which script the loader puts on the page, for 600 random tags (each from its own seed): it is one that the page may trust by
 * the rule in `runtime-url.ts`, or there is none. What is expected is written beside each address below, not worked out by
 * the same code. And what the built files say of each other.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it, vi } from "vitest";
import { MANUAL } from "../handoff";
import { runtimeScript } from "../runtime-url";
import { openLoaderPage, turn } from "./loader-page";
import { random } from "./random";

const RUNS = 600;
const BAKED = "sha384-baked";
/** (The page is on https://example.com.) */
const PAGE = "https://example.com";

/** The loader's own address, its folder and its origin. Without an address the page's count. */
const LOADERS = [
  { src: `${PAGE}/js/doodl-notes.loader.js`, folder: `${PAGE}/js/`, origin: PAGE },
  { src: "https://cdn.example/pkg/doodl-notes.loader.js?v=1#x", folder: "https://cdn.example/pkg/", origin: "https://cdn.example" },
  { src: "http://example.com/l.js", folder: "http://example.com/", origin: "http://example.com" },
  { src: "", folder: `${PAGE}/`, origin: PAGE },
];
type Loader = (typeof LOADERS)[number];

/** `data-runtime`, and the address it is: undefined for one that is never loaded. */
const RUNTIMES: [string | undefined, (loader: Loader) => string | undefined][] = [
  [undefined, ({ folder }) => `${folder}doodl-notes.js`],
  ["doodl-notes.js", ({ folder }) => `${folder}doodl-notes.js`],
  [" vendor/notes.js?v=2 ", ({ folder }) => `${folder}vendor/notes.js?v=2`],
  ["/abs/notes.js", ({ origin }) => `${origin}/abs/notes.js`],
  [`${PAGE}/n.js`, () => `${PAGE}/n.js`],
  ["http://example.com/n.js", () => "http://example.com/n.js"],
  [`${PAGE}:8443/n.js`, () => `${PAGE}:8443/n.js`],
  ["https://cdn.example/n.js", () => "https://cdn.example/n.js"],
  ["//evil.example/n.js", ({ origin }) => `${new URL(origin).protocol}//evil.example/n.js`],
  ["\\\\evil.example\\n.js", ({ origin }) => `${new URL(origin).protocol}//evil.example/n.js`],
  ["https://example.com@evil.example/n.js", () => "https://example.com@evil.example/n.js"],
  ["https://example.com.evil.example/n.js", () => "https://example.com.evil.example/n.js"],
  ...["", "   ", "https://", "http://[", "javascript:alert(1)", " JaVaScRiPt:alert(1)", "java\nscript:alert(1)", "\u0001javascript:alert(1)", "data:text/javascript,alert(1)", `blob:${PAGE}/6b1f`, "file:///etc/n.js", "ftp://example.com/n.js", "about:blank", `filesystem:${PAGE}/n.js`].map(
    (bad): [string, () => undefined] => [bad, () => undefined],
  ),
];
const ALLOW = [undefined, undefined, "", "true", "false", "1", "no"];
const CROSS = [undefined, undefined, "", "anonymous", "use-credentials"];

it(`puts only a script on the page that the tag allows, with all the browser is to check, for ${RUNS} random tags`, async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  let [loaded, refused] = [0, 0];
  try {
    for (let seed = 0; seed < RUNS; seed++) {
      const r = random(seed);
      const word = (): string => Array.from({ length: 1 + r.int(20) }, () => r.pick([..."abcXYZ019+/=-_"])).join("");
      const loader = r.pick(LOADERS);
      const [runtime, resolve] = r.pick(RUNTIMES);
      const [allow, cross] = [r.pick(ALLOW), r.pick(CROSS)];
      const [integrity, nonce] = [r.pick([undefined, "", `sha384-${word()}`]), r.chance(0.5) ? word() : undefined];
      const given = { "data-runtime": runtime, "data-allow-cross-origin": allow, "data-integrity": integrity, "data-crossorigin": cross, nonce };
      const attributes = Object.fromEntries(Object.entries(given).filter((entry): entry is [string, string] => entry[1] !== undefined));
      const about = `seed ${seed}: ${JSON.stringify({ src: loader.src, ...attributes })}`;

      const address = resolve(loader);
      const trusted = address !== undefined && (new URL(address).origin === loader.origin || allow === "" || allow === "true");
      const page = openLoaderPage({ src: loader.src, attributes });
      try {
        const notes = page.start(BAKED);
        if (r.chance(0.5)) page.pill().focus();
        const loading = notes.load();
        await turn();
        // The script tag, and the preload ahead of it if there was one: both the same way.
        for (const element of page.asked) {
          expect((element as HTMLScriptElement).src || (element as HTMLLinkElement).href, about).toBe(address);
          const hash = integrity || (address === `${loader.folder}doodl-notes.js` ? BAKED : null);
          expect(element.getAttribute("integrity"), about).toBe(hash);
          expect(element.getAttribute("crossorigin"), about).toBe(cross ?? (hash && new URL(address!).origin !== PAGE ? "anonymous" : null));
          expect(element.getAttribute("nonce"), about).toBe(nonce ?? null);
        }
        if (trusted) {
          loaded++;
          expect(page.scripts(), about).toHaveLength(1);
          expect(page.scripts()[0]!.hasAttribute(MANUAL)).toBe(true);
          expect(page.scripts()[0]!.textContent).toBe("");
        } else {
          refused++;
          expect(page.asked, about).toEqual([]);
          await expect(loading, about).rejects.toThrow();
          expect(page.alert().textContent, about).toContain("could not be loaded");
        }
      } finally {
        page.notes().unmount();
        page.close();
      }
    }
  } finally {
    error.mockRestore();
  }
  expect(Math.min(loaded, refused)).toBeGreaterThan(100);
}, 60_000);

const sha384 = (text: Buffer | string): string => `sha384-${createHash("sha384").update(text).digest("base64")}`;

it("has the hash of the doodl-notes.js it was built with, and that asks for no script", async () => {
  const { measure } = await import(pathToFileURL(join(__dirname, "../../scripts/size-check.mjs")).href);
  const { embed, loader } = (await measure()) as Record<"embed" | "loader", { code: string }>;
  expect(loader.code).toContain(sha384(embed.code));
  for (const [name, { code }] of Object.entries({ embed, loader })) {
    expect(code, name).not.toMatch(/\beval\(|new Function|createObjectURL\([^)]*javascript|\bimport\(/);
  }
  // (No script or link element by any name for it; the loader makes both.)
  const makes = /["'`](script|link|preload)["'`]\s*,\s*\{/g;
  expect([...loader.code.matchAll(makes)].map(([, tag]) => tag)).toEqual(expect.arrayContaining(["script", "link"]));
  expect([...embed.code.matchAll(makes)].map(([, tag]) => tag).filter((tag) => tag !== "link")).toEqual([]);
  expect(embed.code).not.toMatch(/createElement\(["'`]script/);
}, 120_000);

// (When there is a build. CI and a release make one with `pnpm build`, whose two steps this is about.)
const dist = (file: string): string => join(__dirname, "../../dist", file);
it.skipIf(!existsSync(dist("doodl-notes.loader.js")))("has it in dist too", () => {
  expect(readFileSync(dist("doodl-notes.loader.js"), "utf8")).toContain(sha384(readFileSync(dist("doodl-notes.js"))));
});

it("accepts a valid explicit data-runtime without data-integrity on file: or cross-origin <base> pages", () => {
  expect(
    runtimeScript({
      selfSrc: "",
      baseURI: "file:///tmp/page.html",
      origin: "null",
      data: { runtime: `${PAGE}/doodl-notes.js`, allowCrossOrigin: "" },
      baked: BAKED,
    }),
  ).toEqual({ src: `${PAGE}/doodl-notes.js` });

  expect(
    runtimeScript({
      selfSrc: "",
      baseURI: "https://cdn.example/app/",
      origin: PAGE,
      data: { runtime: `${PAGE}/doodl-notes.js` },
      baked: BAKED,
    }),
  ).toEqual({ src: `${PAGE}/doodl-notes.js` });

  expect(
    runtimeScript({
      selfSrc: "",
      baseURI: "about:blank",
      origin: "null",
      data: { runtime: `${PAGE}/doodl-notes.js`, allowCrossOrigin: "true" },
      baked: BAKED,
    }),
  ).toEqual({ src: `${PAGE}/doodl-notes.js` });
});
