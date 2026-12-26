// What the real site does with the two design pages (home/index.html, install/index.html: the sketches' own output,
// copied whole). Everything it changes is an edit named here, and an edit has to find exactly what it expects, so a
// newer copy of a sketch that moved something fails the build instead of going out wrong.
//
// Plain functions on strings, without imports, so that the tests load this file in Node as it is.

/** `from`, `times` times exactly, replaced by `to`. */
export function edit(html: string, from: RegExp, to: string | ((...found: string[]) => string), times = 1): string {
  const all = new RegExp(from.source, from.flags.includes("g") ? from.flags : `${from.flags}g`);
  const found = html.match(all)?.length ?? 0;
  if (found !== times) throw new Error(`design: ${from} was expected ${times} times, found ${found}`);
  return html.replace(all, typeof to === "string" ? () => to : to);
}

/** Where the elements begin and end whose opening tag matches `open`: the whole element, and what is inside it. */
function elements(html: string, open: RegExp): { start: number; inner: number; close: number; end: number }[] {
  return [...html.matchAll(new RegExp(open.source, "g"))].map((match) => {
    const name = /^<([a-z0-9-]+)/.exec(match[0])?.[1];
    if (!name) throw new Error(`design: ${open} does not match an opening tag`);
    const tags = new RegExp(`<(/?)${name}(?=[\\s/>])[^>]*>`, "g");
    tags.lastIndex = match.index;
    let depth = 0;
    for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
      depth += tag[1] ? -1 : 1;
      if (depth === 0) return { start: match.index, inner: match.index + match[0].length, close: tag.index, end: tags.lastIndex };
    }
    throw new Error(`design: ${match[0]} is never closed`);
  });
}

/** The `times` elements that `open` opens, replaced by what `to` makes of each. */
function swap(html: string, open: RegExp, times: number, to: (whole: string, tag: string, endTag: string) => string): string {
  const found = elements(html, open);
  if (found.length !== times) throw new Error(`design: ${open} was expected ${times} times, found ${found.length}`);
  return found.reduceRight(
    (out, at) => out.slice(0, at.start) + to(out.slice(at.start, at.end), out.slice(at.start, at.inner), out.slice(at.close, at.end)) + out.slice(at.end),
    html,
  );
}
const cut = (html: string, open: RegExp, times = 1): string => swap(html, open, times, () => "");
const fill = (html: string, open: RegExp, content: string): string => swap(html, open, 1, (_, tag, end) => tag + content + end);

/** The one group that `from` captures. */
function take(html: string, from: RegExp): string {
  const found = from.exec(html)?.[1];
  if (found === undefined) throw new Error(`design: ${from} was not found`);
  return found;
}

/** The name never breaks at its hyphen in running text (as in the sketch's build). */
const whole = (text: string): string => text.replace(/doodl-notes(?![-.])/g, '<span class="nb">doodl-notes</span>');
const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export interface Question {
  q: string;
  a: string;
}

const PLUS = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5v13M3.5 10h13"/></svg>';
// (A summary is a flex row of two: the question and the sign. Without the span, the span around the name would cut the
// question into three pieces with the row's gap between them.)
const asked = (faq: readonly Question[]): string =>
  faq.map(({ q, a }) => `<details><summary><span>${whole(escape(q))}</span>${PLUS}</summary><div class="answer"><p>${whole(escape(a))}</p></div></details>`).join("");

/** Where the site serves a file of the design: `home/home.js` under a name that carries its hash. */
export type Address = (key: string) => string;

/** The page's own scripts, in their order, deferred and from where the site serves them. */
const deferred = (html: string, folder: string, address: Address): string => {
  const count = html.match(/<script src="[\w-]+\.js"><\/script>/g)?.length ?? 0;
  if (!count) throw new Error("design: the page has no script");
  return edit(html, /<script src="([\w-]+\.js)"><\/script>/, (_, name) => `<script defer src="${address(`${folder}/${name}`)}"></script>`, count);
};

/** Without the packages on npm, the card shows the script tag alone: no one-item choice, nothing that stands for a package. */
const oneWay = (html: string): string => edit(cut(cut(html, /<div class="get-ways"[^>]*>/), /<p data-next="package">/), /<div class="get-card">/, '<div class="get-card one-way">');

/**
 * The tool greets a first visit with a hint above its bar, which would open over the home's demonstration. The page
 * tells it, before it loads, that the hint was seen (its own setting), and only where nothing is stored yet. So the
 * hint never comes on this site. (/install/ needs nothing: its design says so while it puts the tool on the page.)
 */
