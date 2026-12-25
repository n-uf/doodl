# phone-pocket

A small phone on a page. A click makes it fly out and grow into a real phone frame (`@n-uf/phone-sim`) with a live page
inside; another click, or Escape, flies it back into its place. Private to this workspace, no framework, read as source.

| Import | What | When it loads |
|---|---|---|
| `phone-pocket` | the small phone's HTML (`smallPhoneHtml`), its nodding and first-visit hint, and the pure rules | with the page |
| `phone-pocket/small.css` | the small phone | with the page |
| `phone-pocket/stage` | `createPhoneStage`: the flight, the frame, the lock screen, the island, the settings and the teaser, with their CSS | on the first click |

In the frame **the mouse is a finger** (`attachFinger` of `@n-uf/phone-sim/touch`, which the stage attaches on every load):
the framed page gets touch input in place of the mouse's, so each part of it does what it does on a phone. Fields,
scrollbars, the wheel and real touch stay as they are. A page of another origin is left alone.

While the finger is down, Escape is the finger's: it gives up the press, moved or not, and does nothing else. In the framed
page the stage sees to that (`press-escape.ts`). The press takes the focus into the frame once it is a drag; until then the
key goes where the focus is, also to the page around the phone. So whoever listens for Escape around the phone, or in the
framed page from before it has loaded, asks `fingerPressed(window)` first and leaves that key alone (`finger-pressed.ts`).

The frame's phones are the library's, but lying they have the status bar and the margin at one side that the framed pages
are laid out for (`PRESETS` in `geometry.ts`).

A site passes in its words, the frame's address, the first gesture (`firstGesture`) and what uses Escape before the stage
does (`busy`), and sets the colours with `--pp-*` custom properties. The link that holds the small phone, its address and
its focus are the site's. The words of a site live in one file of that site.
