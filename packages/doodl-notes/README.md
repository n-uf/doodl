# @n-uf/doodl-notes

Draw notes on live web pages and hand them to AI coding agents.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl-notes is young and still changing. Its API and the notes JSON (the `"doodl.notes"` format and its
> `version` field) are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> saved notes that need converting. Pin an exact version and read the CHANGELOG before you upgrade.

This package is **not published yet** (`"private": true`). It holds the foundation, in plain Node with no DOM:

- the versioned notes JSON format (`parseNotes`, `migrate`, `cleanPageUrl`);
- the projection between viewport pixels and anchor pixels (`project.ts`);
- the agent brief, a Markdown summary of the notes for a coding agent (`buildAgentBrief`);

and the anchoring, which needs a browser DOM (`anchor.ts`):

- `createTarget` ties a note to the smallest element that holds 80 % of its box, with a CSS selector, a text quote,
  a fingerprint and facts for the brief;
- `resolveTargets` (and `resolveTarget` for one note) finds those anchors again after the page changes, as `exact`,
  `text` or `lost`. Resolve every note of a page in one call: the page's text is read once and shared.

The overlay that draws on a page is being built in stages. Stage 3a, the overlay and the draw session, is in:

- `mount(options?)` puts a shadow-DOM host on the page and returns a handle; `unmount()` removes everything it added.
  Press Alt+Shift+D (set `toggleKey`, or `false` for none) or the "Add a note" button, draw with the pen, oval or box,
  press "Save note" (or Enter), type a comment and "Add note". Escape leaves draw mode.
- While idle it costs the page nothing: the host is a zero-size, click-through element, no page style is touched, the
  only window listener is the toggle key's `keydown` (none with `toggleKey: false`), and nothing runs per frame.
- Notes live in memory in a `NotesDocument` (`overlay.getDocument()`). Saving, "Copy for agent", SPA routes and the
  `embed.js` script come in stage 3b.
- Marks can't leave the window: they are clamped to the viewport on save. The wheel doesn't scroll during a stroke,
  a stroke the page scrolled under is cancelled, and marks follow the page between strokes (undo works within one
  scroll position).
- Mouse input only for now (the core's pointer driver is not wired in); no touch or pen.

## Try the overlay

```sh
pnpm --filter @n-uf/doodl-notes try        # builds the fixture bundle, serves it on a free port in 5320-5329
```

It prints the URL (for example `http://127.0.0.1:5320/`), a pricing page with a global "/" shortcut. The checks that
drive it with real mouse, wheel and keyboard input run with `pnpm --filter @n-uf/doodl-notes test:e2e` (set
`DOODL_CHROMIUM` to use a Chromium other than Playwright's default).

## One document at a time

Anchoring works inside one document. It reads the light DOM of the page it is given: it does not look inside shadow
roots, and it never enters iframes. A note on something inside a web component anchors to the component's host; a
note on framed content cannot be made.

## What a target never holds

A target never holds what a person typed or chose: input values, textarea text, select options, or anything inside an
editable region. Those are skipped when reading the page's text, and attributes on form controls and editable
regions are only used when they are an id, a test attribute or an `aria-label` (an id or a test attribute inside an
editable region).

## Known limits of anchoring

Finding a note's anchor again is a best effort, and some cases give a confident wrong answer. They are known and
covered by tests:

- **Identical blocks with identical surroundings.** When a note's selector is positional (`:nth-of-type`) and the
  page has several blocks with the same text and the same text around them (four identical cards in a row), a block
  inserted above shifts the positions, and the note resolves as `exact` on the neighbouring card. The fingerprint and
  the quote's prefix and suffix cannot tell the cards apart. A hook on the element (an id, a test attribute) avoids it.
- **Images and other blocks with no text.** A gallery of images with no text around them and no hook
  (`img:nth-of-type`) has the same problem: there is no text to check, so after an insert above the note resolves as
  `exact` on the wrong image.
- **A removed element whose text lives on.** When a quote has several occurrences, the one nearest the recorded box is
  taken rather than giving up. If the element a note was drawn on is removed but the same words appear elsewhere (a
  second "Read more" link), the note resolves as `text` on that neighbour instead of `lost`. A note is `lost` only
  when its quote occurs nowhere.
- **Quotes under three characters** are not made: the selector and fingerprint carry such a note alone.

## Desktop browsers first

The first release draws with a mouse or trackpad on desktop browsers. On touch-only devices notes are shown
read-only.

## Your own pages only

The overlay is added by the developer of a page. Nothing is uploaded, and the agent brief is only ever copied or
saved by the person using it.

## Licence

Source-available under the PolyForm Perimeter License 1.0.1 (see `LICENSE`): free to use in your own sites and apps.
