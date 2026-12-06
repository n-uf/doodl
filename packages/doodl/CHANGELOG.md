# @n-uf/doodl

## Unreleased

Behaviour changes first. The API changes are additive only.

- New `FindTextOptions.accept`, a host's test of each text-search candidate: `accept(text, start, end) => boolean` (new type `FindTextAccept`). `findTextInTextLayer` and `findTextInTextLayerDetailed` ask it once per candidate, after the match mode and before the candidate can join an overlapping match or have a box computed; false drops it. Without `accept` every result is as before, and an `accept` that always returns true changes nothing.
  - `text` is the page's searched string, the one a match's `text`, `startIndex` and `endIndex` refer to; `start` and `end` are UTF-16 offsets into it, so `text.slice(start, end)` is the candidate.
  - Accepted candidates that overlap still become one match covering them all. A rejected one no longer widens its neighbour: with a test that rejects "a a" at 0 in "a a a", the match is 2..5, not 0..5.
  - A rejected candidate costs no geometry: no glyph is measured for it.
  - `"word"` mode still runs first and is unchanged: a host with its own edge rule ("$10" in "US$10") asks for `"substring"` and decides in `accept`.

- **`ping()` honours `prefers-reduced-motion`.** With the media query on, every preset now holds a solid outline for its duration instead of moving (1200 ms when no `duration` is given). Pass `reducedMotion: false` to keep the motion, or `true` to force the outline. Without the query nothing changes: the existing presets (`"ping"`, `"locateFlash"`, `"pulse"`) draw exactly as before.
- **A `ping()` duration of 0, a negative number or a non-finite value now falls back to the preset's default.** Before, `duration: 0` was taken as given. Any positive number of milliseconds is used as given.
- New value `false` for `AnnotationDocumentOptions.history`, for a host that keeps its own undo. Read once, when the document is made. Left out, or an options object, nothing changes. With `false`:
  - the document records no history entry, for any gesture, commit, `transact`, command or `setPageShapes` (even with `history: true`);
  - the key binder (`bindDocumentInput`) leaves Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y alone, wherever it listens (the root, or the window with `keyTarget: "window"`): not prevented, not stopped, nothing changed, so the host's own listeners get them;
  - every member that touches the history answers as an empty history and never throws: `undo()` and `redo()` (with or without a page), the `"undo"`, `"redo"`, `{ undo }` and `{ redo }` commands, `canUndo()` and `canRedo()` return false; `undoCount` and `redoCount` are 0; `historyState()` says nothing to undo or redo; `clearHistory()` does nothing; `amendTransaction()` returns false and changes nothing (write derived marks with `transact` instead); `historyChange` and `historyApplied` never fire;
  - everything else is unchanged: marks, selection, gestures, the other keys and commands, their events, and the transaction id on `shapesChange` and `change`;
  - `{ maxEntries: 0 }` is not the same: it keeps one entry and the keys.
  The meaning lives in the parts every path shares: `KeyboardDriverOptions.history` (new, default `true`) turns the undo and redo keys off in the key driver, and the binder sets it from the document. doodl draws no undo or redo control of its own.
