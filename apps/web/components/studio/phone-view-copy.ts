/**
 * Every visible and announced word of the phone view, and the metadata of `/phone`, in one place (no React:
 * app/phone/layout.tsx reads it too). Nothing here claims a real phone: the studio is shown "in a phone frame".
 */

import type { SmallPhoneWords, StageWords } from "phone-pocket";

const TIME = "9:41";

export const PHONE_VIEW_COPY = {
  /** The small phone's name: in its place, and while it is out. */
  open: "Try doodl in a phone frame",
  back: "Put the phone back",
  frameTitle: "doodl in a phone frame",
  pageTitle: "doodl in a phone frame: the live drawing studio",
  pageDescription: "The live doodl studio in a phone frame, in your browser: draw shapes and highlight text inside it, with your mouse as the finger.",
};

export const SMALL_PHONE_WORDS: SmallPhoneWords = { bubble: "Draw on me", bubbleOut: "Put me back", time: TIME };

export const STAGE_WORDS: StageWords = {
  lock: { time: TIME, text: "Swipe? Just click." },
  hello: "Your mouse is the finger.",
  nice: "Smooth.",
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

// Change to https://phone-sim.n-uf.com/ once that site answers.
export const PHONE_SIM_URL = process.env.NEXT_PUBLIC_PHONE_SIM_URL || "https://github.com/n-uf/phone-sim";
