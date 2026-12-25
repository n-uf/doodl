/**
 * The stage: the small phone flies out of its place and grows into the real phone frame (@n-uf/phone-sim) with a live
 * page inside, a lock screen slides away, the island speaks. The settings, a card of code that changes the phone, come
 * out at one side, and the teaser at the other. `close` flies it back. Load this module on the first click; it brings its
 * own CSS.
 *
 * State is in attributes of `.pp-stage`: `data-on` (out, or on its way out), `data-back` (on its way back),
 * `data-unlocked`, `data-settled` (both sides have come in), `data-turning` (the phone is changing its shape).
 */

import "@n-uf/phone-sim/styles.css";
import "./stage.css";
import { definePhoneSimElement } from "@n-uf/phone-sim/element";
import { attachFinger, type Finger } from "@n-uf/phone-sim/touch";
import { answerFor } from "./finger-pressed";
import { PHONES, PRESETS, TURNS, flightFrom, islandBox, phoneSize, restTransform, stageLayout, type Box, type PhoneModel, type Turn } from "./geometry";
import { cuesFor, type Cue, type Line, type Moment } from "./messages";
import { escapeEndsPress } from "./press-escape";
import { createTeaser } from "./teaser";

export interface StageWords {
  lock: { time: string; text: string };
  /** The island: on opening, after the first gesture, and the line that links to `homeUrl`. */
  hello: string;
  nice: string;
  home: { before: string; name: string; after: string };
  /** The island's name for a screen reader. */
  island: string;
  /** The comment over the code. */
  code: string;
  /** The words on the other side of the phone. Without them the settings stand alone. */
  tease?: TeaserWords;
}

export interface TeaserWords {
  /** The headline: a line, or its lines. */
  title: string | readonly string[];
  /** The quiet line under it; a part may be bold. */
  text: readonly (string | { bold: string })[];
  /** The button that links to `homeUrl`. */
  get: string;
  /** A button with a command that a click copies: its name, and what it says for a moment then. */
  install?: { command: string; copy: string; copied: string };
}

export interface PhoneStageOptions {
  /** A positioned box: the phone, the settings and the teaser stay inside it. */
  host: HTMLElement;
  /** The small phone the flight starts from and ends in; nothing is laid over its place. Without a visible one the phone fades. */
  small: () => HTMLElement | null;
  words: StageWords;
  /** Where the island's line and the teaser's button go. */
  homeUrl: string;
  /** `signal`: the page sets `data-ready` on its frame once it may be seen. `load`: it may as soon as it has loaded. */
  frame: { src: string; title: string; name?: string; ready: "signal" | "load" };
  /** Listens for the visitor's first gesture in the framed page, calls `done`, and returns its end. */
  firstGesture: (win: Window, done: () => void) => () => void;
  /** Something in the framed page takes Escape before the stage does. */
  busy?: (win: Window) => boolean;
  /** Escape was pressed in the framed page: the site closes the stage. (Escape around it is the site's own.) */
  onEscape: () => void;
}

export interface PhoneStage {
  open(): void;
  close(): void;
  destroy(): void;
}

const FLY_OUT = { duration: 620, easing: "cubic-bezier(.25,1.1,.35,1)" };
const FLY_BACK = { duration: 440, easing: "cubic-bezier(.5,0,.2,1)" };
/** The lock screen leaves this long after the start, or when the page is ready if that is later. */
const LOCKED_MS = 420;
const SETTLED_MS = 1200;
/** A page that never says it is ready is shown anyway, this long after it loaded. */
const READY_FALLBACK_MS = 2500;
/** The island closes for this long between two lines. */
const BREATH_MS = 260;
/** The words of the code change, then the phone does (stage.css has the same times). */
const SWAP_MS = 130;
const TURN_MS = 520;
/** The fingertip: a dot at the very point that draws, with a light rim so that it shows on a dark page, on a soft disc. */
const FINGERTIP = {
  dot: "rgb(20 10 30 / 75%)",
  fill: "radial-gradient(circle, rgb(255 255 255 / 80%) 3px, transparent 3.5px), rgb(128 118 140 / 34%)",
  edge: "rgb(255 255 255 / 80%)",
  press: "0.8",
};

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  e.className = className;
  e.append(...children);
  return e;
}

