/**
 * Icon set of the studio (direction E, "Space"): a typed port of `ICONS` in the prototype's kit.js.
 *
 * The eight tool icons carry the marker's own language: a soft wide glow (`.gl`, drawn under the
 * crisp main stroke). Utilities are plain 1.6 px line icons. Everything strokes with `currentColor`.
 */

import type { ReactElement, ReactNode } from "react";

export type IconName =
  | "select"
  | "rect"
  | "ellipse"
  | "polygon"
  | "freehand"
  | "text"
  | "marker"
  | "unmarker"
  | "undo"
  | "redo"
  | "sun"
  | "moon"
  | "export"
  | "sidebar"
  | "marks"
  | "close"
  | "trash"
  | "chev"
  | "chevup"
  | "file"
  | "open"
  | "plus"
  | "zoomin"
  | "zoomout"
  | "find"
  | "data"
  | "keys"
  | "fill"
  | "list"
  | "single"
  | "up"
  | "down"
  | "fx"
  | "save"
  | "pen"
  | "copy"
  | "check"
  | "textframe"
  | "left"
  | "rows"
  | "right"
  | "x"
  | "fit"
  | "more";

/** Plain line icon. */
const I = (d: ReactNode): ((className?: string) => ReactElement) => (className) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    width={20}
    height={20}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {d}
  </svg>
);

/** Tool icon: a soft wide glow under a crisp main stroke. */
const G = (d: ReactNode): ((className?: string) => ReactElement) => (className) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    width={20}
    height={20}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <g className="gl" strokeWidth={5.2}>
      {d}
    </g>
    {d}
  </svg>
);

