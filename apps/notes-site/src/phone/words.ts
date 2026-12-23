/** Every word of the phone on the home page, visible or read out. Nothing here says that one can draw on a phone. */
import type { SmallPhoneWords, StageWords } from "phone-pocket";

const TIME = "9:41";

/** The small phone's name: in its place, and while it is out. */
export const LINK_WORDS = { open: "Read shared notes in a phone frame", back: "Put the phone back" };

/** The bubble beside it: under the pointer, with the focus, and by itself on a first visit. */
export const SMALL_PHONE_WORDS: SmallPhoneWords = { bubble: "Tap my pins", bubbleOut: "Put me back", time: TIME };

/** For a screen reader: the part of the page with the phone and what stands beside it, and the page in the phone. */
export const PHONE_LABEL = "Phone frame";
export const FRAME_TITLE = "The demo page with shared notes, in a phone frame";

export const STAGE_WORDS: StageWords = {
  lock: { time: TIME, text: "Swipe? Just click." },
  hello: "Tap a pin.",
  nice: "Got it.",
  home: { before: "I'm ", name: "phone-sim", after: ". Take me home →" },
  island: "What the phone says",
  code: "// click the code",
  tease: {
    title: ["Like this phone?", "Take it."],
    text: ["It's ", { bold: "phone-sim" }, ", a free component. Your page goes inside."],
    get: "Get phone-sim",
    install: { command: "npm i @n-uf/phone-sim", copy: "Copy the install command", copied: "Copied" },
  },
};
