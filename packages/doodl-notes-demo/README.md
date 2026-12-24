# @n-uf/doodl-notes-demo

The hosted demo of `@n-uf/doodl-notes`: a made-up product page (Quillfern) with the notes overlay, live sharing and
"Use on another site" on it, and a "Load example notes" button. Private, never published.

The output is a static folder, `dist/`, that the site copies into its `public/demo/` at build time. Every address in
the page is relative, so the folder works under any base path and from a plain static server.

**The trailing slash is a rule, not a hint.** The page must be reached as `/demo/`: the site has to link `/demo/` and
redirect `/demo` to `/demo/`. From `/demo` (no slash) the browser resolves `./styles.css`, `./doodl-notes.js` and
`./example-notes.json` against the root, and the page loses its styles and scripts.

The page carries one `<!-- site-head -->` marker inside `<head>`, where the site injects its own tags
(canonical, robots, social cards, favicon, analytics); the package adds none of those. A second marker,
`<!-- site-home -->` at the top of the strip, is where the site puts its link back to the home page (class `strip-home`,
styled here). On any other address the page shows no such link.

```sh
pnpm --filter @n-uf/doodl-notes-demo build                      # writes dist/ (no other build needed first)
pnpm --filter @n-uf/doodl-notes-demo serve                      # builds, serves dist on a free port from 5350 (alias: try)
pnpm --filter @n-uf/doodl-notes-demo serve -- --base /demo/     # the same, under a base path, as the site serves it
pnpm --filter @n-uf/doodl-notes-demo typecheck
pnpm --filter @n-uf/doodl-notes-demo test:e2e                   # builds, serves and uses the page in headless Chromium
```

`dist/` holds `index.html`, `styles.css`, `page.js` (the strip's two buttons), `example-notes.json`, and the bundles from
the sibling packages' source, minified: `doodl-notes.js` (the overlay), `doodl-notes-anywhere.js` ("Use on another
site"), `doodl-notes-live.js` and its `doodl-notes-room-*.js` chunk (live sharing; the chunk loads only when a session
starts).

## The example notes

`site/example-notes.json` was made with the real overlay (`pnpm --filter @n-uf/doodl-notes-demo example-notes`): a
highlight, a box, an oval and a pen mark, drawn in headless Chromium and written with the overlay's own "Download notes
file". The box, oval and pen mark use real mouse input; the highlight is a scripted text selection followed by a
mouseup, not a mouse drag. They anchor to the sample page's text and layout, so run the script again after
changing `site/index.html` or `site/styles.css` in a way that moves or rewords what they point at.
