// The greeting page on a phone, beside the desk that it came from: @n-uf/phone-sim's phone with this very page in it, and
// the mouse as a finger. greeting.js loads this module when somebody asks for it, and hands the page what was made so far.
import { connectPage } from "@n-uf/phone-sim/bridge";
import { definePhoneSimElement } from "@n-uf/phone-sim/element";
import css from "@n-uf/phone-sim/styles.css";
import { attachFinger } from "@n-uf/phone-sim/touch";

/**
 * Put the phone into `booth`, with the page `address` on it.
 * @param {HTMLElement} booth
 * @param {{ address: string, isLight: boolean, onPage: (page: Window) => void, onEscape: () => void }} options `isLight`:
 *   whether the page has a light ground, so that the time and the icons are dark; `onPage`: called with each page that
 *   comes onto the phone; `onEscape`: with the key that the page had no use for
 * @returns {{ destroy: () => void }}
 */
export function phone(booth, { address, isLight, onPage, onEscape }) {
  definePhoneSimElement();
  if (!document.getElementById("phone-style")) { const style = document.createElement("style"); style.id = "phone-style"; style.textContent = css; document.head.append(style); }
  const frame = document.createElement("phone-sim"), glass = document.createElement("iframe");
  for (const [name, value] of Object.entries({ preset: "iphone", finish: "black", surface: isLight ? "light" : "dark", fit: "scale", interactive: "false" })) frame.setAttribute(name, value);
  glass.title = "This page on a phone"; glass.src = address; frame.append(glass); booth.replaceChildren(frame);
  return connectPage(glass, frame, {
    onEscape,
    onPage(page) { glass.dataset.there = ""; const finger = attachFinger(page); onPage(page); return () => finger.destroy(); },
  });
}
