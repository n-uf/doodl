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
| `src/data/greetings.ts`, `src/design/greetings/`, `src/layouts/Greeting.astro` | the greeting pages, `/christmas/` and `/new-year/`: their words and cards, their pictures (`paper.ts` is what both are made of), the format of their links (`link.js`), their handwriting (`fonts/`, SIL OFL), their frame |
| `scripts/render-assets.mjs` | redraws the committed icons and share cards, by hand |

**The greeting pages** are for sending, not for finding: `noindex`, not in the sitemap or llms.txt, and only the two link to
each other. Each is a shelf of cards that miss something: pick one, finish it with `@n-uf/doodl`'s pens, stickers and
texts (a finger works too), add a wish, sign it, look at the preview, copy the link. Whoever opens it sees that card and
nothing else, and how it was made. The card is in the address, `#card=<id>.<payload>`, with a `/` in every 64 characters
of the payload (iPhones end a link at a long run of letters and digits), and links that were sent stay out there. So a card's id, what stands where in its picture, and the order of the pens, widths and papers in `link.js` and of
the stickers in `stickers.js` never change; new ones go to the end. The pages stay up after the holidays: cards and posts
link to them. `greeting.js` is the desk, `handy.js` the bar beside what is in hand, `show.js` plays a card, `shapes.js` has
what can be on one (a sticker is a doodl shape of its own). A card that came lies under snow, sand or gold to wipe off
(`cover.js`). Who answers it does so at `#back=<id>.<payload>`: the same desk, with that card clipped to the new one; the
link of the answer is `#card=<id>.<payload>.<id>.<payload>`, the other card behind the own one. `film.js` makes a GIF of a card in the browser and `gif.js`
writes it, without a library. The bin is the one button that takes something away, and undo and redo lie at the card's edge,
under the thumb. Each card has a twin in the south (`south` in `greetings.ts`, `warm-christmas.ts`,
`warm.ts`): the same scene, with one thing in it that is of a warm state; the page around it does not change. For another
card: an entry in `greetings.ts`, its twin, a picture of 1000 x 1000 with its hint for both, and four ready drawings in
`ready.js`. For another greeting also a page of six lines, its colours in `greeting.css`, samples in
`scripts/greeting-samples.mjs`, and `node scripts/render-assets.mjs greetings`. No page names a year; only the New Year share picture does, by the 7
that is drawn in `greeting-samples.mjs`.

A card that was sent is opened at `/christmas/card/` or `/new-year/card/`: the same page with a head of its own, as a chat asks
for the page without the fragment and would show the friend an invitation to draw. Cards sent before 30 December 2026 have the
desk's address, and open there for good. Their pictures: `node scripts/render-assets.mjs sent`. From 26 December to 10 January
the Christmas desk says that Christmas is over and points to the New Year one (`over` in `greetings.ts`).

`#doodl=…` on `/christmas/` and `/new-year/` is a link of their first day, 24 December 2026, when one drew with doodl-notes
itself; the page loads the tool for it. The `old` parts of `greeting.js`, `Greeting.astro` and `greeting.css` can go once
nobody opens those.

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
