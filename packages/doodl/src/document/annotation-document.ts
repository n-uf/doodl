/**
 * AnnotationDocument: the whole document of a host with several pages (core, no DOM).
 *
 * It is `DocumentCore` (marks, selection, tool, gestures, history, events: see there)
 * plus what only such a host calls: saving and loading, the shape queries, `updateShapes`,
 * `amendTransaction`, removing a page, the marker fields, locate and ping with their
 * queue, and the commands of the extended keys (select all, nudge). The one-page `createDoodl` facade runs on the core alone, so nothing in this
 * file is in its bundle.
 */

import { makeEnvelope, readState, readStateJSON } from "../drivers/state-format";
import { getShapeBounds } from "../shapes/common/dispatch";
import type { DrawShape } from "../shapes/common/types/shape";
import { DEFAULT_MARKER_SETTINGS, type MarkerSettings } from "../shapes/text-highlight/render";
import { isPersisted } from "../types/behavior";
import type { Bounds } from "../types/geometry";
import type { DrawingState, ShapeUpdate } from "../types/state";
import { DocumentCore, documentKeepsHistory, reportListenerError, type IdWarning } from "./document-core";
import { runDocumentCommand } from "./document-commands";
import { deepEqual, DocumentHistory } from "./document-history";
import {
  type AnnotationDocumentOptions,
  type DocShape,
  type DocumentCommand,
  type DocumentPageView,
  type DocumentPingOptions,
  type DocumentTransaction,
  type MarkerSettingsInput,
  type OwnMarkerSettings,
  type PageId,
  type PageIdInput,
  type PageSize,
  type TransactionBuilder,
  type TransactionPatch,
  type TransactOptions,
  toPageId,
} from "./types";

export { documentKeepsHistory, reportListenerError };

const MAX_PENDING_PINGS_PER_PAGE = 20;

/** One mark goes to a view as a string (as before), several as an array. */
function pingTarget(ids: string[]): string | string[] {
  return ids.length === 1 ? ids[0]! : ids;
}

const MARKER_KEYS = Object.keys(DEFAULT_MARKER_SETTINGS) as (keyof MarkerSettings)[];

/**
 * A document's own marker fields with an input applied: a finite number sets a field,
 * `null` clears it (it follows the default again), anything else is ignored. Gives
 * `null` when no own field is left.
 */
function mergeOwnMarkerSettings(
  base: OwnMarkerSettings | null,
  input: MarkerSettingsInput
): OwnMarkerSettings | null {
  // plain JS may pass undefined: nothing to apply, the fields stay as they are
  if (input == null) return base;
  const next: Partial<MarkerSettings> = { ...base };
  for (const key of MARKER_KEYS) {
    const value = input[key];
    if (value === null) delete next[key];
    else if (typeof value === "number" && Number.isFinite(value)) next[key] = value;
  }
  return Object.keys(next).length > 0 ? next : null;
}

/** A loaded mark with no page to be on yet, and where it stood in the file (`at` marks in). */
interface HeldMark {
  shape: DrawShape;
  /** The page it is held for (the page it names, or `options.pageId` of the load), or null when it has none. */
  page: PageId | null;
  at: number;
}

export class AnnotationDocument extends DocumentCore {
  /** The core's own field, as the kind this class gives it. */
  declare protected readonly history: DocumentHistory;
  /**
   * Marks of a loaded `doodl.state` that have no page to be on, with the page they are
   * held for: the page they name, or `options.pageId` of the load for a mark that names
   * none (`null` when it has neither: those stay until the next load). Not drawn, not
   * selectable, not in the history; they are placed when `definePage` defines their
   * page and written back as loaded, in place, by `getState`. The one exception: when
   * the file is written with page ids, a mark that was held through `options.pageId`
   * (it named no page itself) is written with that page, so a later load puts it back there.
   */
  private held: HeldMark[] = [];
  private readonly warned = new Set<string>();
  private readonly warnFn: (message: string) => void;
  private _markerSettings: OwnMarkerSettings | null;
  private readonly pendingPings = new Map<
    PageId,
    { ids: string[]; options?: DocumentPingOptions }[]
  >();

