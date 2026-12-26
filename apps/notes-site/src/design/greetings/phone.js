// The greeting page on a phone, beside the desk that it came from: @n-uf/phone-sim's phone with this very page in it, and
// the mouse as a finger. greeting.js loads this module when somebody asks for it, and gives the page what was made so far.
import { connectPage } from "@n-uf/phone-sim/bridge";
import { definePhoneSimElement } from "@n-uf/phone-sim/element";
import css from "@n-uf/phone-sim/styles.css";
import { attachFinger } from "@n-uf/phone-sim/touch";

/**
 * Put the phone into `booth`, with the page `address` on it.
 * @param {HTMLElement} booth @param {{ address: string, isLight: boolean, onEscape: () => void }} options `isLight`: the paper of the page is
 * @returns {{ page: () => Window | null, destroy: () => void }} `page`: the window on the phone, for as long as it is of this site
 */
export function phone(booth, { address, isLight, onEscape }) {
  definePhoneSimElement();
  if (!document.getElementById("phone-style")) { const style = document.createElement("style"); style.id = "phone-style"; style.textContent = css; document.head.append(style); }
  const frame = document.createElement("phone-sim"), glass = document.createElement("iframe");
  for (const [name, value] of Object.entries({ preset: "iphone", finish: "black", surface: isLight ? "light" : "dark", fit: "scale", interactive: "false" })) frame.setAttribute(name, value);
  glass.title = "This page on a phone"; glass.src = address; frame.append(glass); booth.replaceChildren(frame);
  const bridge = connectPage(glass, frame, {
    onEscape,
    onPage(page) { glass.dataset.there = ""; const finger = attachFinger(page); return () => finger.destroy(); },
  });
  return { page: () => bridge.page, destroy() { bridge.destroy(); booth.replaceChildren(); } };
}
