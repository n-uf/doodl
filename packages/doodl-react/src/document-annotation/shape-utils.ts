/**
 * Shape helpers shared by the document bindings.
 *
 * The document tags every mark with its `pageId`. Hosts keep their own
 * untagged data, so everything the React bindings hand out is untagged, and
 * everything a host hands in is compared structurally against what the
 * document holds.
 */

import type { DocShape, DrawShape } from "@n-uf/doodl";

/** Untagged copies per page list. The document replaces a page's array on every change. */
const UNTAGGED = new WeakMap<readonly DocShape[], DrawShape[]>();

/** A mark as hosts know it: the document's page tag removed. */
export function untagShape(shape: DocShape | DrawShape): DrawShape {
  const { pageId: _pageId, ...rest } = shape as DocShape;
  return rest as DrawShape;
}

/**
 * A page's marks without the document's page tag. The same array comes back
 * until the page changes (cheap to call on every render); treat it as read-only
 * and copy before handing it out.
 */
export function untagShapes(list: readonly DocShape[]): DrawShape[] {
  let out = UNTAGGED.get(list);
  if (!out) {
    out = list.map(untagShape);
    UNTAGGED.set(list, out);
  }
  return out;
}

/** Structural equality of two JSON-like values (no stringify, early exit). */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  for (const key of ka) {
    if (!(key in (b as object))) return false;
    if (!same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) {
      return false;
    }
  }
  return true;
}

/**
 * Whether two shape lists hold the same marks in the same order (id, geometry,
 * style, behaviour: every field). Identical arrays and identical marks answer at
 * once; only marks that differ by identity are compared field by field. The page
 * tag does not count.
 */
export function isSameShapeList(
  a: readonly (DrawShape | DocShape)[],
  b: readonly (DrawShape | DocShape)[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (left === right) continue;
    if (!left || !right || left.id !== right.id) return false;
    if (!sameShape(left, right)) return false;
  }
  return true;
}

/** Field-by-field equality of two marks, ignoring the document's page tag. */
function sameShape(a: object, b: object): boolean {
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  let count = 0;
  for (const key of Object.keys(ra)) {
    if (key === "pageId") continue;
    count++;
    if (!(key in rb) || !same(ra[key], rb[key])) return false;
  }
  for (const key of Object.keys(rb)) {
    if (key === "pageId") continue;
    count--;
  }
  return count === 0;
}
