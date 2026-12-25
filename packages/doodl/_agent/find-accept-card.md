> Historical note (26.x, pre-v2): kept for background only. For current v2.x architecture and canonical APIs, see [packages/doodl/_agent/architecture.md](./architecture.md) and [_agent/architecture.md](../../../_agent/architecture.md).

# Card: find takes a host test, `accept` (i1323)

Asked for by a host app: the host decides which candidates count, doodl keeps
finding, merging and measuring them. Generic: any host with its own edge or token rule uses it the same way.

## Public shape

```ts
/** A host's test of one candidate: `text.slice(start, end)` is the candidate. Pure and synchronous. */
export type FindTextAccept = (text: string, start: number, end: number) => boolean;

interface FindTextOptions {
  // … as today
  accept?: FindTextAccept;
}
```

- Exported from `@n-uf/doodl` beside `FindTextOptions`.
- `text` is the page's searched string: the layer's concatenated text, exactly the string a match's `text`,
  `startIndex` and `endIndex` refer to. `start` and `end` are UTF-16 code-unit offsets into it, half-open.
- `usePdfFind` (`@n-uf/doodl-react-pdf`) takes the same `accept` and passes it to every page's search, read
  through a ref like `getTextLayer`: a new function is used from the next search on, and does not start one.

## Where it applies

One place in `findTextInTextLayerDetailed` (and so `findTextInTextLayer`): after a candidate passes the match mode
(`"word"`'s boundaries) and the synthetic-separator check, and **before** it can join the previous match (the
overlap merge) and **before** any box is computed for it. A rejected candidate is skipped as if it were never found;
the search still steps one unit on, so it hides nothing behind it.

## Properties (tests on the real find, over generated pages and phrases)

- (a) **Default unchanged:** no `accept` gives today's matches (text, offsets, boxes, `truncated`).
- (b) **Always-true is no-op:** `accept: () => true` gives the same result as no `accept`.
- (c) **No box before the test:** a rejected candidate never reaches box computation (a spy on the glyph
  measurement sees only characters of accepted candidates).
- (d) **Offsets slice the candidate:** every call's `text.slice(start, end)` normalises to the query, and the
  `text` is the string the matches index.
- Examples: "a a" in "a a a" (both accepted: one union 0..5; first rejected: 2..5 alone); "$10" in "US$10":
  word mode drops it before `accept` is asked; substring mode with a host edge rule keeps it.

## Red control

`packages/doodl/scripts/find-accept-mutants.mjs`, run by `scripts/mutants.mjs`, each killed by a named assertion:
the box computed before the test (the council's control); `accept` applied after the merge; `accept` ignored;
offsets off by one.

## What does not change

Match modes and their rules, normalisation, the overlap merge itself (accepted candidates that overlap still become
one union match with the union's text and boxes), `maxMatches` and `truncated` (counted on reported matches),
`hasTextInTextLayer`, every result when `accept` is left out. No version or behaviour flag.

## Where each part lives

| Part | Lives in |
|---|---|
| Finding candidates, match modes, normalisation, the overlap merge, boxes, the cap | doodl |
| The test's place (before merge, before boxes) and its contract (string, UTF-16 offsets) | doodl |
| What counts as a match: same-term test, edge rules (`keepsEdges`), any word rule of a host | the host's `accept` |
| Choosing `"substring"` so its own edge rule sees every candidate | the host |

No rule of any host lives in doodl; doodl's own `"word"` mode is untouched and still runs first when asked for.
