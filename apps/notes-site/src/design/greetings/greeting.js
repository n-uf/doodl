// A greeting page: the wishes, what a press on the picture draws, and the real doodl-notes for a wish of one's own.
// Without this script the card stands complete; only its buttons are not there.
(() => {
  const $ = (id) => document.getElementById(id), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const picture = $("picture"), scene = $("scene"), snow = scene.querySelector(".snow"), wishes = [...$("wishes").children], said = $("said");
  // A phone gets the tool only with a link, to read the wish that is in it.
  const mouse = matchMedia("(hover: hover) and (pointer: fine)").matches, linked = /[#&]doodl/.test(location.hash);

  // (The tool takes the wish off the address once it has read it: a card that is passed on needs the whole link.)
  const CAME = location.href;

  /* ---------- the tool ---------- */
  let loading;
  const tool = () => (loading ??= new Promise((ok, no) => {
    const back = words(), s = document.createElement("script"); s.src = "/doodl-notes.js"; s.dataset.theme = "light"; if (innerWidth >= 1100) s.dataset.position = "right";
    const end = () => { back(); if (window.doodlNotes) return ok(window.doodlNotes); s.remove(); loading = undefined; no(new Error("doodl-notes did not load")); };
    s.onload = end; s.onerror = end; document.body.append(s);
  }));
  /** On a card the words of a wish stand next to its drawing at once. That is this page's own: what is stored for the site's other pages is put back. */
  function words() {
    const KEY = "doodl-notes:settings";
    try { const was = localStorage.getItem(KEY), all = JSON.parse(was ?? "{}"); if (all.text !== undefined) return () => {}; localStorage.setItem(KEY, JSON.stringify({ ...all, text: true })); return () => (was === null ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, was)); } catch { return () => {}; }
  }
  if (mouse || linked) tool().then((t) => linked && show(t), () => undefined);
  /** The first wish starts in yellow: the pen's own red is hard to read on a night sky. After that the colour is the visitor's. */
  let picked = false;
  function yellow(t) { if (picked) return; picked = true; t.host.shadowRoot?.querySelector('.dock .swatch[aria-label="Yellow"]')?.click(); }
  /** On a phone the picture is wider than its window: it opens where the wish is. */
  function show(t, tries = 40) {
    if (picture.scrollWidth <= picture.clientWidth) return; const note = t.host.shadowRoot?.querySelector(".note:not([hidden]) canvas"), box = note?.getBoundingClientRect();
    if (!box?.width) return void (tries && setTimeout(() => show(t, tries - 1), 60));
    const mine = picture.getBoundingClientRect(); picture.scrollTo({ left: picture.scrollLeft + box.x + box.width / 2 - mine.x - mine.width / 2, behavior: calm ? "auto" : "smooth" });
  }

  /** Say it to a screen reader, and what went wrong to everybody. */
  let quiet;
  function say(text, wrong = false) { clearTimeout(quiet); if (text) said.textContent = text; said.toggleAttribute("data-wrong", wrong); quiet = setTimeout(() => { said.removeAttribute("data-wrong"); quiet = setTimeout(() => { said.textContent = ""; }, 300); }, wrong ? 5000 : 1800); }
  const done = (button, text) => { button.dataset.done = ""; say(text); clearTimeout(button.soon); button.soon = setTimeout(() => delete button.dataset.done, 1800); };
  $("draw").addEventListener("click", () => tool().then((t) => { picture.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" }); if (!t.adding) t.startDrawing(); yellow(t); }, () => say("The drawing tool did not load. Please try again.", true)));
  /** This card's address: with the wish it came with, if it came with one. */
  const card = linked ? CAME : location.origin + location.pathname;
  const copy = async (button) => { try { await navigator.clipboard.writeText(card); done(button, "Link copied"); } catch { say("The link could not be copied. You can copy it from the address bar.", true); } };
  $("link").addEventListener("click", async (e) => {
    const button = e.currentTarget, t = window.doodlNotes;
    if (!t?.getDocument().notes.length) return copy(button);
    // With a wish on the picture the tool makes the link, and it says so itself when the wish is too long for one.
    if (await t.copyLink().catch(() => false)) done(button, "Link copied, with your drawing");
  });
  $("send").addEventListener("click", async (e) => {
    const button = e.currentTarget; if (!navigator.share) return copy(button);
    try { await navigator.share({ title: document.title, url: card }); } catch (error) { if (error.name !== "AbortError") await copy(button); }
  });

  /* ---------- a press on the picture: a firework, or a snowflake, in ink ---------- */
  const NS = "http://www.w3.org/2000/svg", INKS = ["#ffd23f", "#ff9ed2", "#8fb4ff", "#3ddc84", "#ff8a3d"], flakes = !!snow; let count = 0;
  function burst(x, y) {
    const g = document.createElementNS(NS, "g"), n = flakes ? 6 : 11, turn = count * 0.7, size = (flakes ? 0.62 : 0.9) + (count % 3) * 0.16;
    g.setAttribute("class", "ink burst"); g.setAttribute("stroke", flakes ? "#fff" : INKS[count % INKS.length]); g.setAttribute("stroke-width", flakes ? "3.6" : "4.5"); g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(turn * 40).toFixed(0)})`); count++;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI, at = (r, t = 0) => `${(Math.cos(a + t) * r * size).toFixed(1)} ${(Math.sin(a + t) * r * size).toFixed(1)}`, to = flakes ? 40 : 44 + 11 * Math.sin(i * 4.7 + turn);
      const p = document.createElementNS(NS, "path"); p.setAttribute("pathLength", "1"); p.setAttribute("style", `--d:${(i * 0.025).toFixed(3)}s;--l:.32s`);
      p.setAttribute("d", flakes ? `M0 0L${at(to)}M${at(to * 0.58)}L${at(to * 0.86, 0.3)}M${at(to * 0.58)}L${at(to * 0.86, -0.3)}` : `M${at(13)}Q${at(30, 0.09)} ${at(to)}`); g.append(p);
    }
    $("bursts").append(g); const old = [...scene.querySelectorAll(".burst:not([data-gone])")]; if (old.length > 8) fade(old[0]); setTimeout(() => fade(g), 3200);
  }
  const fade = (g) => { g.dataset.gone = ""; setTimeout(() => g.remove(), 900); };
  picture.addEventListener("click", (e) => { if (window.doodlNotes?.adding || e.button) return; const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(scene.getScreenCTM().inverse()); burst(p.x, p.y); });

  /* ---------- another wish ---------- */
  let at = 0;
  $("wish").addEventListener("click", () => {
    delete wishes[at].dataset.on; at = (at + 1) % wishes.length; wishes[at].dataset.on = ""; say(wishes[at].textContent);
    if (snow && !calm) { snow.dataset.off = ""; void scene.getBoundingClientRect(); delete snow.dataset.off; }
    if (!snow) { const box = picture.getBoundingClientRect(), to = scene.getScreenCTM().inverse(); [[0.17, 0.12], [0.41, 0.1], [0.65, 0.3]].forEach(([x, y], i) => setTimeout(() => { const p = new DOMPoint(box.x + box.width * (x + 0.02 * Math.sin(at * 2 + i)), box.y + box.height * y).matrixTransform(to); burst(p.x, p.y); }, calm ? 0 : i * 180)); }
  });
})();
