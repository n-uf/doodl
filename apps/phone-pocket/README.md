# phone-pocket

A small phone on a page. A click makes it fly out and grow into a real phone frame (`@n-uf/phone-sim`) with a live page
inside; another click, or Escape, flies it back into its place. Private to this workspace, no framework, read as source.

| Import | What | When it loads |
|---|---|---|
| `phone-pocket` | the small phone's HTML (`smallPhoneHtml`), its nodding and first-visit hint, and the pure rules | with the page |
| `phone-pocket/small.css` | the small phone | with the page |
| `phone-pocket/stage` | `createPhoneStage`: the flight, the frame, the lock screen, the island, the settings and the teaser, with their CSS | on the first click |

In the frame **the mouse is a finger** (`finger.ts`, attached by the stage on every load; `finger-rules.ts` has the rules):
the framed page gets touch input in place of the mouse's, so each part of it does what it does on a phone, and the module
does the browser's share: scrolling by `touch-action` and `overscroll-behavior`, the fling, the click of a tap. Fields,
scrollbars, the wheel and real touch stay as they are. A page of another origin is left alone.

`attachMouseSwipe` of `@n-uf/phone-sim/dom` (26.12.1) is another thing, a swipe along one axis for pagers, and could not
carry it. For this module to live there the library lacks:

- touch input for the page: today a drag is told to a `sink`, and the page still sees the mouse;
- the question whose drag it is: it goes by a list of excluded elements, not by `touch-action` or a prevented `touchmove`;
- scrolling at all: which scroller, handing on at its end, `overscroll-behavior`, the fling and its stop;
- both axes in one binding, and a drag that goes on outside the window (it cancels there);
- a tap with its focus, and a pointer that looks like a finger;
- a whole window as its surface, on each load of a frame (it takes an element).

What this module leaves out, and the library should do better:

- `gotpointercapture` and `lostpointercapture` are not sent again as a finger's: the page does not hear them;
- where the browser has no `TouchEvent` to construct (Safari on a desktop, Firefox without a touch screen), the page gets a
  plain event of that name: its lists are arrays without `item()`, and it has no modifier keys.

A site passes in its words, the frame's address, the first gesture (`firstGesture`) and what uses Escape before the stage
does (`busy`), and sets the colours with `--pp-*` custom properties. The link that holds the small phone, its address and
its focus are the site's. The words of a site live in one file of that site.

`createPhoneAddress` (`address.ts`) keeps the address and Back and Forward right: the site says which address means that
the phone is out, a path of its own or a fragment.
