"use client";

/**
 * The places that show the text under the mark: a section of the open sidebar, and a line that floats at the bottom of
 * the document where there is no sidebar. One of them shows at a time.
 */

import { useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import { Icon } from "./icons";
import { useExpand, useHeight, type MarkText } from "./use-mark-text";

const TITLE = "Text under the mark";
/** The floating line closed (studio.css `.mline-bar`) and the padding of its text. */
const LINE_H = 38;
const LINE_PAD = 20;
/** The most of the document area the opened line takes (studio.css). */
const LINE_MAX = 0.45;

const cx = (...names: (string | false)[]) => names.filter(Boolean).join(" ");

function CopyButton({ mark, className, labelled }: { mark: MarkText; className: string; labelled?: boolean }) {
  return (
    <button type="button" className={cx("mt-cp", className, mark.copied && "done")} aria-label="Copy the text" title="Copy the text" onClick={mark.copy}>
      <span className="mt-stack">
        <span className="no">
          <Icon name="copy" />
        </span>
        <span className="ok">
          <Icon name="check" />
        </span>
      </span>
      {labelled && (
        <span className="mt-stack">
          <span className="no">Copy</span>
          <span className="ok">Copied</span>
        </span>
      )}
    </button>
  );
}

/** Tells the toast how far the opened text reaches above its closed place (studio.css `--mt-lift`). */
function useLift(from: RefObject<HTMLElement | null>, lift: () => number, deps: unknown[]) {
  useLayoutEffect(() => {
    const root = from.current?.closest<HTMLElement>("#studio");
    if (!root) return;
    root.style.setProperty("--mt-lift", `${Math.max(0, Math.round(lift()))}px`);
    return () => {
      root.style.removeProperty("--mt-lift");
    };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The section above the sidebar's links: the heading with Copy, and the whole text. */
export function SidebarText({ mark, on }: { mark: MarkText; on: boolean }) {
  const [measure, height] = useHeight();
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [mark.text]);
  return (
    <section
      className={cx("sbtext", on && "on", mark.swapping && "swap")}
      id="sbtext"
      aria-label={TITLE}
      inert={!on}
      style={{ "--mt-h": `${height}px` } as CSSProperties}
    >
      <div className="sh mt-hd">
        <span>
          {TITLE}
          {mark.page !== undefined && ` · page ${mark.page}`}
        </span>
        <CopyButton mark={mark} className="clr" labelled />
      </div>
      <div className="mt-bd" ref={body}>
        <p ref={measure}>{mark.text}</p>
      </div>
    </section>
  );
}

/** One line at the bottom of the document, which opens upwards to the whole text. */
export function MarkLine({ mark, on }: { mark: MarkText; on: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { up, moving, toggle } = useExpand(on, button);
  const [measure, height] = useHeight();
  useEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [mark.text, up]);
  useLift(wrap, () => (up ? Math.min(height + LINE_PAD, (wrap.current?.clientHeight ?? 0) * LINE_MAX) - LINE_H : 0), [up, height]);

  return (
    <div className="mline" ref={wrap}>
      <div
        className={cx("mline-bar", on && "on", up && "up", mark.swapping && "swap")}
        id="mline"
        role="group"
        aria-label={TITLE}
        inert={!on}
        style={{ "--mt-h": `${height}px` } as CSSProperties}
      >
        {/* a click on the closed text opens it too; the button beside it is the control with a name */}
        <div
          className={cx("mline-bx", !up && !moving && "clamp", up && !moving && "still")}
          id="mline-text"
          ref={box}
          tabIndex={up ? 0 : undefined}
          onClick={up ? undefined : toggle}
        >
          <p ref={measure}>
            {mark.page !== undefined && <span className="mt-pg">p. {mark.page} </span>}
            {mark.text}
          </p>
        </div>
        <button
          type="button"
          ref={button}
          className="mt-b mline-cv"
          aria-label={up ? "Show one line" : "Show the whole text"}
          title={up ? "Show one line" : "Show the whole text"}
          aria-expanded={up}
          aria-controls="mline-text"
          onClick={toggle}
        >
          <Icon name="chevup" />
        </button>
        <CopyButton mark={mark} className="mt-b" />
      </div>
    </div>
  );
}
