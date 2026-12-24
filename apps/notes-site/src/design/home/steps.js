// The steps under the window: the tracker lying down, one for every scene that has steps. One number says where its play is (0 … the
// number of steps); the dots and the line are pictures of that number, and the tracker's balloon (acts.js) hears of every step.
(() => {
  const wall = window.wall, calm = wall.calm, all = (wall.steps = {});
  for (const strip of document.querySelectorAll(".strip")) {
    const name = strip.dataset.strip, play = strip.querySelector(".play"), items = [...strip.querySelectorAll(".steps > *")], fin = strip.querySelector(".fin"), N = items.length;
    let i = -1, k = 0, ms = 0, raf = 0, was = 0;
    items.forEach((e, m) => e.style.setProperty("--left", N - m)); play.style.setProperty("--n", N);
    /** Step n, played as far as q. `quiet`: the play was broken off. */
    function set(n, q = 0, quiet = false) {
      n = Math.max(-1, Math.min(N, n)); const from = i; k = n < 0 || n >= N || calm ? 0 : Math.max(0, Math.min(1, q));
      if (n !== i) { i = n; items.forEach((e, m) => { e.toggleAttribute("data-done", m < i); e.style.setProperty("--q", m < i ? 1 : 0); if (m === i) e.setAttribute("aria-current", "step"); else e.removeAttribute("aria-current"); }); play.toggleAttribute("data-end", i >= N); if (i >= N && from >= 0 && !quiet && !calm) fin.animate([{ boxShadow: "0 0 0 0 rgb(var(--sh) / 0.34)" }, { boxShadow: "0 0 0 5px rgb(var(--sh) / 0.14)", offset: 0.4 }, { boxShadow: "0 0 0 8px rgb(var(--sh) / 0)" }], { duration: 850, easing: "ease-out" }); wall.lift?.(name, me, quiet); }
      items[i]?.style.setProperty("--q", k.toFixed(4));
    }
    function frame(t) { const q = k + (wall.paused ? 0 : Math.min(50, t - (was || t)) / ms); was = t; set(i, Math.min(1, q)); raf = k < 1 ? requestAnimationFrame(frame) : 0; }
    const stop = () => { cancelAnimationFrame(raf); raf = was = 0; };
    const me = (all[name] = {
      strip, N, set(n, q) { stop(); set(n, q); },
      /** Step n plays, in about so many milliseconds. */
      run(n, about) { stop(); set(n, 0); ms = about; if (!calm) raf = requestAnimationFrame(frame); },
      stop, reset() { stop(); set(-1); }, end(quiet) { stop(); set(N, 0, quiet); },
      get i() { return i; }, get k() { return k; }, get p() { return i < 0 ? 0 : Math.min(1, (i + k) / N); },
    });
    // (Where only one name stands, its place is as wide as the widest of them.)
    const fit = () => { for (const e of items) e.style.setProperty("--own", `${e.querySelector("span").getBoundingClientRect().width.toFixed(1)}px`); play.style.setProperty("--word", `${Math.ceil(Math.max(...items.map((e) => e.querySelector("span").getBoundingClientRect().width)))}px`); };
    fit(); addEventListener("resize", fit); document.fonts?.ready.then(fit);
  }
})();
