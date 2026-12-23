import { Logo, Icon } from "@/components/studio/icons";
import { SITE_PAGES, type SitePage } from "@/lib/site-types";
import { NavLink } from "./nav-link";
import { SiteNotice } from "./site-notice";
import { ThemeControls } from "./theme-controls";

const GROUPS: { title: string; has: (p: SitePage) => boolean }[] = [
  { title: "Studio", has: (p) => p.kind === "home" },
  { title: "Documentation", has: (p) => p.kind === "hub" || p.kind === "guide" },
  { title: "Comparison", has: (p) => p.kind === "compare" },
  { title: "Blog", has: (p) => p.href === "/blog" }, // the index only: it lists the articles
];

/** The left panel: wordmark, the pages of SITE_PAGES grouped, theme controls. In the HTML at every width (a slide-over on phones). */
export function SiteNav(): React.ReactElement {
  return (
    <aside className="ds-nav" id="ds-nav" aria-label="Site">
      <div className="ds-nav-in">
        <div className="ds-nav-top">
          <a className="wm ds-wm" href="/">
            <Logo />
            doodl
          </a>
          <button type="button" className="ds-gb ds-nav-close" aria-label="Close menu" data-ds-close>
            <Icon name="close" />
          </button>
        </div>
        <nav className="ds-nav-list" aria-label="Pages">
          {GROUPS.map((g) => {
            const pages = SITE_PAGES.filter(g.has);
            if (!pages.length) return null;
            return (
              <div className="ds-nav-group" key={g.title}>
                <p className="ds-nav-h">{g.title}</p>
                <ul>
                  {pages.map((p) => (
                    <li key={p.href}>
                      <NavLink href={p.href}>{p.label}</NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        <SiteNotice menu />
        <div className="ds-nav-foot">
          <ThemeControls />
        </div>
      </div>
    </aside>
  );
}