export const HINT_SEEN = `<script>try{localStorage.getItem("doodl-notes:settings")??localStorage.setItem("doodl-notes:settings",'{"hint":true}')}catch{}</script>`;

/**
 * A page whose script does not arrive stands as it would without script, with every word to be read: the mark that the
 * sketch's styles go by is taken off again. (Only the design's own files: a note's box or a font is no reason.)
 */
export const UNSCRIPTED = `<script>addEventListener("error",(e)=>{e.target&&e.target.src&&e.target.src.includes("/_design/")&&document.documentElement.classList.remove("js")},true)</script>`;

/**
 * `/#live-sharing` is a place on the stage that the scroll has to reach. Without script there is no stage to scroll, and
 * the name belongs to the Live sharing words themselves, with who can see what under them. So the place on the stage
 * gets its name from a script, and the words get theirs, and that list, where there is none.
 */
function unscripted(body: string): string {
  const who = take(body, /<div class="st-who" id="who-text"[^>]*>(<dl>[\s\S]*?<\/dl>)/);
  const placed = edit(
    body,
    /<i class="place" id="live-sharing" style="top:625svh"><\/i>/,
    '<i class="place" style="top:625svh"></i><script>document.currentScript.previousElementSibling.id="live-sharing"</script>',
  );
  // (The name at the section's head, so that the heading is what is come to.)
  return swap(placed, /<section class="text with-act" data-text="live">/, 1, (whole, tag, end) => `${tag}<noscript><i id="live-sharing" class="here"></i></noscript>${whole.slice(tag.length, -end.length)}<noscript><div class="who-still">${who}</div></noscript>${end}`);
}

export interface Home {
  /**
   * script elements for <head>: the sketch's own line that marks a page with script and with less motion, before
   * anything is drawn, the one for a script that does not arrive, and on the home also HINT_SEEN
   */
  head: string;
  /** the small example site's rules; the page gives them to its copies too, by this element's id */
  siteCss: string;
  body: string;
}

export function homePage(source: string, { packages, faq, address }: { packages: boolean; faq: readonly Question[]; address: Address }): Home {
  let body = take(source, /<body>([\s\S]*)<\/body>/);
  body = fill(body, /<div class="asked">/, asked(faq));
  // The stage and what lies behind it, in a box of their own that ends before the questions: on a phone the stage leaves
  // with it (real.css). Elsewhere the box is not there.
  body = edit(body, /<i class="place" id="live-sharing"/, (tag) => `<div class="scenes">${tag}`);
  body = edit(body, /<section class="ask" id="questions">/, (tag) => `</div>${tag}`);
  body = edit(body, /href="\.\/tool\/doodl-notes\.js"/, 'href="/doodl-notes.js"');
  if (!packages) {
    body = oneWay(body);
    body = cut(body, /<code data-code="(?:npm|pnpm|yarn|bun)">/, 4);
  }
  return {
    head: take(source, /(<script>document\.documentElement[\s\S]*?<\/script>)/) + UNSCRIPTED + HINT_SEEN,
    siteCss: take(source, /<style id="site-css">([\s\S]*?)<\/style>/),
    body: deferred(unscripted(body), "home", address),
  };
}

export function installPage(source: string, { packages, room, address }: { packages: boolean; room: string; address: Address }): Omit<Home, "siteCss"> {
  let body = take(source, /<body>([\s\S]*)<\/body>/);
  body = edit(body, /(href=")\.\/tool\/(doodl-notes(?:-live|-anywhere)?\.js")/, (_, href, file) => `${href}/${file}`, 3);
  // Live's room file is named after what is in it: the sketch has the name of the day it was built.
  body = edit(body, /\.\/tool\/(?=doodl-notes-room-)/, "/");
  body = edit(body, /doodl-notes-room-[A-Z0-9]+\.js/, room, 3);
  if (!packages) {
    body = oneWay(body);
    body = cut(body, /<div class="pack" id="pane-code">/);
    body = cut(body, /<div id="next-code">/);
    body = edit(
      body,
      /<p>The same notes and the same options, from a package manager instead of a file\.<\/p>/,
      "<p>These imports use the planned npm names, and will work once the packages are published.</p>",
    );
    // The TURN server is named in code, further down, under its own heading.
    body = edit(body, /so use ones that expire, if your server can make them\.<\/p>/, "so use ones that expire, if your server can make them.</p><p>These imports use the planned npm names, and will work once the packages are published.</p>");
  }
  // (A space before the break: read without it, the heading ran two words into one.)
  body = edit(body, /a website<br>with/, "a website <br>with");
  return { head: take(source, /(<script>document\.documentElement[\s\S]*?<\/script>)/) + UNSCRIPTED, body: deferred(body, "install", address) };
}
