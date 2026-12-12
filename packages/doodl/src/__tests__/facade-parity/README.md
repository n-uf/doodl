# Facade parity suite

What `createDoodl` does, pinned through its public API only. Written at engine
stage 0 against the old `Doodl` class, so that the engine swap (stage 6b) could run
the same files and show exactly what moved; `RULED.md` lists that. Source of the
plan: the council ruling, n-uf/doodl#95 (section 7 row 0, section 2 E-3, section 8.2).

Rules of the suite:

- vitest + jsdom (`// @vitest-environment jsdom`). jsdom has no canvas, so the
  2D context is a no-op proxy and `requestAnimationFrame` is stubbed (`harness.ts`).
- Public API and real DOM events only. Nothing reaches into a private member of `Doodl`.
- The engine is created in ONE place, `makeDoodl` in `harness.ts` (and `make`, which uses it).
- A test that encodes a rule a later stage changes is titled `TODAY (retires at stage N)`, and
  the ruled version sits next to it as a `RULED (flips at stage N)` `test.fails`. Stage 0b wrote
  them; `RULED.md` lists each one. Those of stage 6 have flipped; two rules of stage 7 are left
  (the text order of a merged highlight, in `draw-shapes.test.ts`, and the erase per character,
  in `../text-highlight-erase-ruled.test.ts`).

## Files

