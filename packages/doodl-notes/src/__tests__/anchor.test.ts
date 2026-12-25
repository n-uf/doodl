/** What a note says of the element it is on, in jsdom: its role. (Finding it, and finding it again, need real layout: see `anchor-*.browser.test.ts`.) */
import { afterEach, describe, expect, it } from "vitest";
import { createTarget } from "../anchor";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
afterEach(() => page.close());

describe("the role of the element", () => {
  it.each([
    ["<h1>x</h1>", "heading"],
    ["<h6>x</h6>", "heading"],
    ['<a href="/x">x</a>', "link"],
    ["<a>x</a>", undefined],
    ["<button>x</button>", "button"],
    ["<img>", "img"],
    ["<nav>x</nav>", "navigation"],
    ["<main>x</main>", "main"],
    ["<header>x</header>", "banner"],
    ["<footer>x</footer>", "contentinfo"],
    ["<aside>x</aside>", "complementary"],
    ["<form>x</form>", "form"],
    ["<ul></ul>", "list"],
    ["<ol></ol>", "list"],
    ["<li>x</li>", "listitem"],
    ["<table></table>", "table"],
    ["<article>x</article>", "article"],
    ["<section>x</section>", undefined],
    ['<section aria-label="Plans">x</section>', "region"],
    ['<section aria-labelledby="none">x</section>', "region"],
    ["<dialog>x</dialog>", "dialog"],
    ["<select></select>", "combobox"],
    ["<textarea></textarea>", "textbox"],
    ["<div>x</div>", undefined],
    ["<constructor>x</constructor>", undefined],
    ["<input>", "textbox"],
    ['<input type="email">', "textbox"],
    ['<input type="constructor">', "textbox"],
    ['<input type="SUBMIT">', "button"],
    ['<input type="reset">', "button"],
    ['<input type="image">', "button"],
    ['<input type="checkbox">', "checkbox"],
    ['<input type="radio">', "radio"],
    ['<input type="range">', "slider"],
    ['<input type="number">', "spinbutton"],
    ['<input type="search">', "searchbox"],
    ['<input type="hidden">', undefined],
    ['<input type="file">', undefined],
    ['<div role="Tab extra">x</div>', "tab"],
    ['<button role="switch">x</button>', "switch"],
  ])("of %s is %s", (html, role) => {
    page = openPage(html);
    expect(createTarget({ x: 0, y: 0, width: 1, height: 1 }, { element: page.doc.body.firstElementChild! }).element?.role).toBe(role);
  });
});
