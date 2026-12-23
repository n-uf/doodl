/**
 * Going through the marks of a document (the phone panel's previous, next and list): their reading order, the step,
 * what follows a deleted mark, and the least scroll that shows one. Pure.
 */

/** Where a mark stands: its page (PDF only), the top left corner of its bounds and their height. */
export interface PlacedMark {
  id: string;
  page?: number;
  x: number;
  y: number;
  height: number;
}

/** Two marks stand on one line when their vertical ranges share at least half of the lower one's height. */
function sameRow(a: PlacedMark, b: PlacedMark): boolean {
  if ((a.page ?? 0) !== (b.page ?? 0)) return false;
  const shared = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return shared >= Math.min(a.height, b.height) / 2;
}

/**
 * By page, then row by row from the top, left to right within a row; marks at the same spot keep the order they were
 * made in. A mark joins a row only if it is on one line with every mark in it: a chain of overlaps, or a tall box
 * around several lines, does not pull lines that are apart into one row.
 */
export function readingOrder(marks: readonly PlacedMark[]): string[] {
  const rows: PlacedMark[][] = [];
  for (const mark of [...marks].sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.y - b.y)) {
    const row = rows[rows.length - 1];
    if (row?.every((other) => sameRow(other, mark))) row.push(mark);
    else rows.push([mark]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x).map((m) => m.id));
}

/** The mark before or after `current`, round the ends. From no mark: the first or the last. */
export function stepMark(order: readonly string[], current: string | null, delta: 1 | -1): string | null {
  const at = current === null ? -1 : order.indexOf(current);
  const from = at === -1 && delta === -1 ? 0 : at;
  return order.length ? order[(from + delta + order.length) % order.length]! : null;
}

/** What to show once `deleted` is gone: the next mark that is still there, else the previous one. */
export function afterDelete(order: readonly string[], deleted: string, alive: (id: string) => boolean = () => true): string | null {
  const at = order.indexOf(deleted);
  if (at === -1) return null;
  const left = (id: string) => id !== deleted && alive(id);
  return order.slice(at + 1).find(left) ?? order.slice(0, at).reverse().find(left) ?? null;
}

/** The space kept between the document's end and what covers the desk's bottom. */
const END_GAP = 16;

/**
 * The room the document needs at its end, so that it can be scrolled clear of what covers the desk's bottom: a panel
 * or a line that starts at `coverTop`, over a desk that ends at `deskBottom`. None when nothing of the desk is covered.
 */
export function endRoom(deskBottom: number, coverTop: number): number {
  const covered = deskBottom - coverTop;
  return covered > 0 ? Math.ceil(covered + END_GAP) : 0;
}

/**
 * How far to scroll (along one axis) so that `from`-`to` lies inside `viewFrom`-`viewTo`: nothing when it does, else the
 * least that gets it there. Something longer than the view shows its start.
 */
export function leastScroll(from: number, to: number, viewFrom: number, viewTo: number): number {
  if (from < viewFrom) return from - viewFrom;
  if (to > viewTo) return Math.min(to - viewTo, from - viewFrom);
  return 0;
}
