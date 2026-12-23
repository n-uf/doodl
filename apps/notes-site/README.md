# doodl-notes-site

The product site of doodl-notes, https://doodl-notes.n-uf.com: a static Astro site. The packages it is about live in
`packages/doodl-notes`, `packages/doodl-notes-live` and `packages/doodl-notes-demo`.

```sh
pnpm --filter doodl-notes-site dev      # builds and copies the demo, then http://localhost:4321
pnpm --filter doodl-notes-site build    # the same, then dist/
pnpm --filter doodl-notes-site test     # the demo copy and what analytics may send
```

| Where | What |
|---|---|
| `src/data/site.mjs` | the address, the share card, the icons, the n-uf node and the analytics snippet, for the pages and the demo |
| `src/data/pages.ts` | each page's title and description, which also feed `sitemap.xml` and `llms.txt` |
| `src/data/faq.ts` | the home's questions, visible and as FAQPage JSON-LD |
| `src/pages/` | the copy, in the SEO hub's final words (2026-12-20) |
| `scripts/copy-demo.mjs` | copies the built demo to `public/demo/` (not committed) and puts the site's head tags at its `<!-- site-head -->` marker and a link back to the home page at `<!-- site-home -->` |
| `scripts/render-assets.mjs` | redraws the committed icons, share card and pictures, by hand |
| `src/phone/` | the phone on the home page, one component: `NotesPhone.astro`, its words, and what a click loads |
| `scripts/phone-check.mjs` | checks that phone in a browser, against a built site that is being served; by hand |

**The demo's address ends in a slash.** `/demo` has to redirect to `/demo/`, or the page loses its styles and scripts:
`trailingSlash` in `vercel.json` does that. Always link `/demo/`.

**What the copy may say.** Source-available under PolyForm Perimeter 1.0.1. Never call it open source, private or
secure. The npm names are planned, not published. For Live: public Nostr relays only introduce the browsers to each
other, which then connect directly, and anyone with the link can read and change the notes.

**The phone** (`apps/phone-pocket`) is a picture of a phone on a wide window: a page places it with one line. It shows
`/demo/` through a share link made from the demo's example notes at build time. In its frame the demo answers as a
touch screen does (`src/phone/framed.mjs`), so the shared notes are only read there.

On Vercel the project's root directory is `apps/notes-site`; `vercel.json` has the rest. The analytics script is served
by Vercel only, so on a local build its address answers 404.
