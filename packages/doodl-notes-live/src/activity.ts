/**
 * What people do at this moment, both ways: the person's own gestures and typing on their way out, a few times a second, and
 * those of the others, which the overlay draws (`setPeerEphemeral`, `setPeerDraftComment`).
 *
 * The overlay shows what it was given last for as long as nothing else comes. So here is who takes it away: the end of the
 * gesture, the connection's end, and a clock for someone whose browser stopped in the middle.
 *
 * Someone may work on a part of the page that is not to be seen here: a dialog that is not open, a tab that is not chosen. The
 * overlay draws nothing then, so a line at the top of the window says who does what, with the first words of the place.
 */

import type { AddonHost, DraftComment, LocalEphemeral } from "@n-uf/doodl-notes";
import { make } from "./dom";
import { elementOf, isSeen, wordsIn } from "./elements";
import { CUE_CSS } from "./styles";
import { MAX_WORDS_CHARS, packDraft, packGesture, readDraft, readGesture } from "./wire";
import type { Draft, Gesture } from "./wire";

/** A gesture is told this often at most: about 16 times a second. Only the last of what came in between is. */
export const GESTURE_MS = 60;
/** A pointer that is held still in the middle of a gesture says so this often. */
export const BEAT_MS = 2000;
/** What someone does is taken away after this long without a word from them. */
export const IDLE_MS = 5000;
/** A mark that is done stays this much longer: the note itself is on its way (see `SEND_DELAY_MS` in `session.ts`). */
export const HANDOVER_MS = 120;
/** Whether a place can be seen is looked up again after this long. */
const LOOK_MS = 500;
const FADE_MS = 160;

export interface Teller {
  gesture(entry: LocalEphemeral): void;
  draft(draft: DraftComment | null): void;
  /** Nothing is under way any more (the page went to another path, or the session ends). */
  stop(): void;
}

/** The person's own. `listened`: is anybody there to tell? */
export function createTeller(host: Pick<AddonHost, "getNotes">, listened: () => boolean, send: (message: { gesture?: Gesture | null; draft?: Draft | null }) => void): Teller {
  let next: LocalEphemeral | undefined;
  let last: Gesture | undefined;
  let rest: number | undefined;
  let beat: number | undefined;
  let over: number | undefined;
  /** The others were told of a gesture, of typing. */
  let telling = false;
  let typing: { noteId: string; words?: string | undefined } | undefined;
  let on: { selector: string; words: string | undefined } | undefined;

  function flush(): void {
    const entry = next;
    next = undefined;
    if (!entry || !listened()) return;
    const { selector } = entry.anchor;
    // (Read once for a gesture: it is said relative to one element.)
    if (on?.selector !== selector) on = { selector, words: wordsIn(elementOf(selector), MAX_WORDS_CHARS) };
    const gesture = packGesture(entry, on.words);
    if (!gesture) return;
    last = gesture;
    telling = true;
    send({ gesture });
    rest = window.setTimeout(() => {
      rest = undefined;
      flush();
    }, GESTURE_MS);
    window.clearInterval(beat);
    beat = window.setInterval(() => last && listened() && send({ gesture: last }), BEAT_MS);
  }
  function quiet(): void {
    window.clearTimeout(rest);
    window.clearTimeout(over);
    window.clearInterval(beat);
    rest = beat = over = next = last = on = undefined;
  }
  function end(): void {
    quiet();
    if (telling) send({ gesture: null });
    telling = false;
  }
  return {
    gesture(entry) {
      if (entry.phase === "cancel") return end();
      if (entry.phase === "commit") {
        // (The mark as it is in the end, also when the last one went out a moment ago: it is what stays until the note is there.)
        window.clearTimeout(rest);
        next = entry;
        flush();
        quiet();
        if (telling) over = window.setTimeout(end, HANDOVER_MS);
        return;
      }
      window.clearTimeout(over);
      next = entry;
      if (rest === undefined) flush();
    },
    draft(draft) {
      if (!draft || !listened()) {
        if (typing) send({ draft: null });
        typing = undefined;
        return;
      }
      const { noteId } = draft;
      if (typing?.noteId !== noteId) {
        const selector = placeOf(host, noteId);
        typing = { noteId, words: selector === undefined ? undefined : wordsIn(elementOf(selector), MAX_WORDS_CHARS) };
      }
      const packed = packDraft(noteId, draft.text, typing.words);
      if (packed) send({ draft: packed });
    },
    stop() {
      end();
      if (typing) send({ draft: null });
      typing = undefined;
    },
  };
}

/** The selector of the element a note is on. */
function placeOf(host: Pick<AddonHost, "getNotes">, noteId: string): string | undefined {
  const css = host.getNotes().find(({ id }) => id === noteId)?.target?.selectors.find(({ type }) => type === "CssSelector") as { value?: unknown } | undefined;
  return typeof css?.value === "string" ? css.value : undefined;
}

export interface Who {
  label: string;
  /** `#rrggbb` */
  color: string;
}

export interface Activity {
  /** What came in from this person: a gesture, or null for its end. One that does not read is the end of it. */
  gesture(peer: string, raw: unknown): void;
  draft(peer: string, raw: unknown): void;
  /** Is this person's pointer drawn with the tool in hand? (Their arrow is not, then.) */
  drawn(peer: string): boolean;
  /** Do they work on something that cannot be seen here? */
  elsewhere(peer: string): boolean;
  drop(peer: string): void;
  clear(): void;
}