  constructor(options: AnnotationDocumentOptions = {}) {
    super(options, new DocumentHistory(options.history));
    this.warnFn =
      options.warn ??
      ((m) => {
        if (typeof process !== "undefined" && process.env?.NODE_ENV === "production") return;
        console.warn(`[doodl] ${m}`);
      });
    this._markerSettings = options.markerSettings
      ? mergeOwnMarkerSettings(null, options.markerSettings)
      : null;
    for (const p of options.pages ?? []) this.definePage(p.id, p);
    if (options.initialShapes) {
      for (const [pageId, shapes] of options.initialShapes) {
        this.setPageShapes(pageId, shapes, { origin: "init" });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Warnings
  // ---------------------------------------------------------------------------

  /** Once per `key`. */
  private warnOnce(key: string, message: string): void {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.warnFn(message);
  }

  protected override warn(about: IdWarning, id: string, page?: PageId, other?: PageId): void {
    switch (about) {
      case "add":
        return this.warnOnce(
          `add:${id}`,
          `add(): selectable id "${id}" already exists on page ${other}; updating that mark instead of adding a duplicate on page ${page}`
        );
      case "duplicate":
        return this.warnOnce(
          `dup:${id}`,
          `duplicate selectable shape id "${id}" on pages ${other} and ${page}; ids must be unique per document`
        );
      case "select":
        return this.warnOnce(`sel:${id}`, `select(): "${id}" is not a selectable mark in this document; dropped`);
      case "sync":
        return this.warnOnce(`dupsync:${page}:${id}`, `setPageShapes(${page}): duplicate id "${id}" ignored`);
    }
  }

  // ---------------------------------------------------------------------------
  // Pages
  // ---------------------------------------------------------------------------

  /**
   * Register a page (or update its size). The first page becomes the active page. Marks of
   * a loaded state that were held for this page (that name it) are placed on it now (a
   * host sync: no history), and only those.
   */
  override definePage(id: PageIdInput, size: PageSize): void {
    super.definePage(id, size);
    this.placeHeld(toPageId(id));
  }

  private placeHeld(pageId: PageId): void {
    if (this.held.length === 0) return;
    // only the marks held for this page: the ones that name it, and the ones a load held
    // for it through `options.pageId`. Marks that name no page and were loaded with no
    // page to go to stay held (a lazy host defines its pages one at a time, so a page
    // defined later takes nothing it was not named for).
    const takes = (h: HeldMark): boolean => h.page === pageId;
    const place = this.held.filter(takes).map((h) => h.shape);
    if (place.length === 0) return;
    this.held = this.held.filter((h) => !takes(h));
    const have = new Set(this.getPageShapes(pageId).map((s) => s.id));
    const fresh = place.filter((s) => !have.has(s.id));
    this.setPageShapes(pageId, [...this.getPageShapes(pageId), ...fresh], { origin: "host" });
  }

  /** The registered pages, then the pages that only hold marks (a removed page keeps its marks). */
  private knownPageIds(): PageId[] {
    const all = [...this.pages.keys()];
    for (const [pid, list] of this.store) {
      if (!this.pages.has(pid) && list.length > 0) all.push(pid);
    }
    return all;
  }

  /**
   * Unregister a page. Its marks and the history stay (so re-registering the page
   * restores everything) unless `discardShapes` is set, which empties the page as a
   * host sync (no history) and forgets it.
   */
  removePage(id: PageIdInput, options: { discardShapes?: boolean } = {}): void {
    const pageId = toPageId(id);
    this.pages.delete(pageId);
    if (options.discardShapes) {
      // the page is going for good: a gesture on it is cancelled, not settled (no entry
      // for marks that are about to be forgotten)
      if (this.session?.pageId === pageId) this.session.cancel();
      this.setPageShapes(pageId, [], { origin: "host" });
      // the page's marks are gone for good: its patches leave the history too
      if (this.history.dropPage(pageId)) {
        this.emit("historyChange", this.toldHistory(this.historyState()));
      }
      this.store.delete(pageId);
      // the version entry stays: a page version only ever increases, so a view
      // that saw version N never sees N again for different content
      this.pendingPings.delete(pageId);
    }
    if (this.activePageId === pageId) {
      const next = this.pages.keys().next();
      this.setActivePage(next.done ? null : next.value);
    }
  }

  /** Registered page ids, in registration order. */
  getPageIds(): PageId[] {
    return [...this.pages.keys()];
  }

  // ---------------------------------------------------------------------------
  // Shapes (read)
  // ---------------------------------------------------------------------------

  getAllShapes(): DocShape[] {
    const all: DocShape[] = [];
    for (const list of this.store.values()) all.push(...list);
    return all;
  }

  getShape(id: string): DocShape | undefined {
    const pid = this.pageOf(id);
    return pid === undefined ? undefined : this.getPageShapes(pid).find((s) => s.id === id);
  }

  // ---------------------------------------------------------------------------
  // Saving and loading
  // ---------------------------------------------------------------------------

  /**
   * The document as a `doodl.state` (the file format of `exportJSON`): the persisted
   * marks only (temporary ones, such as search highlights, are not part of a saved
   * drawing), in page order, in the same envelope `Doodl.getState` writes.
   *
   * `pageId` is optional on a saved mark. A document of exactly one registered page, and
   * no removed page that holds marks, writes its marks without it, so its file is the file
   * `Doodl` writes today (unless it still holds a mark that has no page, which makes it a
   * several-page file); any other document writes each mark's `pageId`, so a removed page's
   * marks go back to it. Pass `pageIds` to choose. Page sizes are not saved: a host defines
   * its pages itself. `createdAt` and `modifiedAt` are both the time of the call.
   *
   * Every page that holds marks is written, registered or not (a removed page keeps its
   * marks), registered pages first. Marks that were loaded with no page to be on (held, see
   * `setState`) are written back as they were loaded, each where it stood in the file (after
   * as many marks as preceded it there, as far as the document still has them). One
   * exception: a mark held for `options.pageId` of the load (it named no page) is written
   * with that page when the file names pages, so a later load puts it back there.
   */
  getState(options: { pageIds?: boolean } = {}): DrawingState {
    const known = this.knownPageIds();
    // while any mark is held the file is not a one-page file: the marks placed keep their
    // pageId, or a later load could not tell their pages. The file is bare only when
    // exactly one page is registered, no other page holds marks (`known` also counts a
    // removed page that does; the load rule counts registered pages) and nothing is held.
    const withPageId =
      options.pageIds ??
      !(this.pages.size === 1 && known.length === 1 && this.held.length === 0);
    const shapes: DrawShape[] = [];
    for (const pid of known) {
      for (const shape of this.getPageShapes(pid)) {
        if (!isPersisted(shape.behavior)) continue;
        if (withPageId) shapes.push(shape);
        else {
          const { pageId: _page, ...bare } = shape;
          shapes.push(bare as DrawShape);
        }
      }
    }
    // held marks go back where they stood in the file: after as many marks as preceded them
    let all = shapes;
    if (this.held.length > 0) {
      // a mark held through `options.pageId` names its page when the file names pages (a
      // mark that named its own page is written byte for byte). "Names no page" is the
      // load's test: anything but a string or a number (`null` included) counts as none.
      const out = (m: HeldMark): DrawShape => {
        const named = (m.shape as { pageId?: unknown }).pageId;
        const namesPage = typeof named === "string" || typeof named === "number";
        return withPageId && m.page !== null && !namesPage
          ? ({ ...m.shape, pageId: m.page } as DrawShape)
          : m.shape;
      };
      all = [];
      let h = 0;
      for (let i = 0; i <= shapes.length; i++) {
        while (h < this.held.length && this.held[h]!.at <= i) all.push(out(this.held[h++]!));
        if (i < shapes.length) all.push(shapes[i]!);
      }
    }
    const now = new Date(this.now()).toISOString();
    return makeEnvelope(all, { createdAt: now, modifiedAt: now });
  }

  /** `stateChange` carries the document as a file, built only when someone listens. */
  protected override statePayload(): DrawingState | null {
    return this.listeners.get("stateChange")?.size ? this.getState() : null;
  }

  /** `getState()` as JSON text (what `Doodl.exportJSON` writes for one page). */
  exportJSON(options: { pageIds?: boolean } = {}): string {
    return JSON.stringify(this.getState(options), null, 2);
  }

  /**
   * Load a saved `doodl.state`, read like `Doodl.setState`: an earlier file is converted,
   * invalid marks are dropped (and warned about), a file from a newer doodl throws a
   * `StateError`, and the bounds policy is not applied.
   *
   * Each mark goes to the page its `pageId` names. A mark that names none goes to
   * `options.pageId`, else to the only page of a document that has exactly one
   * registered page now. A mark that names a page that is not defined here, or that has
   * no page to go to, is held (counted in `unplaced`): it is not drawn, not selectable
   * and not in the history, and `getState` writes it back as it was loaded, in its place.
   * `definePage` places the marks held for the page it defines, and only those: a host
   * that defines its pages one at a time never gets another page's marks (its file loses
   * nothing). A mark that names no page is held for `options.pageId` when that page is
   * not defined yet, and placed when it is; with neither an option nor one page it stays
   * held until the next load. To have such marks drawn, define the page before loading,
   * or load with `{ pageId }`. A load replaces the held marks wholesale.
   * On every page that holds marks the persisted marks are replaced by the loaded ones
   * and the temporary ones stay (a loaded mark wins over a temporary one with its id).
   * The whole load is one host sync (`setShapesByPage`: `origin: "host"`, no history, the
   * selection of surviving marks kept, one event set, nothing fired when nothing
   * changes), so a gesture on a page is committed first.
   */
  setState(
    state: unknown,
    options: { pageId?: PageIdInput } = {}
  ): { version: number; dropped: number; unplaced: number } {
    const read = readState(state);
    return this.loadState(read.state, read.version, read.dropped, options);
  }

  /** `setState` of a JSON text (as `Doodl.importJSON`); `StateError` for text that is not JSON. */
  importJSON(
    json: string,
    options: { pageId?: PageIdInput } = {}
  ): { version: number; dropped: number; unplaced: number } {
    const read = readStateJSON(json);
    return this.loadState(read.state, read.version, read.dropped, options);
  }

  private loadState(
    state: DrawingState,
    version: number,
    dropped: number,
    options: { pageId?: PageIdInput }
  ): { version: number; dropped: number; unplaced: number } {
    if (dropped > 0) {
      this.warnFn(`state: ${dropped} invalid shape${dropped === 1 ? "" : "s"} left out`);
    }
    const known = this.knownPageIds();
    // "the only page" counts registered pages: a removed page that still holds marks does not
    const only = this.pages.size === 1 ? this.pages.keys().next().value : undefined;
    const fallback = options.pageId !== undefined ? toPageId(options.pageId) : only;
    const loaded = new Map<PageId, DrawShape[]>();
    const held: HeldMark[] = [];
    let placed = 0;
    const into = (pid: PageId, shape: DrawShape): void => {
      const list = loaded.get(pid);
      if (list) list.push(shape);
      else loaded.set(pid, [shape]);
      placed++;
    };
    for (const shape of state.shapes) {
      const named = (shape as { pageId?: unknown }).pageId;
      const pid =
        typeof named === "string" || typeof named === "number" ? toPageId(named) : fallback;
      // A mark that names a page goes to that page, if it is defined here; a mark that
      // names none goes to `options.pageId`, else to the only registered page. A mark whose
      // page is not defined stays held: a host that defines its pages one at a time must
      // not get another page's marks.
      if (pid !== undefined && known.includes(pid)) into(pid, shape);
      else {
        // no page to be on: kept where it stands in the file (after `placed` marks),
        // placed when `definePage` defines the page it is held for (the page it names, or
        // `options.pageId`), written back as it is
        held.push({ shape, page: pid ?? null, at: placed });
      }
    }
    const unplaced = held.length;
    // a load replaces the held marks wholesale, and every page that holds marks
    const entries: [PageId, DrawShape[]][] = [];
    for (const pid of known) {
      const mine = loaded.get(pid) ?? [];
      const ids = new Set(mine.map((s) => s.id));
      const kept = this.getPageShapes(pid).filter((s) => !isPersisted(s.behavior) && !ids.has(s.id));
      entries.push([pid, [...mine, ...kept]]);
    }
    this.held = held;
    this.setShapesByPage(entries, { origin: "host" });
    return { version, dropped, unplaced };
  }

  // ---------------------------------------------------------------------------
  // Marker fields
  // ---------------------------------------------------------------------------

  /**
   * The marker fields (how text highlights look) this document sets itself, or
   * `null` when it sets none (`null` is the one value for "follow the default", here,
   * in the setter and in the event). Only its own fields are stored: every other
   * field is the page-wide default (`setMarkerSettings` of the package) as it is
   * when drawing, so a later change of that default shows. The view puts these
   * fields in the render context for each render, and the painter resolves them over
   * the default. The same object is returned until they change.
   */
  get markerSettings(): OwnMarkerSettings | null {
    return this._markerSettings;
  }

  /**
   * Set this document's own marker fields: a finite number sets a field, `null`
   * for a field makes it follow the default again, and `null` for all of it clears
   * every field (anything else is ignored). Redraws every view, then fires
   * `markerSettingsChange` with the own fields (`null` when none are left),
   * when something changed. Other documents are not affected.
   */
  setMarkerSettings(settings: MarkerSettingsInput | null): void {
    const prev = this._markerSettings;
    const next = settings === null ? null : mergeOwnMarkerSettings(prev, settings);
    if (MARKER_KEYS.every((k) => prev?.[k] === next?.[k])) return;
    this._markerSettings = next;
    this.invalidate([...this.views.keys()]);
    this.emit("markerSettingsChange", next);
  }

  // ---------------------------------------------------------------------------
  // Selection
  // ---------------------------------------------------------------------------

  isSelected(id: string): boolean {
    return this.selection.has(id);
  }

  /** Marks of the selection on one page. */
  getSelectedOnPage(pageId: PageIdInput): DocShape[] {
    const pid = toPageId(pageId);
    return this.getPageShapes(pid).filter((s) => this.selection.has(s.id));
  }

  // ---------------------------------------------------------------------------
  // Mutations
  // ---------------------------------------------------------------------------

  /**
   * Update several marks, on any pages, as ONE transaction (a style bar restyling a
   * selection, a text edit): one history entry, one `shapesChange` per touched page
   * and one `change`; the selection stays. Each update is merged into the mark as it
   * stands, so updates of one id apply in order. An unknown id is skipped, an update
   * cannot change a mark's id, type or page, and a call that changes no mark makes no
   * entry and fires nothing (the result is null, as it is for a read-only document).
   * Only tracked marks make an entry. The document does no bounds policy and reads no
   * text layer: a caller that needs either passes the finished mark as the update.
   *
   * An id that is on two pages (backdrops may repeat an id) updates the first match,
   * the page `pageOf` gives. If an update throws (a getter on the patch), the call
   * changes nothing, makes no entry and fires nothing; inside `transact` it joins that
   * transaction's fate (the outer function's throw discards it too).
   *
   * During a gesture that moves or edits a mark an update changes, the gesture is
   * settled first (see `transact`), and then the update is merged into the mark as
   * the gesture left it, so a restyle of a mark being moved keeps the move. A
   * `transact` that changes the same marks composes the same way, by field.
   */
  updateShapes(
    updates: readonly ShapeUpdate[],
    options: TransactOptions & { label?: string } = {}
  ): DocumentTransaction | null {
    // The marks are settled first, so an update lands on the marks as the gesture left
    // them (a restyle of a mark that is being moved keeps the move). Only an update that
    // changes a mark settles.
    const g = this.session;
    const edited = g && !this.builder && !this.readOnly ? this.editedIds(g) : null;
    let settled = false;
    if (g && edited && updates.some((u) => this.updateChangesEdited(u, edited))) {
      this.settleGesture(g);
      settled = true;
    }
    try {
      return this.transact(
        options.label ?? "Update",
        (tx) => {
          for (const { id, updates: patch } of updates) {
            const base = tx.get(id);
            if (!base) continue;
            tx.update({ ...base, ...patch, id, type: base.type, pageId: base.pageId } as DrawShape);
          }
        },
        options
      );
    } finally {
      if (settled) this.announceSettled();
    }
  }

  private updateChangesEdited(u: ShapeUpdate, edited: ReadonlySet<string>): boolean {
    const base = edited.has(u.id) ? this.getShape(u.id) : undefined;
    return !!base && !deepEqual(base, { ...base, ...u.updates, id: base.id, type: base.type, pageId: base.pageId });
  }

  /**
   * Attach derived changes to the latest history entry (for example linked search
   * highlights for a new mark), so one undo removes both and one redo restores both.
   * Refused (false) for any id that is not the latest entry, including one already
   * undone. Amended patches bypass the tracked-only filter. Emits one `shapesChange`
   * per touched page carrying the same transaction id. A document made with
   * `history: false` has no entry to amend: always false, nothing changes.
   */
  amendTransaction(
    transactionId: number,
    patch: TransactionPatch | ((tx: TransactionBuilder) => void)
  ): boolean {
    const top = this.history.topUndo();
    if (!top || top.id !== transactionId) return false;
    const builder = this.newBuilder();
    if (typeof patch === "function") {
      patch(builder);
    } else {
      for (const a of patch.add ?? []) builder.add(a.pageId, a.shape);
      for (const u of patch.update ?? []) {
        if ("shape" in u) builder.update(u.shape, u.pageId);
        else builder.update(u);
      }
      for (const r of patch.remove ?? []) {
        if (typeof r === "string") builder.remove(r);
        else builder.remove(r.id, r.pageId);
      }
    }
    const selectionBefore = this.selection.ids();
    const { patches, pages } = builder.staging.finish();
    // nothing to amend: no shape changed and the patch did not touch the selection
    if (pages.size === 0 && !builder.selection) return true;
    this.applyPages(pages);
    const selChanged = this.selection.replace(
      this.filterSelectable(builder.selection?.ids() ?? selectionBefore)
    );
    this.history.amendLatest(transactionId, patches, this.selection.ids());
    this.flush({
      pageIds: [...pages.keys()],
      origin: "host",
      label: top.label,
      transactionId,
      selectionBefore: selChanged ? selectionBefore : null,
      historyChanged: true,
    });
    return true;
  }

  // ---------------------------------------------------------------------------
  // History
  // ---------------------------------------------------------------------------

  /** In per-page mode the next undo and redo depend on the active page. */
  protected override emitActiveChange(): void {
    super.emitActiveChange();
    if (this.history.mode === "per-page") {
      this.emit("historyChange", this.toldHistory(this.historyState()));
    }
  }

  /** Entries that can be undone (the whole stack, whatever the mode). */
  get undoCount(): number {
    return this.history.undoCount;
  }

  /** Entries that can be redone. */
  get redoCount(): number {
    return this.history.redoCount;
  }

  // ---------------------------------------------------------------------------
  // Views, locate and ping
  // ---------------------------------------------------------------------------

  /** Number of views attached to a page. */
  viewCount(pageId: PageIdInput): number {
    return this.views.get(toPageId(pageId))?.size ?? 0;
  }

  /** A queued ping for the page is delivered when a view attaches, before its first draw. */
  protected override viewAttached(pid: PageId, view: DocumentPageView): void {
    const queue = this.pendingPings.get(pid);
    if (!queue || !view.ping) return;
    this.pendingPings.delete(pid);
    for (const p of queue) {
      const live = p.ids.filter((id) => this.pageOf(id) === pid);
      if (live.length > 0) {
        try {
          view.ping(pingTarget(live), p.options);
        } catch (error) {
          reportListenerError(error);
        }
      }
    }
  }

  /**
   * Ask the host to bring a mark into view: emits `locate { id, pageId, bounds }`,
   * optionally selects it and pings it. A ping for a page with no view yet is queued
   * and played when a view attaches. Returns false for an unknown id.
   */
  locate(
    id: string,
    options: { ping?: boolean | DocumentPingOptions; select?: boolean } = {}
  ): boolean {
    const pid = this.pageOf(id);
    if (pid === undefined) {
      this.warnOnce(`loc:${id}`,`locate(): "${id}" is not in this document`);
      return false;
    }
    if (options.select) this.select([id], { origin: "host" });
    else this.setActivePage(pid);
    const shape = this.getShape(id);
    let bounds: Bounds | null = null;
    if (shape) {
      try {
        bounds = getShapeBounds(shape);
      } catch {
        bounds = null;
      }
    }
    this.emit("locate", { id, pageId: pid, bounds, ping: !!options.ping });
    if (options.ping) {
      this.ping(id, typeof options.ping === "object" ? options.ping : undefined);
    }
    return true;
  }

  /**
   * Ping a mark, or several, now if a view of its page is attached, else when
   * one attaches. The marks of one page play as one run (`timing`, `stagger`
   * and `order` of `DocumentPingOptions` apply within a page; each page plays
   * its own). Returns false when no id is in this document.
   */
  ping(target: string | readonly string[], options?: DocumentPingOptions): boolean {
    const byPage = new Map<PageId, string[]>();
    for (const id of typeof target === "string" ? [target] : new Set(target)) {
      const pid = this.pageOf(id);
      if (pid === undefined) continue;
      const list = byPage.get(pid);
      if (list) list.push(id);
      else byPage.set(pid, [id]);
    }
    if (byPage.size === 0) return false;
    for (const [pid, ids] of byPage) {
      const targets = [...(this.views.get(pid) ?? [])].filter((v) => v.ping);
      if (targets.length > 0) {
        for (const v of targets) {
          try {
            v.ping?.(pingTarget(ids), options);
          } catch (error) {
            reportListenerError(error);
          }
        }
        continue;
      }
      // Queued marks collapse: a later ping of a mark replaces its earlier one.
      const next = (this.pendingPings.get(pid) ?? [])
        .map((p) => ({ ...p, ids: p.ids.filter((id) => !ids.includes(id)) }))
        .filter((p) => p.ids.length > 0);
      next.push({ ids, options });
      if (next.length > MAX_PENDING_PINGS_PER_PAGE) next.shift();
      this.pendingPings.set(pid, next);
    }
    return true;
  }

  /** Pings waiting for a view (for tests and diagnostics). */
  pendingPingIds(pageId: PageIdInput): string[] {
    return (this.pendingPings.get(toPageId(pageId)) ?? []).flatMap((p) => p.ids);
  }

  // ---------------------------------------------------------------------------
  // Commands
  // ---------------------------------------------------------------------------

  /**
   * Run a command: `"delete"`, `"undo"`, `"redo"`, `"escape"`, `"selectAll"`,
   * `{ nudge: [dx, dy] }`. Returns true when the command did something (so a key
   * binder knows to swallow the key); false leaves it to the host.
   */
  override command(command: DocumentCommand): boolean {
    return runDocumentCommand(this, command);
  }
}

/**
 * Create a document.
 *
 * Defaults: tool `"select"`, `DEFAULT_SHAPE_STYLE`, `readOnly: false`; history mode
 * `"document"` (one ordered stack), `maxEntries` 100, `coalesceMs` 800 (entries with
 * the same coalesce key, such as an arrow-key nudge burst, merge within that window);
 * the first registered page is the active page. Arrow nudges are 1 unit, 10 with Shift
 * (the key binder passes the step to `command({ nudge })`).
 */
export function createAnnotationDocument(
  options: AnnotationDocumentOptions = {}
): AnnotationDocument {
  return new AnnotationDocument(options);
}
