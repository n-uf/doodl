# The question

**Which engine model should doodl have, and how do the two lines join?**

doodl is a drawing and annotation library (a canvas engine, React bindings, PDF bindings). On 2026-11-13, at its
last release 26.11.1, its work split into two lines that each changed the engine's centre:

- **The develop line** keeps one standalone engine per canvas. Each engine owns its shapes, its selection and an
  undo history of snapshots. A PDF gets one engine per page. This line is shipped and grew many features (touch,
  text style, keys scoped to their canvas, constant hit areas, a versioned saved state, image marks) and a second
  consumer package (doodl-notes).
- **The page-aware line** makes one document the owner of all pages' shapes, one selection and one transaction
  history; each page is a view of it, and keys are bound once per document. The standalone engine became a
  one-page document. This line is not released; the next adapter of a multi-page PDF host was prepared against it.

The two lines changed the same files (42 to 43 overlap; a trial merge has about 105 to 111 conflict hunks, most in
the engine class and the React page layer and controller). An integration branch already carries the parts that do
not depend on the answer (find work, find `accept`, key-driver select-all and nudge, parity tests). Everything else
waits on this ruling.

The concepts are in concept-develop.md and concept-page-aware.md, the structure in the design files, the public
types in the sdk files, the measured differences in facts.md, the consumers' needs in consumer-needs.md, and past
decisions in decisions.md.

---

## Options

Each option names a model (who owns state and undo) and a join (which line is the base and what is rebuilt on it).
The options are listed in no order of preference.

### A. The document model is the engine; join on the page-aware line

The page-aware line becomes the base. `Doodl` stays a one-page document with a page view and an input binding.
develop's features are rebuilt on the document, the page view and the binder:

- touch and pen input: 6416437 (touch and pen through pointer events, touch-action per tool), 7c8c76a (touch
  opt-in for the mouse driver), 460a965 (the `touch` option);
- text style and the text tool: 14dcff0 (text style for new text, text measured on the canvas), 0f6698a (the text
  editor in the React page layer);
- batch edits: 70258d6 (`updateShapes` as one undo step);
- key scope and keys off: c5662c0 (host page keys left alone), 79dd99b (Escape cancels a gesture wherever focus
  is), 896136a (a focusable container keeps its keys; Escape never clears the selection), bc21a90 (keys in an
  input beside the canvas stay there), bd64e47 (`keyboard={false}` in React);
- display: 208da9e (constant hit areas and handles, `minStrokePx`), 87207f6 and 618c466 (device pixel ratio cap
  and live setters);
- saved state: 5024bc2, c0eaf3e, c945cdc, f1f67a1 (the `doodl.state` envelope, shape version, validation,
  migration and one state reader);
- erased highlight text: d8d11eb (whole words) or the page-aware rule, per sub-question 2;
- image marks: e0b00c9 (`ImageAnnotation`) and its follow-ups;
- develop's API report and size budgets, the deletion of the second entry file, the doodl-notes package and the
  current site, which do not conflict but must be carried.

### B. The standalone engine is the model; join on develop

develop stays the base. The page-aware rewrite (S2 to S8, its build stages after the bare document model) is
dropped or deferred: b2248e1 (`Doodl` as a one-page document), ea7a49f (page view), 6cf9cb9 (input binder), 5656249
(export of the model), 7bcd194 (React provider and hooks), 93ab8b1 and e705030 (page layer and PDF page join a
shared document), 0bde55e (viewer on one document), 4aa9f8a (doodl-go on one document), 79894ea and 5e7362f
(`groupId` and cross-page text selection), 0c3fbfc, b60fb75, d1111d7, 7aa53c6 (the shared text map, region geometry
and text that follows the rects).

What the multi-page host needs is rebuilt on develop's standalone engine:

- a3b1b38 (the page layer and controller forward `selectionOptions`);
- a "record nothing" option for a host that owns undo (16baaa5 and 6637de9 built it on the document as
  `history: false`); this needs a fresh reading of rule 5 of the host-owns-undo decision (decisions.md 1.8), which
  ruled it for the document only;
- the ping presets and multi-id ping, 8648865, 73f4a30, 054c6e9, 92a61e9, cbebedf (ping effects), if still wanted.

### C. Both, over one shared core

The document model and the standalone engine both stay, built on shared parts. Two variants:

- **C1. One state owner.** As in A, the document is the only owner and `Doodl` is a one-page document. The
  difference from A is the join: develop is the base (the integration branch continues), develop's features are
  first moved into the parts both models use (drivers, renderer, text and key policy), and the page-aware rewrite
  then lands on top of them, commit by commit.
