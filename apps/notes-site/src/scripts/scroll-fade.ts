/**
 * Code blocks and tables that scroll sideways get `data-more-start` / `data-more-end` while there is more on that side;
 * site.css turns the marks into a soft edge. They are keyboard stops (`tabindex`) in the HTML, so they scroll by keyboard
 * without this script too; it takes the stop away while everything fits.
 * doodl's docs have the same logic as a React hook (apps/web/components/site/scroll-fade.tsx): keep the two alike.
 */
for (const el of document.querySelectorAll<HTMLElement>(".code > pre, .table")) {
  const update = (): void => {
    // distances from the start: scrollLeft runs below zero in a right-to-left box
    const before = Math.abs(el.scrollLeft);
    const room = el.scrollWidth - el.clientWidth;
    // a pixel of play: scrollLeft is fractional on zoomed pages, the widths are not
    el.toggleAttribute("data-more-start", before > 1);
    el.toggleAttribute("data-more-end", room - before > 1);
    // a box that has the focus stays a stop, or the focus would fall back to the page; it is looked at again on blur
    if (room > 1 || document.activeElement === el) el.tabIndex = 0;
    else el.removeAttribute("tabindex");
  };
  const ro = new ResizeObserver(update); // calls back once on observe, so this is the first update too
  ro.observe(el);
  for (const child of el.children) ro.observe(child);
  // for the life of the page: every link here loads a new one, so there is nothing to take off again
  el.addEventListener("scroll", update, { passive: true });
  el.addEventListener("blur", update);
}
