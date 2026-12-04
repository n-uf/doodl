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

This package is **not published yet** (`"private": true`). It lets a developer add one script to a page, press a key,
draw notes over the live page, and hand them to a coding agent as a Markdown brief.

## Add it to a page

One script tag, before the page's own scripts (see "Known limits"):

```html
<script src="embed.js" data-key="Alt+Shift+D" data-theme="auto"></script>
```

It mounts at once and leaves the handle on `window.doodlNotes`. Both attributes are optional:

- `data-key`: the key that starts and leaves draw mode (default `Alt+Shift+D`). `off` leaves only the buttons, and then
  the overlay listens for no key while idle.
- `data-theme`: `light`, `dark` or `auto` (default: follow the page's colour scheme preference).

`embed.js` ships in the package as `dist/embed.js` (and as `@n-uf/doodl-notes/embed.js`). One overlay at most is
mounted on a page: including the script twice, or the script and the library, leaves the first one (and the first
`window.doodlNotes`) in place.

With a bundler, the same thing in code:

```ts
import { mount } from "@n-uf/doodl-notes";

const notes = mount({ toggleKey: "Alt+Shift+D", theme: "auto" }); // notes.unmount() takes it off again
```

## Use it

1. Press Alt+Shift+D (or "Add a note"), and draw with the pen, oval or box. Escape leaves draw mode.
2. Press "Save note" (or Enter), type a comment, press "Add note" (or Ctrl/Cmd+Enter).
3. Once there are notes, "Copy for agent" copies the brief to the clipboard. "Download brief" saves it as a
   `.agent-brief.md` file, "Download notes" saves the notes as a `*.doodl-notes.json` file.

Nothing is ever sent anywhere. The brief and the file are copied or saved when you press the button, and then it is up
to you what you paste them into.

### Notes are saved in your browser

- Notes are saved in `localStorage` as the notes JSON, under one key per path (`doodl-notes:notes:<path>`), 500 ms
  after a change (and when the page is closed or reloaded). They are restored when the overlay mounts and found again
  on the page. The saved copy never holds a `status`: that is worked out when you export.
- If storage is full or blocked, the overlay says so once, and the notes stay in memory: use "Copy for agent" or
  "Download notes" to keep them.
- Single-page apps: the path is watched with `popstate`, `hashchange` and a check of `location.pathname` every 500 ms
  while the overlay is mounted (`history` is never patched). When the path changes, the notes are saved, the notes of
  the new path are shown, and their anchors are found again. A hash route (`#/pricing`) counts as part of the path; a
  plain anchor (`#pricing`) does not.

### What the agent gets

The brief is Markdown from `buildAgentBrief`, with each note's comment, element, selector, element path, selected
text, nearby text, what was drawn, and its status as worked out at export time (`exact`, `text` or `lost`). The notes
JSON is attached under it.

## The overlay's API

`mount(options?)` puts a shadow-DOM host on the page and returns a handle; `unmount()` removes everything it added.

- Options: `toggleKey` (a key such as `"Ctrl+."`, or `false` for none), `launcher` (`false` hides the buttons), `theme`,
  `onChange`.
- Handle: `toggle()`, `startDrawing()`, `stopDrawing()`, `getDocument()` (the notes of the current path),
  `getBrief()`, `copyForAgent()`, `downloadBrief()`, `downloadNotes()`, `save()`, `unmount()`.
- While idle it costs the page nothing: the host is a zero-size, click-through element, no page style is changed, no
  `history` is patched, the only key listener on the window is the toggle key's `keydown` (none with
  `toggleKey: false`), and nothing runs per frame. The path check is one timer every 500 ms.
- Marks can't leave the window: they are clamped to the viewport on save. The wheel doesn't scroll during a stroke, a
  stroke the page scrolled under is cancelled, and marks follow the page between strokes (undo works within one scroll
  position).
- Input is a mouse or trackpad.

## Reading notes without the overlay

`@n-uf/doodl-notes/format` holds the notes format and the agent brief only: `parseNotes`, `serializeNotes`, `migrate`,
`cleanPageUrl`, `createNotesDocument`, `buildAgentBrief` and the types. It uses no DOM and nothing of the drawing
engine at runtime, so a script, a test helper or a CLI can read notes in plain Node:

