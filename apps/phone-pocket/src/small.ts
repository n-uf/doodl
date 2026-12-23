/** The small phone: its HTML for a server or a build, its nodding, and the hint of a first visit. */

export interface SmallPhoneWords {
  /** The bubble: with the phone in its place, and while it is out. */
  bubble: string;
  bubbleOut: string;
  time: string;
}

const text = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const LINES =
  `<i></i><i></i><i></i>` +
  `<svg viewBox="0 0 40 30" fill="none"><path d="M4 20c5-14 9-16 12-10s-1 13 4 13 6-12 10-11 2 6 7 6" pathLength="1"/></svg>`;

/**
 * What goes inside the site's `<a class="pp-small">` (or button). All of it is a picture: the control's name is the
 * site's `aria-label`. Its height is `--pp-h` (small.css). `page` is the HTML of the page on its little screen, 44 x 52 at
 * that height of 114; without it there are lines of text and a stroke being drawn.
 */
export function smallPhoneHtml(words: SmallPhoneWords, page = LINES): string {
  return (
    `<span class="pp-mini" aria-hidden="true"><span class="pp-ghost"></span><span class="pp-body"><span class="pp-cut"></span>` +
    `<span class="pp-time">${text(words.time)}</span><span class="pp-page">${page}</span>` +
    `<span class="pp-foot"></span></span></span>` +
    `<span class="pp-bubble" aria-hidden="true"><i>${text(words.bubble)}</i><i>${text(words.bubbleOut)}</i></span>`
  );
}

/**
 * Lets the small phone nod and draw now and then: not while the tab is hidden, and never again once `stop` is called
 * (the phone has been used).
 */
export function startNodding(small: HTMLElement): () => void {
  const doc = small.ownerDocument;
  const sync = () => small.toggleAttribute("data-nods", !doc.hidden);
  sync();
  doc.addEventListener("visibilitychange", sync);
  return () => {
    doc.removeEventListener("visibilitychange", sync);
    small.removeAttribute("data-nods");
  };
}

export interface HintOptions {
  /** ms from now to the bubble, and how long it stays. */
  after?: number;
  hold?: number;
  /** Asked when it is due: something is open that the bubble must not cover. Then this visit has no hint. */
  blocked: () => boolean;
  /** The hint was shown: remember it, so it comes on one visit only. */
  shown: () => void;
}

/** Shows the bubble by itself once. Any press or key takes it away, so it never lies over a menu. Returns its end. */
export function startHint(small: HTMLElement, { after = 1400, hold = 5000, blocked, shown }: HintOptions): () => void {
  const doc = small.ownerDocument;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    doc.removeEventListener("visibilitychange", due);
    doc.removeEventListener("pointerdown", stop, true);
    doc.removeEventListener("keydown", stop, true);
    small.removeAttribute("data-hint");
  };
  function due() {
    if (doc.hidden) return doc.addEventListener("visibilitychange", due, { once: true });
    if (blocked()) return stop();
    small.setAttribute("data-hint", "");
    shown();
    doc.addEventListener("pointerdown", stop, true);
    doc.addEventListener("keydown", stop, true);
    timer = setTimeout(stop, hold);
  }
  timer = setTimeout(due, after);
  return stop;
}
