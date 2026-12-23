/**
 * Code blocks and tables that scroll sideways get `data-more-start` / `data-more-end` while there is more on that side;
 * site.css turns the marks into a soft edge. Without this script they simply scroll.
 */
for (const el of document.querySelectorAll<HTMLElement>(".code > pre, .table")) {
  const update = (): void => {
    const left = el.scrollLeft;
    // a pixel of play: scrollLeft is fractional on zoomed pages, the widths are not
    el.toggleAttribute("data-more-start", left > 1);
    el.toggleAttribute("data-more-end", el.scrollWidth - el.clientWidth - left > 1);
  };
  new ResizeObserver(update).observe(el); // calls back once on observe, so this is the first update too
  el.addEventListener("scroll", update, { passive: true });
}