- New presets for `ping()`: `"ring"` (an outline draws itself round the shape), `"halo"` (a soft glowing halo grows from the edge), `"spotlight"` (the canvas dims around the shapes, one dim for all) and `"sweep"` (a bar runs under the shape). Each lasts 1200 ms by default.
- New `PingOptions.fill`: a second colour for tints and glows (`"halo"`); falls back to `color`. `ActivationAnimationFrame.fill` carries it to custom renderers.
- `ping()` takes an array of ids as well as one id, with `timing` (`"together"` | `"sequence"` | `"lead"`), `stagger` (ms, default 150) and `order` (`"reading"` | `"given"`). New types `PingTiming` and `PingOrder`.
- `AnnotationDocument.ping()` takes an id or an array of ids (and `DocumentPingOptions` gains `timing`, `stagger` and `order`): the marks of one page reach its view as one call, each page plays its own. `DocumentPageView.ping` may therefore get an array. A page with one mark still gets a plain string.
- `registerActivationAnimation(type, renderer, layer?)` takes an optional layer renderer that draws at most once per frame per type, cutting out every active shape of that type across all calls (the spotlight's dim, so separate pings never stack dims). The layer gets a fade `level` (0 to 1) and `elapsed` ms: the level rises over 180 ms while the type has an active shape and falls over 360 ms when it has none, whatever the calls' lengths; it never jumps, and clearing the pings or removing every shape fades it out at once. New `getActivationLayerRenderer` and types `ActivationLayerRenderer`, `ActivationLayerFrame`, `ActivationLayerShape`.
- `DocumentPingOptions` gains `fill` and `reducedMotion`. `@n-uf/doodl-react`'s `PageAnnotationController.ping()` takes an id or an array of ids and the new options.

## 26.11.1 — 2026-11-13

Behaviour changes first. The API changes are additive only.

- **Area marks extract whole words.** Rect, ellipse, polygon and freehand marks no longer cut text mid-word at their edge ("FTWARE DEVELOPMENT" is now "SOFTWARE DEVELOPMENT").
  - A word is taken whole when at least half its width lies inside the mark; otherwise it is left out.
  - A mark that takes no word that way takes the words it touches on the one line it covers. It needs at least half the line height, or its centre on the line, so a mark that only grazes a line takes nothing.
  - Leading and trailing spaces and `: ; , . ! ?`, dashes, bullets and "…" are trimmed. A single leading `-`, `−` or `.` before a digit or letter stays ("−1,250.00", ".NET").
  - Rotated and slanted text reads in text order.
  - Text highlights and regions keep character-precise extraction.
  - New: `extractTextFromBounds(layer, bounds, scale, offset, { snap: "word" })`. The default stays `"char"`. New types `ExtractTextOptions` and `TextSnapMode`.
- **Text search (`findTextInTextLayer`) finds more real occurrences and no duplicates.**
  - The layer text and the query are normalised alike: NFKC (ligatures), NFC/NFD, NBSP and runs of whitespace (including a newline in the query), soft hyphens, zero-width joiners, and Greek final sigma. Match `text`, `startIndex`, `endIndex` and rects still refer to the original layer text.
  - Overlapping occurrences now come back as one match covering the whole run ("aa" in "aaaa" is one match, 0..4), so every character is covered and none is reported twice. Repeated patterns therefore return fewer matches than before.
  - Word mode uses Unicode letters, numbers and marks, so "Whit" no longer matches inside "Whitéman" and "Иван" no longer matches inside "Иванов". Characters of scripts written without spaces (Han, kana, Hangul, Thai and others) count as boundaries. "_" is now a word character, so "std" no longer matches inside "std_".
  - Zero-width space and BOM are word breaks. A soft hyphen at a line wrap joins the word.
  - Spans are joined by a gap relative to the font height, not a fixed 2px, so matches no longer depend on zoom.
  - The default match mode (`"substring"`) and `maxMatches` (50) are unchanged.
  - New: `findTextInTextLayerDetailed(...)` returns `{ matches, truncated }`, where `truncated` says whether `maxMatches` cut the list short. New type `FindTextResult`.

## 26.11.0 — 2026-11-07

- Text highlight works on plain HTML text, not only on PDF text layers; the selection debug logs are gone. (On GitHub Packages since 26.10.4; this is its first npmjs release.)
  - New `SelectionDriverOptions.validateAgainstSpans` (`true | false | "auto"`, default `"auto"`): span validation runs only for PDF.js-style text layers, detected per gesture. PDF behaviour is unchanged.
  - `DragBoundsTracker.setLogging` is deprecated and does nothing (the logs it switched are gone).
- The first release published from CI: npmjs through trusted publishing, with provenance, and GitHub Packages. All four doodl packages share the version.

## 26.7.0

- Initial extract from `pdf-n-uf` workspace (`@n-uf/doodl`) into standalone `@n-uf/doodl`.
