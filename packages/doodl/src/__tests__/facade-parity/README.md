# Facade parity suite (engine stage 0)

What `createDoodl` does on develop today, pinned through its public API only, so
that stage 0b (undo as patches, selection restored) and stage 6 (the engine swap
behind `createDoodl`) can run the same files and see exactly what moved.
Source of the plan: the council ruling, n-uf/doodl#95 (section 7 row 0,
section 2 E-3, section 8.2).

Rules of the suite:

- vitest + jsdom (`// @vitest-environment jsdom`). jsdom has no canvas, so the
  2D context is a no-op proxy and `requestAnimationFrame` is stubbed (`harness.ts`).
- Public API and real DOM events only. Nothing reaches into a private member of `Doodl`.
- The engine is created in ONE place, `makeDoodl` in `harness.ts` (and `make`, which uses
  it). Running the suite against another facade (stage 6a) is a change of that one line.
- A test that pins something odd says so in its title (`SURPRISE:`); a test that
  encodes a rule the ruling changes says so (`RULING CHANGES (...)`). Those are
  the ones stage 0b / stage 6 are expected to rewrite, on purpose; every other test
  must stay green through the swap.

## Files

| File | Tests | Pins |
| --- | --- | --- |
| `harness.ts` | | the rig: `useRig`, `makeDoodl` (the one factory), `make`, `down/move/up/drag/click/tap/press`, event log, text layer |
| `create-and-tools.test.ts` | 22 | defaults, options, tool switching, cursor and `touch-action` per tool, a tool change cancelling a press or a polygon, readOnly, style, destroy |
| `draw-shapes.test.ts` | 27 | what each tool makes (rect, ellipse, polygon, freehand, text, text-highlight, region), modifiers, event order of a finished drawing, merge of text highlights, shapes that only come in through the API |
| `select-move-resize-delete.test.ts` | 28 | click and shift-click select, `select`/`selectAll`/`deselectAll`, moving each kind (geometry moves, not a transform), resize from a handle, every delete path |
| `undo-redo.test.ts` | 16 | what makes a step, 50 steps, selection after undo, the snapshot rule (host edits and `importJSON` lost by an undo), untracked (backdrop) shapes |
| `host-api.test.ts` | 21 | `setShapes`, `addShape` with host text with and without a text layer, `getShapes` vs `getAllShapes`, behaviour presets |
| `events.test.ts` | 40 | the events of each operation in order, a select drag (`shapesChange` on every move), when an event fires and what the instance already says |
| `keys.test.ts` | 22 | which command a key is, the surface-scope matrix, `keyboard: false`, Escape, readOnly, several instances on one page |
| `notes-listener-order.test.ts` | 12 | the order of the core's pointer listeners against a host's, as `doodl-notes` relies on it (`draw-session.ts` ~306-312, 359-361, 396-402) |
| `render-and-hit.test.ts` | 31 | the DPR cap (buffer, CSS size, render transform, runtime change), `minStrokePx` (drawn floor, display only, hit tests), and hit tolerance, handle size and vertex grab in CSS px at scales 0.25, 1 and 4, all through `render()` and a recording context |
| `golden-state.test.ts` | 21 | `exportJSON` writes the golden files byte for byte; they load and round-trip; the 26.11.1 file loads |
| `api-diff.ts`, `api-diff.test.ts` | 26 | today's public API against the published 26.11.1 `.d.ts`: no lost name, no narrowed member; a function the caller supplies (option callbacks, `DoodlEvents` handlers, `...Callback` types) is checked the other way round, so a widened payload is reported; options, config, callbacks and the types a caller implements (`ShapeModule`, `RenderStateProvider`, `DrawingController`, `MultiClickController`, `TextExtractor`, `ActivationAnimationRenderer`) may not gain a required member or turn an optional one required |
| `golden-shapes.ts` | | the nine golden shapes and the frozen clock |

### `RULING CHANGES` tests (for stage 0b and stage 6)

- `undo-redo.test.ts`: undo and redo clear the selection; undo overwrites what a
  host changed outside the history (`setShapes`, `importJSON`, an edit of a field);
  redo brings it back.
- `host-api.test.ts`: `setShapes` clears the selection even for shapes that
  survive; a non-empty host text is replaced by the text layer's for a rect.

### Surprises pinned as they are

1. `stateChange` never fires for a move or a resize (a host that saves on
   `stateChange` does not see them). `shapesChange` fires on EVERY move.
2. `historyChange` of an undo fires BEFORE the shapes are put back (a handler
   reading `getShapes()` sees the old shapes).
3. `canUndo()` is false inside `shapesChange` of a finished drawing, although
   `historyChange` has already said `canUndo: true`.
4. A real Ctrl+Shift+Z reports `"Z"` and is not a redo; Ctrl+Y with caps lock is not either.
5. Escape in polygon vertex editing leaves the mode but reports false (left to the page).
6. `addShape` of a backdrop shape pushes a step that changes no shape; its undo
   rebuilds the list with untracked shapes first, so the z-order changes.
7. Merged text highlights carry the new highlight's text first ("second first"),
   not reading order.
8. A tiny drag still makes a shape: there is no minimum size.
9. A throwing `shapesChange` listener stops the call: later listeners and later
   events (`stateChange`) of the same call do not run, and the change is already made.
10. Several instances on one page: every instance in scope acts on a key aimed at the page.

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

Existing files that pin a rule but NOT through the public API, so they do not
count for a facade swap (the facade tests that do are named):

| Rule | Existing file, and what it reaches into | Facade test |
| --- | --- | --- |
| DPR cap | `max-device-pixel-ratio.test.ts` reads `_renderDriver` | `render-and-hit.test.ts` |
| `minStrokePx`, hit tolerance, handle size in CSS px | `screen-constant-hit.test.ts` reads `_renderDriver` and calls `hitTestShape` and `SelectController` | `render-and-hit.test.ts` |
| readOnly keys, Escape in readOnly | `doodl-input.test.ts` spies on the private `_cancelCurrentOperation` (its key results are public, and are repeated in `keys.test.ts`) | `keys.test.ts` (readOnly) |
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