const ICONS: Record<IconName, (className?: string) => ReactElement> = {
  select: G(<path d="M6 3.8l12.2 7.6-5.5 1.5L10 18.6z" />),
  rect: G(<rect x="4" y="6" width="16" height="12" rx="2.8" />),
  ellipse: G(<ellipse cx="12" cy="12" rx="8.2" ry="5.4" transform="rotate(-18 12 12)" />),
  polygon: G(
    <>
      <path d="M12 4l7.6 5.5-2.9 9H7.3l-2.9-9z" />
      <circle cx="12" cy="4" r=".9" fill="currentColor" />
      <circle cx="19.6" cy="9.5" r=".9" fill="currentColor" />
      <circle cx="16.7" cy="18.5" r=".9" fill="currentColor" />
      <circle cx="7.3" cy="18.5" r=".9" fill="currentColor" />
      <circle cx="4.4" cy="9.5" r=".9" fill="currentColor" />
    </>,
  ),
  freehand: G(<path d="M3.5 15.5c2-6.5 4-8.5 5.5-6.5s-.8 7 1.8 7.2 3.2-6.4 5-6.2c1.6.2 1.4 3.2 4.2 3.4" />),
  text: G(<path d="M5 7V5.2h14V7M12 5.2v13.6M9 18.8h6" />),
  marker: G(
    <>
      <path d="M14.8 3.6l4.6 4.6-7.2 7.2H7.6v-4.6z" />
      <path d="M4 19.7c1.2-1.4 2.4-1.4 3.6 0s2.4 1.4 3.6 0 2.4-1.4 3.6 0 2.4 1.4 3.6 0" />
    </>,
  ),
  unmarker: G(
    <>
      <path d="M20 20.5H10L4.6 15.1a1.8 1.8 0 010-2.5l8-8a1.8 1.8 0 012.5 0l4.3 4.3a1.8 1.8 0 010 2.5l-6.8 6.8" />
      <path d="M8.2 10.9l6.5 6.5" />
    </>,
  ),
  undo: I(
    <>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 010 11H11" />
    </>,
  ),
  redo: I(
    <>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 000 11H13" />
    </>,
  ),
  sun: I(
    <>
      <circle cx="12" cy="12" r="3.8" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
    </>,
  ),
  moon: I(<path d="M19.5 14.2A7.8 7.8 0 019.8 4.5a7.8 7.8 0 109.7 9.7z" />),
  export: I(
    <>
      <path d="M12 15V4M7.5 8.2L12 3.8l4.5 4.4" />
      <path d="M5 13.5V19a1.5 1.5 0 001.5 1.5h11A1.5 1.5 0 0019 19v-5.5" />
    </>,
  ),
  sidebar: I(
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="3.5" />
      <path d="M9.5 5v14" />
    </>,
  ),
  marks: I(
    <>
      <path d="M4 7.5l8-3.8 8 3.8-8 3.8z" />
      <path d="M4 12l8 3.8 8-3.8" />
      <path d="M4 16.4l8 3.8 8-3.8" />
    </>,
  ),
  close: I(<path d="M6 6l12 12M18 6L6 18" />),
  trash: I(<path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7" />),
  chev: I(<path d="M7 10l5 5 5-5" />),
  chevup: I(<path d="M7 14l5-5 5 5" />),
  file: I(
    <>
      <path d="M6 3.5h8l4 4v13H6z" />
      <path d="M14 3.5v4h4" />
    </>,
  ),
  open: I(
    <path d="M4 7.5V18a1.5 1.5 0 001.5 1.5h13A1.5 1.5 0 0020 18V9.5A1.5 1.5 0 0018.5 8H12L10 5.5H5.5A1.5 1.5 0 004 7z" />,
  ),
  plus: I(<path d="M12 5v14M5 12h14" />),
  zoomin: I(
    <>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="M15 15l4.5 4.5M10.5 8v5M8 10.5h5" />
    </>,
  ),
  zoomout: I(
    <>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="M15 15l4.5 4.5M8 10.5h5" />
    </>,
  ),
  find: I(
    <>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="M15 15l4.5 4.5" />
    </>,
  ),
  data: I(<path d="M9 6.5L4.5 12 9 17.5M15 6.5l4.5 5.5-4.5 5.5" />),
  keys: I(
    <>
      <rect x="3.5" y="6.5" width="17" height="11" rx="2" />
      <path d="M7 10h.01M10.5 10h.01M14 10h.01M17.5 10h.01M8 14h8" />
    </>,
  ),
  fill: I(
    <>
      <path d="M6 11l6-6.5 6 6.5-6 6.5z" />
      <path d="M19.5 14.5s1.4 1.8 1.4 2.8a1.4 1.4 0 11-2.8 0c0-1 1.4-2.8 1.4-2.8z" />
    </>,
  ),
  list: I(<path d="M5 7h14M5 12h14M5 17h14" />),
  single: I(<rect x="6.5" y="4.5" width="11" height="15" rx="1" />),
  up: I(<path d="M12 18V6M7 11l5-5 5 5" />),
  down: I(<path d="M12 6v12M7 13l5 5 5-5" />),
  fx: I(
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>,
  ),
  save: I(
    <>
      <path d="M5 4.5h11l3 3V19a1 1 0 01-1 1H6a1 1 0 01-1-1z" />
      <path d="M8 4.5v5h7v-5M8 20v-6h8v6" />
    </>,
  ),
  pen: I(
    <>
      <path d="M5 19l.9-3.8L16.4 4.7a1.6 1.6 0 012.3 0l.6.6a1.6 1.6 0 010 2.3L8.8 18.1z" />
      <path d="M14.5 6.8l2.7 2.7" />
    </>,
  ),
  copy: I(
    <>
      <rect x="8.5" y="8.5" width="10" height="11" rx="1.5" />
      <path d="M15.5 8.5V6A1.5 1.5 0 0014 4.5H7A1.5 1.5 0 005.5 6v9A1.5 1.5 0 007 16.5h1.5" />
    </>,
  ),
  check: I(<path d="M5.5 12.5l4.2 4.2 8.8-9.4" />),
  textframe: I(
    <>
      <path d="M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2" />
      <path d="M8 9.5h8M8 14.5h5" />
    </>,
  ),
  left: I(<path d="M15 6l-6 6 6 6" />),
  right: I(<path d="M9 6l6 6-6 6" />),
  /** a list with its bullets */
  rows: I(
    <>
      <path d="M9 7h11M9 12h11M9 17h11" />
      <path d="M4.5 7h.01M4.5 12h.01M4.5 17h.01" strokeWidth={2.4} />
    </>,
  ),
  x: I(<path d="M7 7l10 10M17 7L7 17" />),
  fit: I(<path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />),
  more: I(<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth={2.8} />),
};

/** The bare 24 x 24 `<svg>` of an icon, sized by the surrounding CSS (`.gb svg{width:19px}` ...). */
export function Icon(props: { name: IconName; className?: string }): ReactElement {
  return ICONS[props.name](props.className);
}

/** The little sketch of the empty shapes list: a few text lines, a marker stroke and a wave. */
export function EmptyArt(): ReactElement {
  return (
    <svg className="eart" viewBox="0 0 84 56" fill="none" aria-hidden="true" focusable="false">
      <rect x="8" y="8" width="42" height="5" rx="2.5" fill="currentColor" opacity=".38" />
      <rect x="12" y="20" width="62" height="12" rx="6" fill="#f5b800" opacity=".6" />
      <rect x="8" y="22.5" width="52" height="5" rx="2.5" fill="currentColor" opacity=".7" />
      <rect x="8" y="39" width="30" height="5" rx="2.5" fill="currentColor" opacity=".38" />
      <path
        d="M46 49c2.2-2.4 4.4-2.4 6.6 0s4.4 2.4 6.6 0 4.4-2.4 6.6 0 4.4 2.4 6.6 0"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        opacity=".8"
      />
    </svg>
  );
}

/** The wordmark glyph: a rounded square with a marker squiggle (`.wm svg` in the sidebar header). */
export function Logo(props: { className?: string }): ReactElement {
  return (
    <svg className={props.className} viewBox="0 0 22 22" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="dl-logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd0e6" />
          <stop offset="1" stopColor="#ffb8a3" />
        </linearGradient>
      </defs>
      <rect width="22" height="22" rx="7" fill="url(#dl-logo-g)" />
      <path
        d="M4.5 14.5c2-5.2 3.8-6.2 5-3.6 1 2.2 1.4 4.4 3.2 2.8 1.6-1.6 2.2-5.6 4.8-4"
        fill="none"
        stroke="#5a2a4e"
        strokeWidth={1.9}
        strokeLinecap="round"
      />
    </svg>
  );
}
