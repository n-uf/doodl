/**
 * Whether the finger is down in the phone: from the press until the button is up. Escape is the finger's then. In the
 * framed page `press-escape.ts` keeps the key from whoever listens after it. Whoever may hear the key before that asks
 * here, and leaves it alone: what the framed page set up before it had loaded, and the page around the phone, which has
 * the focus until a press is a drag. There the finger hears the key by itself.
 *
 * The stage answers, on its frame element: the page in the frame has code of its own and shares nothing else with it.
 */
const ANSWER = "ppFingerPressed";
type Answering = Element & { [ANSWER]?: () => boolean };

/** The stage's part. */
export function answerFor(frame: Element, pressed: () => boolean): void {
  (frame as Answering)[ANSWER] = pressed;
}

/** Asked with one's own window, in the phone or around it. False without a phone. */
export const fingerPressed = (win: Window): boolean =>
  [win.frameElement, win.document.querySelector(".pp-frame")].some((frame) => (frame as Answering | null)?.[ANSWER]?.() === true);
