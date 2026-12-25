"use client";

import { useDocument } from "@n-uf/doodl-react";
import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type ReactElement, type RefObject } from "react";
import { resolveRovingFocus, rovingFocusStep, type RovingItem } from "../headless/shortcuts";
import type { MarkEntry, MarkIndex, StudioController } from "../headless/types";
import { ChevronIcon, CollapseAllIcon, ExpandAllIcon } from "./icons";
import { canDeleteMark, getPageLabel, isLongMark, MarginCard, type MarginCardProps } from "./margin-card";

export type MarginOrder = "reading" | "type";

export interface MarginStreamProps extends Pick<MarginCardProps, "renderNote" | "renderActions"> {
  readonly controller: StudioController;
  /** `useMarkIndex(controller.doc, ...)`. */
  readonly index: MarkIndex;
  /** Default `"reading"`. */
  readonly defaultOrder?: MarginOrder;
  readonly onOrderChange?: (order: MarginOrder) => void;
  /** The search field. It takes the focus when the last mark is deleted. */
  readonly searchInputRef?: RefObject<HTMLInputElement | null>;
  /** The scrolling list, for `LeaderLine`. */
  readonly streamRef?: RefObject<HTMLDivElement | null>;
  readonly className?: string;
}

/** A page in reading order, or a branch of the type tree. */
interface Section {
  readonly id: string;
  readonly label: string;
  readonly isCurrent: boolean;
  readonly entries: readonly MarkEntry[];
}

const NOTHING: ReadonlySet<string> = new Set();
const EASE = "var(--dg-mid) var(--dg-ease)";

/** By text, by kind, or by page: `3`, `p3`, `page 3`. */
function createFilter(query: string): (entry: MarkEntry) => boolean {
  const page = /^(?:p|page)?\s*(\d+)$/.exec(query)?.[1];
  return ({ text, label, pageNumber }) => `${text}\n${label}`.toLowerCase().includes(query) || (page !== undefined && pageNumber === Number(page));
}

