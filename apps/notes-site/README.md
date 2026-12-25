# doodl-notes-site

The product site of doodl-notes, https://doodl-notes.n-uf.com: a static Astro site with two pages, the home (`/`) and
`/install/`. The notes on them are the real tool, built from `packages/doodl-notes` and `packages/doodl-notes-live`.

```sh
pnpm --filter doodl-notes-site dev            # builds the packages and the design files, then http://localhost:4321
pnpm --filter doodl-notes-site build          # the same, then dist/
pnpm --filter doodl-notes-site test           # reads dist/: build first
pnpm --filter doodl-notes-site test:browser   # dist/ in headless Chromium (nuf's `notes-site` set)
```

After a change to a file in `src/design/` while `dev` runs, run `pnpm --filter doodl-notes-site design` again.

| Where | What |
|---|---|
| `src/design/home/`, `src/design/install/` | the two designs: each page's HTML, CSS and scripts, as their sketches have them but for a few lines |
| `src/design/port.ts` | what is changed in the designs' HTML at build time: the questions, the file addresses, the npm switch, what stands without script |
| `src/design/real.css`, `real-install.css` | what each page needs beyond its design's rules: small and zoomed windows, the button that stops the story |
| `scripts/build-design.mjs` | writes into `public/` (not committed) the tool's built files, and into `public/_design/` the scripts, `local.js` and the drawn browser's page, each under a name with a hash of its content |
| `src/layouts/Page.astro`, `src/data/` | the head: titles, descriptions, share card, icons, JSON-LD, analytics |
| `src/data/faq.ts` | the home's questions, visible and as FAQPage JSON-LD |
| `src/data/greetings.ts`, `src/design/greetings/`, `src/layouts/Greeting.astro` | the greeting pages, `/christmas/` and `/new-year/`: their words and wishes, their pictures (`paper.ts` is what both are made of), their frame |
| `scripts/render-assets.mjs` | redraws the committed icons and share cards, by hand |

**The greeting pages** are cards to send, not pages to find: `noindex`, not in the sitemap or llms.txt, and no page links
to them. A drawing made on one travels in its link. For another greeting: an entry in `greetings.ts`, a picture, a page
of six lines, `node scripts/render-assets.mjs greetings`. `/new-year/` names its year in the picture, the title and two wishes.

**The packages on npm.** `PACKAGES_ON_NPM` in `src/data/site.mjs` is `false` until both are published: the pages show
the script tag only. Set it to `true` with that release.

**The tool's files** are served from the site's root byte for byte as their packages build them: what Download gives is
the package's file.

**A newer copy of a design.** A sketch's files are copied over the ones in `src/design/`; the lines the site changed
are kept by a three-way merge with the commit that holds the sketch's copy:
`git merge-file <file> <(git show <that commit>:apps/notes-site/src/design/home/<file>) <the sketch's file>`.
`port.ts` fails the build when the new HTML no longer has a place it edits, and `build-design.mjs` when a script no
longer names a file the way it did. The home's copy is the commit "the home's frozen design, as it is"; its scripts
and `home.css` carry the site's lines on top (`git log -p` over `src/design/` shows them), as does `install.js`.

**Caches.** The pages have their styles inside and ask for their scripts by hashed names (kept for good); the tool's
files keep their names and are revalidated each time (`vercel.json`).

**The share card** is the home's first screen: `node scripts/render-assets.mjs og` after a build, then raise `?v=`.

**What the copy may say.** Source-available under PolyForm Perimeter 1.0.1. Never call it open source, private, secure
or serverless; "Live" is only the feature's name. For Live: public Nostr relays only introduce the browsers to each
other, which then connect directly, and anyone with the link can read and change the notes.

`/live/` and `/demo/` are gone; `vercel.json` redirects them to the home. On Vercel the project's root directory is
`apps/notes-site`. The analytics script is served by Vercel only, so on a local build its address answers 404.