```ts
import { buildAgentBrief, parseNotes } from "@n-uf/doodl-notes/format";

console.log(buildAgentBrief(parseNotes(await readFile("pricing.doodl-notes.json", "utf8"))));
```

`pnpm --filter @n-uf/doodl-notes brief [notes.json]` prints a brief for a file.

## Size

Gzip, minified (`pnpm --filter @n-uf/doodl-notes size`, also run by the tests):

| What | Size | Budget |
|---|---|---|
| The package code, without the drawing engine | 20.3 kB | 22 kB (guards against growth; the 15 kB design figure is deferred to a trimming stage) |
| `embed.js`, with the drawing engine | 47.5 kB | 55 kB |
| `@n-uf/doodl-notes/format` | 4.6 kB | |

The engine (`@n-uf/doodl`) is imported by name only, so what the overlay does not use is left out of `embed.js`.

## Try the overlay

```sh
pnpm --filter @n-uf/doodl-notes try        # builds the fixture bundles, serves them on a free port in 5320-5329
```

It prints the URL (for example `http://127.0.0.1:5320/`): a pricing page with the script tag at the end and a global
"/" shortcut. `/spa/pricing` is a single-page app routed with `history.pushState`, `/animated.html` animates inline
styles every 16 ms. The checks that drive them with real mouse, wheel and keyboard input run with
`pnpm --filter @n-uf/doodl-notes test:e2e` (they use Playwright's own Chromium; set `DOODL_CHROMIUM` to use another).

## Anchoring

- `createTarget` ties a note to the smallest element that holds 80 % of its box, with a CSS selector, a text quote,
  a fingerprint and facts for the brief;
- `resolveTargets` (and `resolveTarget` for one note) finds those anchors again after the page changes, as `exact`,
  `text` or `lost`. Resolve every note of a page in one call: the page's text is read once and shared.

### What a target never holds

A target never holds what a person typed or chose: input values, textarea text, select options, or anything inside an
editable region. Those are skipped when reading the page's text, and attributes on form controls and editable
regions are only used when they are an id, a test attribute or an `aria-label` (an id or a test attribute inside an
editable region).

### Known limits of anchoring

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

## Known limits

- **Page key listeners.** While the comment field is open, its key events are kept from the page's listeners, but a
  `keyup` or `keypress` listener the page registered on the window, in the capture phase, before the field opened still
  sees its keys. (`keydown` is covered for any listener added after the overlay mounted.)
- **A stale width.** The container the notes sit in is clipped to the page's scroll width, measured at each placement.
  When the page narrows through CSS alone (no window resize, no size change of any anchor or of the page), that width
  can be stale until the next placement.
- **A page that animates while notes are shown.** The overlay's own code costs next to nothing (no animation frame
  while idle, and a few rectangle reads four times a second on a page that changes inline styles all the time; a
  lost note, or one whose anchor has no size, adds nothing to that). The notes are canvases, though, and a page that repaints every frame makes the browser paint and composite them too:
  with 20 notes under a page that animates a marquee, headless Chromium spent tens of milliseconds more main-thread
  time over 3 seconds (it varies, and a GPU-backed browser should do better). A note on an element that the page
  itself moves by an inline style follows it within about 250 ms.
- **Desktop browsers only.** Drawing needs a mouse or trackpad.
- **One document.** The overlay reads the light DOM of the page it is on. It does not look inside shadow roots, and it
  never enters iframes. A note on something inside a web component anchors to the component's host; a note on framed
  content cannot be made.
- **Your own pages only.** The overlay is added by the developer of a page. Nothing is uploaded, and the agent brief is
  only ever copied or saved by the person using it.
- **Hash routers.** The first path is read when the overlay mounts, and later route changes are caught by
  `hashchange` or the 500 ms check (so a change made with `history.pushState` shows up to half a second late). Place
  the `embed.js` tag before the app's router script, so the overlay is already watching when the router sets the
  first route.

## Licence

Source-available under the PolyForm Perimeter License 1.0.1 (see `LICENSE`): free to use in your own sites and apps.