- **C2. Two state owners.** The standalone `Doodl` keeps its own state and snapshot history (develop's model);
  the document, the page view and the binder are a second owner for multi-page hosts (page-aware's model, without
  b2248e1). Both use one lower layer: drivers, rendering, hit tests, text extraction and the key policy. Rules that
  differ today (keys, Escape, erased text, `setShapes` and the selection, when `shapesChange` fires) are settled
  once in that layer, or are allowed to differ by owner. Rule 5 of the host-owns-undo decision (the option's
  meaning lives in parts both paths share) needs a reading here, since the two histories would not be shared.

### D. Hold

Neither line's centre moves now. The integration branch lands what it carries; the rest of both lines waits. The
multi-page host stays on 26.11.1 with its capture-phase key workaround, and its release hold (the key list shown on
the page-aware doodl, decisions.md 1.7) stays open.

Other options were looked for. Splitting the engine into two published packages (one per model) was considered
and folded into C2, since the published entries are the same four packages either way.

---

## Sub-questions

1. **The key and Escape rules.** Which rules hold for the engine that wins:
   - whether keys can be turned off per engine (develop: `keyboard: false`; page-aware: no such option on the
     standalone engine);
   - where keys are heard (develop: the canvas, its container and the page, so several engines on one page each
     hear only their own; page-aware: the whole window for the standalone engine, the root for a document);
   - whether a key's default is cancelled only when its command acted (develop) or whenever it is mapped
     (page-aware, except undo and redo under `history: false`);
   - whether Escape with nothing running clears the selection (page-aware, design Q6) or never does (develop,
     896136a).

   Any answer must keep rule 1 of the host-owns-undo decision (with `history: false` the undo and redo keys reach
   the host untouched; decisions.md 1.8) and the key list in decisions.md 1.7 (Ctrl and Cmd; Z, Shift+Z, Y; a
   layout where the letter is not "z").
2. **The text of a partly erased highlight.** Whole words, with a piece that holds no whole word removed
   (develop, d8d11eb); or the text re-read char by char from the remaining rects, flagged `textStale` when no text
   layer is there to read (page-aware, 7aa53c6). Both keep the mark's id on the first piece.
3. **Whether the document model joins the public API now.** develop's tests keep the document model, page view
   and binder out of the published entry (b7315f1); page-aware exports 51 core names, five React hooks and a
   provider for it, and the multi-page host's prepared adapter calls them. "Now" means in the next release.

---

## What the ruling changes

| | A | B | C1 | C2 | D |
|---|---|---|---|---|---|
| Base line | page-aware | develop | develop | develop | both stay |
| Commits rebuilt | develop's features listed under A, on the document | `selectionOptions` forwarding, the host-owns-undo option (as a standalone option), ping effects if wanted | the page-aware rewrite, on develop's shared parts | the page-aware model without b2248e1, on develop; the shared layer settles the rule conflicts | none |
| Commits dropped or deferred | none dropped; develop's snapshot history goes | S2 to S8 (listed under B) | develop's snapshot history goes | none dropped; b2248e1 not taken | none |
| Conflict work | the trial merge's hunks, resolved toward the document | small: page-aware's branch is set aside | the same hunks, resolved toward the document, from develop's side | the same hunks; the engine class keeps develop's form | none |
| Multi-page PDF host | its adapter works as prepared, after API drift; meets requirements 1 to 4 | adapter rewritten for per-page engines and a new standalone undo option; cross-page marks need a design | as A | adapter as prepared (it uses the document) | stays on 26.11.1 and the key workaround |
| doodl-notes | moves: its engine changes beneath it (selection kept on `setShapes`, keys, touch) | none | moves, as A | none | none |
| doodl web studio | moves to document history (per-page mode or one history) and loses nothing once text style is rebuilt | none | moves, as A | none, unless it adopts the document for PDFs | none |
| doodl-go | none (same names) | none | none | none | none |
| Other apps of the multi-page host | a bump only | a bump only | a bump only | a bump only | none |
| Decisions to re-read | none | rule 5 of the host-owns-undo decision (the option on the standalone engine); the host's requirement of "one doodl option on the page-aware document" (decisions.md 1.7) | none | rule 5 of the host-owns-undo decision (which history the option lives in) | none; the host's release hold stays |
| Sub-question 3 | answered yes | answered no | yes, when the rewrite lands | yes | no |

Facts for weighing the options, without a lean: the develop line is shipped and the page-aware line is not; the
multi-page host's prepared adapter targets the page-aware line, which meets its four hard requirements, while
develop's head lacks the undo option and the `selectionOptions` forwarding (find `accept` reaches develop through
the integration branch); doodl-notes and the web studio exist only on develop and depend on develop-only features;
and develop alone has an API report and size budgets, while the page-aware line has a drifted second entry file.