interface Doing {
  timer: number;
  /** Undefined: it is not known where it is. */
  selector: string | undefined;
  seen: boolean;
  /** `seen` is looked up again after this. */
  until: number;
  words: string | undefined;
}

/** The others'. `changed`: `drawn` or `elsewhere` says something else now. */
export function createActivity(host: Pick<AddonHost, "getNotes" | "setPeerEphemeral" | "setPeerDraftComment" | "showOverPage">, who: (peer: string) => Who | undefined, changed: () => void): Activity {
  const doing = { gesture: new Map<string, Doing>(), draft: new Map<string, Doing & { noteId: string }>() };
  type What = keyof typeof doing;
  const cues = createCues(host);

  const away = { gesture: (peer: string) => host.setPeerEphemeral(peer, null), draft: (peer: string) => host.setPeerDraftComment(peer, null) };
  function end(what: What, peer: string): void {
    const one = doing[what].get(peer);
    if (!one) return;
    window.clearTimeout(one.timer);
    doing[what].delete(peer);
    away[what](peer);
    sync(peer);
  }
  /** The line at the top of the window. (Of two things one person does, the gesture.) */
  function sync(peer: string): void {
    const what = (["gesture", "draft"] as const).find((each) => doing[each].get(peer)?.seen === false);
    const person = what && who(peer);
    cues.set(peer, person && { ...person, does: what === "gesture" ? "is drawing" : "is writing", words: doing[what].get(peer)!.words });
    changed();
  }
  function look(selector: string | undefined): boolean {
    if (selector === undefined) return true;
    const element = elementOf(selector);
    return element !== undefined && isSeen(element);
  }
  /** Is the line at the top another one now? (Also when they go from one place that is not to be seen here straight to the next.) */
  const saysElse = (was: Doing | undefined, now: Doing): boolean => was?.seen !== now.seen || (!now.seen && was.words !== now.words);
  /** They still do it, at the same place (`was`) or another. Returns what is known of it. */
  function goesOn(what: What, peer: string, was: Doing | undefined, place: () => string | undefined, words: string | undefined): Doing {
    window.clearTimeout(doing[what].get(peer)?.timer);
    const timer = window.setTimeout(() => end(what, peer), IDLE_MS);
    if (was && was.until > Date.now()) return { ...was, words, timer };
    const selector = was?.selector ?? place();
    return { selector, words, timer, seen: look(selector), until: Date.now() + LOOK_MS };
  }
  return {
    gesture(peer, raw) {
      const person = who(peer);
      const gesture = person && readGesture(raw);
      if (!person || !gesture) return end("gesture", peer);
      const { words, ...entry } = gesture;
      const was = doing.gesture.get(peer);
      const { selector } = entry.anchor;
      const now = goesOn("gesture", peer, was?.selector === selector ? was : undefined, () => selector, words);
      doing.gesture.set(peer, now);
      // (Their pointer keeps their own colour, so that it is the same person's as the arrow was. The marks have theirs.)
      host.setPeerEphemeral(peer, now.seen ? { ...entry, ...person } : null);
      if (saysElse(was, now)) sync(peer);
    },
    draft(peer, raw) {
      const person = who(peer);
      const draft = person && readDraft(raw);
      if (!person || !draft) return end("draft", peer);
      const { noteId, text, words } = draft;
      const was = doing.draft.get(peer);
      const now = goesOn("draft", peer, was?.noteId === noteId ? was : undefined, () => placeOf(host, noteId), words);
      doing.draft.set(peer, { ...now, noteId });
      host.setPeerDraftComment(peer, { noteId, text, author: person.label, color: person.color });
      if (saysElse(was, now)) sync(peer);
    },
    drawn: (peer) => doing.gesture.get(peer)?.seen === true,
    elsewhere: (peer) => doing.gesture.get(peer)?.seen === false || doing.draft.get(peer)?.seen === false,
    drop(peer) {
      end("gesture", peer);
      end("draft", peer);
    },
    clear() {
      for (const what of ["gesture", "draft"] as const) for (const peer of [...doing[what].keys()]) end(what, peer);
      cues.close();
    },
  };
}

interface Cue extends Who {
  does: string;
  words: string | undefined;
}

/** The lines at the top of the window. (There is a layer over the page only while there is one. A screen reader has the list of people.) */
function createCues(host: Pick<AddonHost, "showOverPage">): { set(peer: string, cue: Cue | undefined): void; close(): void } {
  const shown = new Map<string, HTMLElement>();
  let box: HTMLElement | undefined;
  let away: (() => void) | undefined;
  const close = (): void => {
    away?.();
    box = away = undefined;
    shown.clear();
  };
  return {
    set(peer, cue) {
      let line = shown.get(peer);
      if (!cue) {
        if (!line) return;
        const gone = line;
        shown.delete(peer);
        gone.classList.add("gone");
        window.setTimeout(() => {
          gone.remove();
          if (shown.size === 0) close();
        }, FADE_MS);
        return;
      }
      if (!box) away = host.showOverPage((box = make("div", { className: "live-cues" })), CUE_CSS);
      if (!line) {
        shown.set(peer, (line = make("p", { className: "live-cue" })));
        box.append(line);
      }
      line.style.setProperty("--c", cue.color);
      line.replaceChildren(make("b", { textContent: "Different view" }), make("span", { textContent: `${cue.label} ${cue.does} on a part of the page that is not shown here${cue.words ? `: “${cue.words}”` : "."}` }));
    },
    close,
  };
}
