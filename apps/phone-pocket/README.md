# phone-pocket

A small phone on a page. A click makes it fly out and grow into a real phone frame (`@n-uf/phone-sim`) with a live page
inside; another click, or Escape, flies it back into its place. Private to this workspace, no framework, read as source.

| Import | What | When it loads |
|---|---|---|
| `phone-pocket` | the small phone's HTML (`smallPhoneHtml`), its nodding and first-visit hint, and the pure rules | with the page |
| `phone-pocket/small.css` | the small phone | with the page |
| `phone-pocket/stage` | `createPhoneStage`: the flight, the frame, the lock screen, the island, the code card, with their CSS | on the first click |

A site passes in its words, the frame's address, the first gesture (`firstGesture`) and what uses Escape before the stage
does (`busy`), and sets the colours with `--pp-*` custom properties. The link that holds the small phone, its address and
its focus are the site's. The words of a site live in one file of that site.
