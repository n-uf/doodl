/**
 * Every visible word and the metadata of the phone view, in one place (no React: app/phone/page.tsx reads it too).
 * Placeholders until the SEO hub writes them.
 */
export const PHONE_VIEW_COPY = {
  button: "Phone view",
  captionTitle: "doodl on a phone",
  captionText: "The same studio, live. Your mouse is the finger.",
  link: "Phone frame: phone-sim",
  frameTitle: "doodl on a phone",
  pageTitle: "doodl on a phone: the live studio in a phone frame",
  pageDescription: "The doodl studio as it looks on a phone, live in your browser: draw shapes and highlight text inside a phone frame, with your mouse as the finger.",
};

// Change to https://phone-sim.n-uf.com/ once that site answers.
export const PHONE_SIM_URL = process.env.NEXT_PUBLIC_PHONE_SIM_URL || "https://github.com/n-uf/phone-sim";
