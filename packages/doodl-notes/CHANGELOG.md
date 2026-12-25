# @n-uf/doodl-notes

## Unreleased

The first release. doodl-notes puts a small bar on a web page of yours. With it you draw on the page in the browser, write a comment beside each mark, and hand the notes to an AI coding agent or to a colleague. You add it with one script tag; there is no server to run and no account to make.

- Five tools: Select, Highlight (for text), Box, Oval and Pen, in six colours. Each mark is a note with a comment. Marks can be moved, resized, recoloured and deleted, and every step can be undone.
- "Copy for agent" copies a Markdown brief: for each note the comment, the element it is on, a CSS selector, the words there, and whether the note was found again. The notes follow as JSON.
- Notes are tied to what they were drawn on. When the page changes, a note is found again by its element or its words, or it is listed as not found; it is never dropped.
- A note in a closed section is not drawn over what is there now: the section says "2 notes inside", and a press opens it. A drawing over several blocks keeps to the first and the last of them, and grows when something between them opens.
- Notes are saved in the browser, one set for each path of the site. They can be shared as a link or a file. Tabs open on one page keep each other's notes.
- Three ways to add it: a script tag (`doodl-notes.js`), `mount()` with a bundler, and `<DoodlNotes />` from `@n-uf/doodl-notes/react` for React 18 and 19, which leaves nothing of the overlay in a production build.
- Each of the three can load the notes only when they are wanted, and start with a small button (under 7.5 kB): `doodl-notes.loader.js` next to `doodl-notes.js`, `mountLazy()` from `@n-uf/doodl-notes/lazy`, and `<DoodlNotes lazy />`. A share link and saved notes load them at once.
- `@n-uf/doodl-notes/format` reads and writes the notes JSON and builds the brief in Node, with no browser.
- Add-ons: `@n-uf/doodl-notes-live` for real-time collaboration, `doodl-notes-anywhere.js` (in this package) to use the notes on another site, and an interface for your own, which can also pass on and show what people are drawing and typing at the moment.
- Built on version 2 of `@n-uf/doodl`: `doodl-notes.js` is about 90 kB (gzip). The notes JSON is the same, with one new optional field, `endTarget`.

The API and the notes JSON are not final: see "Not yet stable" in the README.