| File | Tests | Pins |
| --- | --- | --- |
| `harness.ts` | | the rig: `useRig`, `makeDoodl` (the one factory), `make`, `down/move/up/drag/click/tap/press`, event log, text layer |
| `press-hook-and-options.test.ts` | 16 | stage 6's options: `onBeforePress` (called before the press is read, point in shape units, a tool or selection set in it applies to this press, a throw in it is reported and drops that press, a touch the page may scroll heard only at its tap, a hook that hands the touch to the page, `destroy` in it, right button, touch on and off), `history: false`, a touch cancelled during an open polygon |
| `event-order-ruled.test.ts` | 21 | the one event order of every change, what a handler sees inside each event, `stateChange` once at the end of a move or a resize, listeners isolated from each other |
| `vertex-editing-stale.test.ts` | 13 | vertex editing when the points change under a still pointer, and a held Delete (takes vertices, never the polygon) |
| `doodl-and-root-binding.test.ts` | 7 | a `createDoodl` canvas and a page-root binding on one page: which one a key reaches |
| `create-and-tools.test.ts` | 22 | defaults, options, tool switching, cursor and `touch-action` per tool, a tool change cancelling a press or a polygon, readOnly, style, destroy |
| `draw-shapes.test.ts` | 29 | what each tool makes (rect, ellipse, polygon, freehand, text, text-highlight, region), modifiers, event order of a finished drawing, merge of text highlights, shapes that only come in through the API |
| `select-move-resize-delete.test.ts` | 28 | click and shift-click select, `select`/`selectAll`/`deselectAll`, moving each kind (geometry moves, not a transform), resize from a handle, every delete path |
| `undo-redo.test.ts` | 23 | what makes a step, 50 steps, selection after undo, undo while a polygon is open (the owner's "Remove the last point"), the patch rule (host edits and `importJSON` stay through an undo), untracked (backdrop) shapes |
| `host-api.test.ts` | 27 | `setShapes`, `addShape` with host text with and without a text layer, `getShapes` vs `getAllShapes`, an unchanged shape staying the same object, behaviour presets |
| `events.test.ts` | 36 | the events of each operation in order, a select drag (`shapesChange` on every move), when an event fires and what the instance already says |
| `keys.test.ts` | 24 | which command a key is, the surface-scope matrix, `keyboard: false`, Escape, readOnly, several instances on one page |
| `notes-listener-order.test.ts` | 12 | the order of the core's pointer listeners against a host's, as `doodl-notes` relies on it (`draw-session.ts` ~306-312, 359-361, 396-402) |
| `render-and-hit.test.ts` | 33 | frames on demand (none while idle, one per change, none after `destroy`), the DPR cap (buffer, CSS size, render transform, runtime change), `minStrokePx` (drawn floor, display only, hit tests), and hit tolerance, handle size and vertex grab in CSS px at scales 0.25, 1 and 4, all through `render()` and a recording context |
| `golden-state.test.ts` | 21 | `exportJSON` writes the golden files byte for byte; they load and round-trip; the 26.11.1 file loads |
| `api-diff.ts`, `api-diff.test.ts` | 34 | today's public API against the published 26.11.1 `.d.ts`: no lost name, no narrowed member. Every exported interface and type alias has a direction in `TYPE_FLOW` (`in`: the caller builds or implements it, `out`: the library gives it, `both`); the test fails on an export without a row, so a new export forces the decision. `in`: no new required member, nothing narrower, a caller's function must still fit; `out`: nothing optional or wider; `both`: either. 92 types today: 35 in, 16 out, 41 both |
| `golden-shapes.ts` | | the nine golden shapes and the frozen clock |

### Rules the ruling changed

See `RULED.md`: each test, old rule, ruled rule, ruling section and the stage that
flipped it. The surprises stage 0 found (no `stateChange` after a move, `historyChange`
before the shapes are put back, a throwing listener that stopped the call, ...) went
with the old class.

### Surprises that stay

1. `shapesChange` fires on EVERY move of a drag.
2. Merged text highlights carry the new highlight's text first ("second first"),
   not reading order (until stage 7).
3. A tiny drag still makes a shape: there is no minimum size.
4. Several instances on one page: until one is pressed, every instance in scope acts
   on a key aimed at the page; after a press, the one pressed last.

## Existing tests that already pin a behaviour (not duplicated here)

| Behaviour | Where |
| --- | --- |
| one undo step per drag; Escape / `setTool` / `setReadOnly` cancel a drag; a `mouseup` that never came; vertex edits; `shapesChange` count per move | `src/__tests__/doodl-transform-undo.test.ts` |
| `updateShapes` as one step | `src/__tests__/doodl-update-shapes.test.ts` |
| Escape by situation, editable and shadow-DOM targets, `keyboard: false` adds no listener | `src/__tests__/doodl-key-guard.test.ts` |
| DPR clamp of pointer input | `src/__tests__/doodl-input.test.ts` (public API) |
| touch and `touch-action` | `src/__tests__/doodl-touch.test.ts` |
| `boundsPolicy` at DPR 1/2/3 | `src/__tests__/doodl-bounds.test.ts` |
| click past the edge | `src/__tests__/doodl-select-edge.test.ts` |

| DPR cap | `src/__tests__/max-device-pixel-ratio.test.ts`, `render-and-hit.test.ts` |
| `minStrokePx`, hit tolerance, handle size in CSS px | `src/__tests__/screen-constant-hit.test.ts`, `render-and-hit.test.ts` |
| readOnly keys, Escape in readOnly | `src/__tests__/doodl-input.test.ts`, `keys.test.ts` |
| eraser as one step | `src/__tests__/text-highlight-erase.test.ts` |
| text style | `src/__tests__/text-style.test.ts` |
| state formats, the events of a load | `src/__tests__/state-format.test.ts`, `__fixtures__/formats/doodl.state/*` |
| drivers | `src/drivers/__tests__/keyboard-driver*.test.ts`, `mouse-driver.test.ts`, `pointer-input.test.ts`, `selection-driver*.test.ts` |

## Golden files and the 26.11.1 API

See `__fixtures__/golden/README.md` (the saved-state files) and the header of
`api-diff.ts` (the rules of the diff). The 26.11.1 declaration file is
`__fixtures__/api/doodl-26.11.1.d.ts`, a copy of `dist/index.d.ts` from
`npm pack @n-uf/doodl@26.11.1`. A deliberate API change is listed in `ACCEPTED`
in `api-diff.test.ts` with its reason; today the list is empty.

## Run

```sh
cd packages/doodl
npx vitest run src/__tests__/facade-parity
```