/** The marks of the document as cards, in reading order or by type. The whole list is one tab stop. */
export function MarginStream({ controller, index, defaultOrder = "reading", onOrderChange, searchInputRef, streamRef, renderNote, renderActions, className }: MarginStreamProps): ReactElement {
  const { doc, locate } = controller;
  const { selection, activePageId, readOnly } = useDocument(doc);
  const [order, setOrder] = useState(defaultOrder);
  const [text, setText] = useState("");
  /** What is not as it is by itself: groups that are closed, long cards that are open (or, with a hit far down, closed). */
  const [toggled, setToggled] = useState(NOTHING);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const ownInput = useRef<HTMLInputElement>(null);
  const ownStream = useRef<HTMLDivElement>(null);
  const input = searchInputRef ?? ownInput;
  const stream = streamRef ?? ownStream;
  const rowElements = useRef(new Map<string, HTMLElement>());
  const hasFocus = useRef(false);
  const isTree = order === "type";
  const query = useDeferredValue(text.trim().toLowerCase());

  const sections = useMemo(() => {
    const filter = createFilter(query);
    if (isTree) return index.groups.map(({ label, entries }): Section => ({ id: `group:${label}`, label, isCurrent: false, entries: entries.filter(filter) })).filter(({ entries }) => entries.length);
    const pages = new Map<string, Section & { entries: MarkEntry[] }>();
    for (const entry of index.entries.filter(filter)) {
      const { pageId, pageNumber } = entry;
      const page = pages.get(pageId) ?? { id: `page:${pageId}`, label: getPageLabel(pageNumber, "Page "), isCurrent: pageId === activePageId, entries: [] };
      page.entries.push(entry);
      pages.set(pageId, page);
    }
    return [...pages.values()];
  }, [index, query, isTree, activePageId]);

  // (a hit that the cut would hide opens the card)
  const isOpen = (entry: MarkEntry): boolean => (query !== "" && entry.text.toLowerCase().indexOf(query) > (isTree ? 12 : 100)) !== toggled.has(entry.id);
  const rows = sections.flatMap(({ id: parentId, entries }): RovingItem[] => {
    const isExpanded = !toggled.has(parentId);
    const cards = entries.map((entry) => ({ id: entry.id, parentId: isTree ? parentId : null, isExpanded: isLongMark(entry, isTree) ? isOpen(entry) : undefined }));
    return isTree ? [{ id: parentId, isGroup: true, isExpanded }, ...(isExpanded ? cards : [])] : cards;
  });

  // The rows as they were tell which one took the place of one that is gone.
  const [held, setHeld] = useState<{ readonly activeId: string | null; readonly rows: readonly RovingItem[] }>({ activeId: null, rows });
  const activeId = resolveRovingFocus(rows, held.activeId, held.rows);
  if (held.rows.length !== rows.length || held.rows.some(({ id }, i) => id !== rows[i]?.id)) setHeld({ activeId, rows });

  const focusRow = (id: string | null): void => ((id !== null && rowElements.current.get(id)) || input.current)?.focus();
  const setActive = (id: string): void => setHeld({ activeId: id, rows });
  const toggle = (id: string): void =>
    setToggled((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const copy = ({ id, text: quote }: MarkEntry): void => {
    if (!quote) return;
    const done = (): void => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((was) => (was === id ? null : was)), 1500);
    };
    void navigator.clipboard?.writeText(quote).then(done, () => {});
  };
  const locateMark = ({ id, pageId }: MarkEntry): void => void locate(id, pageId);
  const remove = (entry: MarkEntry): void => {
    if (!canDeleteMark(entry, readOnly)) return;
    // The focus first: what has it is about to go, and then it would be the page's.
    focusRow(rovingFocusStep(rows, entry.id, "Delete")?.activeId ?? null);
    doc.transact("Delete", (tx) => tx.remove(entry.id), { origin: "user" });
  };

  // A row can also go without a key of the list (an undo, another person): the focus stays in the list all the same.
  useLayoutEffect(() => {
    const list = stream.current;
    if (hasFocus.current && list && !list.contains((list.getRootNode() as Document | ShadowRoot).activeElement)) focusRow(activeId);
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    const { key, target } = event;
    // (keys of a field in a note, and of a button that was clicked, are theirs)
    if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || activeId === null || target !== rowElements.current.get(activeId)) return;
    const entry = index.byId.get(activeId);
    // (a heading is a button, which makes a click of these)
    if (!entry && (key === "Enter" || key === " ")) return;
    const step = rovingFocusStep(rows, activeId, key);
    if (!step) return;
    event.preventDefault();
    const { action } = step;
    if (!action) focusRow(step.activeId);
    else if (action.type === "expand" || action.type === "collapse") toggle(action.id);
    else if (entry) ({ activate: locateMark, copy, delete: remove })[action.type](entry);
  };
  const onFocus = ({ target }: FocusEvent): void => {
    hasFocus.current = true;
    for (const [id, element] of rowElements.current) if (element.contains(target)) setActive(id);
  };
  const hold = (id: string) => (element: HTMLElement | null) => {
    if (element) rowElements.current.set(id, element);
    return () => void rowElements.current.delete(id);
  };

  const total = index.entries.length;
  const shown = sections.reduce((sum, { entries }) => sum + entries.length, 0);
  const setAll = (isExpanded: boolean): void => setToggled(new Set(isExpanded ? [] : sections.map(({ id }) => id)));
  // (it keeps its place, so nothing moves when the order is another one)
  const treeOnly: CSSProperties = { opacity: isTree ? 1 : 0, visibility: isTree ? "visible" : "hidden", transition: `opacity ${EASE}, visibility ${EASE}` };

  return (
    <div className={className ? `dg-pane ${className}` : "dg-pane"}>
      <div className="dg-stream-head">
        <div className="dg-row" style={{ minHeight: "var(--dg-hit)" }}>
          <h2 className="dg-stream-summary" aria-live="polite">
            {shown < total && `${shown} of `}
            {total} {total === 1 ? "mark" : "marks"}
          </h2>
          <div className="dg-set" style={treeOnly}>
            <button type="button" className="dg-btn dg-btn-icon" title="Expand all" aria-label="Expand all" onClick={() => setAll(true)}>
              <ExpandAllIcon />
            </button>
            <button type="button" className="dg-btn dg-btn-icon" title="Collapse all" aria-label="Collapse all" onClick={() => setAll(false)}>
              <CollapseAllIcon />
            </button>
          </div>
        </div>
        <div className="dg-row">
          <input
            ref={input}
            type="search"
            className="dg-field"
            placeholder="Search"
            aria-label="Search marks"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setToggled(NOTHING);
            }}
          />
          <div className="dg-seg" role="group" aria-label="Order">
            {(["reading", "type"] as const).map((one) => (
              <button key={one} type="button" className="dg-seg-item" aria-pressed={order === one} onClick={() => (setOrder(one), onOrderChange?.(one))}>
                {one === "type" ? "Type" : "Reading"}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div
        ref={stream}
        className="dg-stream"
        data-dg-order={order}
        role={shown ? (isTree ? "tree" : "listbox") : undefined}
        aria-label={shown ? "Marks" : undefined}
        aria-multiselectable={shown ? true : undefined}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={() => {
          hasFocus.current = false;
        }}
      >
        {sections.map(({ id, label, isCurrent, entries }) => {
          const isShown = !isTree || !toggled.has(id);
          return (
            <div key={id} className="dg-stream-section" role={isTree ? "presentation" : "group"} aria-label={isTree ? undefined : label} style={{ animation: `dg-in ${EASE}` }}>
              {isTree ? (
                <button
                  ref={hold(id)}
                  type="button"
                  className="dg-stream-group"
                  style={{ width: "100%" }}
                  role="treeitem"
                  aria-level={1}
                  aria-expanded={isShown}
                  tabIndex={id === activeId ? 0 : -1}
                  onClick={() => {
                    setActive(id);
                    toggle(id);
                  }}
                >
                  <ChevronIcon className="dg-twisty" />
                  <span className="dg-stream-group-name">{label}</span>
                  <span className="dg-count">{entries.length}</span>
                </button>
              ) : (
                <div className="dg-stream-group" role="presentation" data-dg-current={isCurrent || undefined}>
                  <span className="dg-stream-group-name">{label}</span>
                  <span className="dg-stream-group-here" aria-hidden={!isCurrent}>
                    You are here
                  </span>
                  <span className="dg-count">{entries.length}</span>
                </div>
              )}
              <div
                className="dg-stream-cards"
                role={isTree ? "group" : "presentation"}
                style={{ display: "grid", gridTemplateRows: isShown ? "1fr" : "0fr", visibility: isShown ? "visible" : "hidden", transition: `grid-template-rows ${EASE}, visibility ${EASE}` }}
              >
                <div className="dg-stream-fold" role="presentation" style={{ minHeight: 0, overflow: "hidden" }}>
                  {entries.map((entry) => (
                    <MarginCard
                      key={entry.id}
                      ref={hold(entry.id)}
                      entry={entry}
                      isTree={isTree}
                      isSelected={selection.ids.includes(entry.id)}
                      isCurrent={selection.ids.at(-1) === entry.id}
                      tabIndex={isShown && entry.id === activeId ? 0 : -1}
                      query={query}
                      readOnly={readOnly}
                      isCopied={copiedId === entry.id}
                      isExpanded={isOpen(entry)}
                      onExpandedChange={() => toggle(entry.id)}
                      onActivate={locateMark}
                      onCopy={copy}
                      onLocate={locateMark}
                      onDelete={remove}
                      renderNote={renderNote}
                      renderActions={renderActions}
                    />
                  ))}
                </div>
              </div>
            </div>
          );
        })}
        {!shown && (
          <div className="dg-empty">
            <p className="dg-empty-title">{total ? "No mark matches" : "No marks yet"}</p>
            <p className="dg-empty-text">{total ? "Try another word, a kind of mark or a page." : "What you mark or draw is listed here."}</p>
          </div>
        )}
      </div>
    </div>
  );
}