function sameOrigin(win: Window): boolean {
  try {
    return !!win.document;
  } catch {
    return false;
  }
}

/** Escape in the framed page, unless something in there uses the key. */
function listenForEscape(win: Window, busy: () => boolean, leave: () => void): () => void {
  let used = false;
  let over = false;
  const before = (e: KeyboardEvent) => {
    if (e.key === "Escape") used = busy();
  };
  const after = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.isComposing || used) return;
    if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
    // one turn later: listeners added after this one have had the key too
    win.setTimeout(() => {
      if (!over && !e.defaultPrevented) leave();
    }, 0);
  };
  win.addEventListener("keydown", before, true);
  win.addEventListener("keydown", after);
  return () => {
    over = true;
    win.removeEventListener("keydown", before, true);
    win.removeEventListener("keydown", after);
  };
}

export function createPhoneStage(options: PhoneStageOptions): PhoneStage {
  const { host, words } = options;
  const doc = host.ownerDocument;
  const view = doc.defaultView!;
  definePhoneSimElement();

  // ── the parts ──
  const phone = el(doc, "phone-sim", "pp-phone");
  phone.fit = "none";
  phone.time = words.lock.time;
  phone.overscroll = "none";

  const homeWords = () => el(doc, "span", "pp-words", words.home.before, el(doc, "b", "", words.home.name), words.home.after);
  const ask = el(doc, "button", "pp-ask", el(doc, "span", "pp-words pp-hello", words.hello), el(doc, "span", "pp-words pp-nice", words.nice));
  ask.type = "button";
  ask.setAttribute("aria-label", words.island);
  const home = el(doc, "a", "pp-home", homeWords());
  home.href = options.homeUrl;
  home.target = "_blank";
  home.rel = "noopener";
  const island = el(doc, "div", "pp-island", ask, home);
  // the lines once more, out of sight: the island of a lying phone is as long as its words
  const measured: Record<Line, HTMLElement> = { hello: el(doc, "span", "pp-words", words.hello), nice: el(doc, "span", "pp-words", words.nice), home: homeWords() };
  const measure = el(doc, "div", "pp-measure", ...Object.values(measured));
  measure.setAttribute("aria-hidden", "true");
  const lock = el(doc, "div", "pp-lockscreen", el(doc, "span", "", words.lock.time), el(doc, "b", "", words.lock.text));
  const fly = el(doc, "div", "pp-fly", phone, el(doc, "div", "pp-clip", lock), island, measure);

  const value = (text: string) => {
    const b = el(doc, "button", "pp-value", el(doc, "span", "", `"${text}"`));
    b.type = "button";
    return b;
  };
  const presetValue = value("iphone");
  const turnValue = value("portrait");
  presetValue.classList.add("pp-preset");
  const name = (text: string) => el(doc, "span", "pp-attr", text);
  const mark = (text: string) => el(doc, "span", "pp-mark", text);
  const settings = el(
    doc,
    "div",
    "pp-code",
    el(doc, "div", "pp-note", words.code),
    el(doc, "pre", "", mark("<"), el(doc, "span", "pp-tag", "PhoneSim"), "\n  ", name("preset"), "=", presetValue, "\n  ", name("orientation"), "=", turnValue, "\n", mark("/>")),
  );
  const said = el(doc, "div", "pp-said");
  said.setAttribute("role", "status");
  /** A screen reader is told it, again too if it was the last thing it was told. */
  const announce = (text: string) => {
    said.textContent = said.textContent === text ? `${text}\u00a0` : text;
  };
  const teaser = words.tease ? createTeaser(doc, words.tease, options.homeUrl, announce) : null;
  const stage = el(doc, "div", "pp-stage", ...(teaser ? [teaser.root] : []), fly, settings, said);
  stage.inert = true;
  host.append(stage);

  // ── state ──
  let on = false;
  let model: PhoneModel = "iphone";
  let turn: Turn = "portrait";
  /** The shape the frame has: a click on the code changes `model` and `turn` a moment before the phone follows. */
  let shape: { model: PhoneModel; turn: Turn } = { model, turn };
  let flight: Animation | null = null;
  /** The small phone whose place is empty now. */
  let left: HTMLElement | null = null;
  let gestured = false;
  let speaking: Line | null = null;
  const heard = new Set<Line>();

  const calm = () => view.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const timers = () => {
    const ids = new Set<number>();
    return {
      later(ms: number, run: () => void) {
        const id = view.setTimeout(() => {
          ids.delete(id);
          run();
        }, ms);
        ids.add(id);
      },
      clear() {
        for (const id of ids) view.clearTimeout(id);
        ids.clear();
      },
    };
  };
  const flow = timers();
  const speech = timers();

  // ── layout ──
  function placeIsland(): void {
    const b = islandBox(shape.model, shape.turn, speaking && measured[speaking].offsetWidth);
    island.toggleAttribute("data-lying", shape.turn === "landscape");
    Object.assign(island.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, borderRadius: `${b.radius}px` });
  }
  /** How it was laid out last: another arrangement is moved to, never jumped to. */
  let arranged = "";
  function layout(): void {
    const room = { w: host.clientWidth, h: host.clientHeight };
    if (!room.w || !room.h) return;
    const size = phoneSize(shape.model, shape.turn);
    const at = stageLayout({
      room,
      phone: size,
      turn: shape.turn,
      settings: { w: settings.offsetWidth, h: settings.offsetHeight },
      teaser: teaser?.parts(),
      keep: placeOf(options.small()) ?? undefined,
    });
    const arrangement = JSON.stringify([at.way, at.teaser?.shown]);
    if (arranged && arranged !== arrangement) easeReshape();
    arranged = arrangement;
    Object.assign(fly.style, { width: `${size.w}px`, height: `${size.h}px`, transform: restTransform(at) });
    settings.style.transform = `translate(${Math.round(at.settings.x)}px, ${Math.round(at.settings.y)}px)`;
    if (at.teaser) teaser?.place(at.teaser);
    placeIsland();
  }
  /** Where the small phone is on the stage, or null when there is none to see. */
  function placeOf(small: HTMLElement | null): Box | null {
    const box = small?.getBoundingClientRect();
    if (!box?.width || !box.height) return null;
    const origin = stage.getBoundingClientRect();
    return { x: box.left - origin.left, y: box.top - origin.top, w: box.width, h: box.height };
  }
  /** The transform that lays the phone over the small one. */
  function overSmall(small: HTMLElement | null): string | null {
    const box = placeOf(small);
    return box && flightFrom(box, phoneSize(shape.model, shape.turn), shape.turn);
  }

  // ── the island ──
  const lineText: Record<Line, string> = { hello: words.hello, nice: words.nice, home: words.home.before + words.home.name + words.home.after };
  function hush(): void {
    if (speaking === null) return;
    const held = doc.activeElement === home;
    speaking = null;
    island.removeAttribute("data-line");
    placeIsland();
    if (held) ask.focus({ preventScroll: true });
  }
  function say({ line, hold }: Cue): void {
    const asked = doc.activeElement === ask;
    speaking = line;
    island.setAttribute("data-line", line);
    placeIsland();
    if (line === "home" && asked) home.focus({ preventScroll: true });
    if (!heard.has(line)) {
      heard.add(line);
      said.textContent = lineText[line];
    }
    if (hold === undefined) return;
    const end = () => {
      // never away from under the pointer or the focus that is about to use it
      if (line === "home" && (island.matches(":hover") || home.matches(":focus-visible"))) speech.later(1500, end);
      else hush();
    };
    speech.later(hold, end);
  }
  function play(moment: Moment): void {
    const cues = cuesFor(moment, gestured);
    if (!cues.length) return;
    speech.clear();
    for (const cue of cues) {
      speech.later(cue.at, () => {
        if (speaking === null) return say(cue);
        hush();
        speech.later(BREATH_MS, () => say(cue));
      });
    }
  }
  ask.addEventListener("click", () => play("ask"));

  // ── the framed page ──
  const frame = el(doc, "iframe", "pp-frame");
  frame.title = options.frame.title;
  if (options.frame.name) frame.name = options.frame.name;
  frame.src = options.frame.src;
  /** Ends what listens in the framed page. */
  let held: (() => void)[] = [];
  let finger: Finger | null = null;
  answerFor(frame, () => finger?.pressed === true);
  let fallback = 0;
  let gone = false;
  function letGo(): void {
    const ends = held;
    held = [];
    finger = null;
    for (const end of ends) {
      try {
        end();
      } catch {
        // the frame shows another origin's page by now, and the listeners went with the old one
      }
    }
  }
  function listenIn(win: Window): void {
    // Let go as the page is left, while its window is still its own. The browser may keep the page and bring it back
    // without a load (Back inside the frame): then all of this begins anew. That one listener stays with the page.
    win.addEventListener("pagehide", letGo);
    win.addEventListener("pageshow", onReturn);
    held.push(() => win.removeEventListener("pagehide", letGo));
    // (a page that is not HTML has a root without a style, or none)
    const root = win.document.documentElement as HTMLElement | null;
    for (const [name, value] of Object.entries(FINGERTIP)) root?.style?.setProperty(`--phone-sim-finger-${name}`, value);
    finger = attachFinger(win);
    held.push(finger.destroy);
    // before the next one: an Escape that ends a press goes no further
    held.push(escapeEndsPress(win, finger));
    held.push(listenForEscape(win, () => options.busy?.(win) ?? false, options.onEscape));
    if (gestured) return;
    let end = () => {};
    end = options.firstGesture(win, () => {
      if (gestured) return;
      if (on) play("gesture");
      gestured = true;
      end();
    });
    held.push(() => end());
  }
  function onReturn(e: PageTransitionEvent): void {
    if (e.persisted && !gone) onLoad();
  }
  // every load is a new window: a reload, or a link followed inside the frame
  function onLoad(): void {
    view.clearTimeout(fallback);
    fallback = view.setTimeout(() => frame.setAttribute("data-ready", ""), READY_FALLBACK_MS);
    if (options.frame.ready === "load") frame.setAttribute("data-ready", "");
    letGo();
    const win = frame.contentWindow;
    // a link to another site inside the frame: nothing in there can be heard or touched
    if (win && sameOrigin(win)) listenIn(win);
  }
  frame.addEventListener("load", onLoad);
  /**
   * Tells the browser which page the frame shows at this step of its history. The frame is older than the step when the
   * phone was put back and taken out again; the step then knows nothing of it, and going back to it from a link followed
   * in the phone would leave the frame where it is. (The same address over itself: no step is added.)
   */
  function noteFrame(): void {
    const win = frame.contentWindow as (Window & typeof globalThis) | null;
    if (!on || !win || !frame.hasAttribute("data-ready") || !sameOrigin(win)) return;
    try {
      // the browser's own function: a router in the page may have put its own in its place
      win.History.prototype.replaceState.call(win.history, win.history.state, "");
    } catch {
      // the page is on its way out
    }
  }
  /**
   * The page went a step: taken out again before the way back had ended, the phone gets its own step only now. The site
   * makes it as it hears of this too, so a turn later it is there, whoever heard first.
   */
  const onStep = () => flow.later(0, noteFrame);
  view.addEventListener("popstate", onStep);

  // ── the lock screen ──
  let waited = false;
  function unlock(): void {
    if (!on || !waited || !frame.hasAttribute("data-ready") || stage.hasAttribute("data-unlocked")) return;
    stage.setAttribute("data-unlocked", "");
    play("open");
  }
  const ready = new MutationObserver(() => {
    noteFrame();
    unlock();
  });
  ready.observe(frame, { attributes: true, attributeFilter: ["data-ready"] });
  lock.addEventListener("click", () => {
    waited = true;
    unlock();
  });

  // ── the code changes the phone ──
  let turning = 0;
  function applyShape(): void {
    shape = { model, turn };
    phone.preset = PRESETS[model];
    phone.orientation = turn;
    presetValue.firstElementChild!.textContent = `"${model}"`;
    turnValue.firstElementChild!.textContent = `"${turn}"`;
    presetValue.setAttribute("aria-label", `preset "${model}"`);
    turnValue.setAttribute("aria-label", `orientation "${turn}"`);
    presetValue.removeAttribute("data-swap");
    turnValue.removeAttribute("data-swap");
    layout();
  }
  /** The window made it another arrangement: it moves there as after a click on the code. (During one it does already.) */
  function easeReshape(): void {
    if (turning || !on || calm()) return;
    stage.setAttribute("data-turning", "");
    turning = view.setTimeout(endTurn, TURN_MS);
  }
  /** Ends a change under way in the shape it was going to. */
  function endTurn(): void {
    if (!turning) return;
    view.clearTimeout(turning);
    turning = 0;
    applyShape();
    stage.removeAttribute("data-turning");
  }
  function change(button: HTMLElement): void {
    view.clearTimeout(turning);
    if (calm()) {
      turning = 0;
      stage.removeAttribute("data-turning");
      return applyShape();
    }
    button.setAttribute("data-swap", "");
    stage.setAttribute("data-turning", "away");
    turning = view.setTimeout(() => {
      stage.setAttribute("data-turning", "");
      applyShape();
      turning = view.setTimeout(endTurn, TURN_MS);
    }, SWAP_MS);
  }
  presetValue.addEventListener("click", () => {
    model = PHONES[(PHONES.indexOf(model) + 1) % PHONES.length]!;
    change(presetValue);
  });
  turnValue.addEventListener("click", () => {
    turn = TURNS[(TURNS.indexOf(turn) + 1) % TURNS.length]!;
    change(turnValue);
  });
  applyShape();

  // ── the flight ──
  function stopFlight(): void {
    const was = flight;
    flight = null;
    was?.cancel();
  }
  function land(): void {
    for (const name of ["data-back", "data-unlocked", "data-settled"]) stage.removeAttribute(name);
    stopFlight();
    left?.removeAttribute("data-out");
    left = null;
  }
  // The end of a flight out is the phone's own place, so a resize on the way just moves the end. A flight back whose
  // target has moved ends at once.
  const resized = new ResizeObserver(() => {
    if (stage.hasAttribute("data-back")) flight?.finish();
    layout();
  });
  resized.observe(host);

  return {
    open() {
      if (on) return;
      endTurn();
      on = true;
      flow.clear();
      // turned round on its way back: from where it is now
      const midway = flight && stage.hasAttribute("data-back") ? view.getComputedStyle(fly).transform : null;
      stopFlight();
      layout();
      const small = options.small();
      const from = midway ?? overSmall(small);
      if (left !== small) left?.removeAttribute("data-out");
      left = small;
      small?.setAttribute("data-out", "");
      stage.removeAttribute("data-back");
      stage.setAttribute("data-on", "");
      stage.inert = false;
      phone.overscroll = "x";
      const still = calm();
      if (!still) {
        // one keyframe: the other end is the place the layout gives the phone, wherever that is by then
        const run = from ? fly.animate([{ transform: from, offset: 0 }], FLY_OUT) : fly.animate([{ opacity: 0, offset: 0 }], { duration: 240, easing: "ease-out" });
        run.onfinish = () => {
          if (flight === run) flight = null;
        };
        flight = run;
      }
      // the page starts to load once the flight has begun
      if (!frame.isConnected) view.requestAnimationFrame(() => view.requestAnimationFrame(() => !frame.isConnected && phone.isConnected && phone.append(frame)));
      if (stage.hasAttribute("data-unlocked")) play("open");
      else {
        waited = false;
        flow.later(still ? 0 : LOCKED_MS, () => {
          waited = true;
          unlock();
        });
      }
      // the site has changed the address by now, unless it is still on its way back from the last time (`onStep`)
      noteFrame();
      flow.later(still ? 0 : SETTLED_MS, () => stage.setAttribute("data-settled", ""));
    },

    close() {
      if (!on) return;
      endTurn();
      on = false;
      flow.clear();
      speech.clear();
      finger?.stop();
      teaser?.reset();
      const at = view.getComputedStyle(fly).transform;
      stopFlight();
      hush();
      stage.removeAttribute("data-on");
      stage.inert = true;
      phone.overscroll = "none";
      if (calm()) return land();
      const to = overSmall(left);
      stage.setAttribute("data-back", "");
      const run = to
        ? fly.animate([{ transform: at }, { transform: to }], { ...FLY_BACK, fill: "forwards" })
        : fly.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease-out", fill: "forwards" });
      run.onfinish = () => {
        if (flight === run) land();
      };
      flight = run;
    },

    destroy() {
      on = false;
      gone = true;
      flow.clear();
      speech.clear();
      view.clearTimeout(turning);
      view.clearTimeout(fallback);
      resized.disconnect();
      ready.disconnect();
      frame.removeEventListener("load", onLoad);
      view.removeEventListener("popstate", onStep);
      teaser?.reset();
      letGo();
      land();
      stage.remove();
    },
  };
}
