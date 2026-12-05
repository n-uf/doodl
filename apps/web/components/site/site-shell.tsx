import type { ReactNode } from "react";
import { Logo } from "@/components/studio/icons";
import { MenuButton } from "./nav-menu";
import { PanelScroll } from "./panel-scroll";
import { SITE_PREFS_SCRIPT } from "./prefs-script";
import { SiteNav } from "./site-nav";

/**
 * The frame of every docs page: the Space gradient window (`.dl.ds`, tokens from studio.css), the left navigation
 * (a slide-over under 900 px), the `<main id="main">` landmark and the notice. Server component; the only client
 * islands are the theme controls and the menu button.
 */
export function SiteShell({ children }: { children: ReactNode }): React.ReactElement {
  return (
    <div className="dl app ds" data-theme="light" data-space="sage" suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: SITE_PREFS_SCRIPT }} />
      <a className="ds-skip" href="#main">
        Skip to content
      </a>
      {/* The nav comes first: its Logo owns the gradient id the top bar's Logo reuses, and the top bar is display:none on desktop (a hidden gradient does not paint). */}
      <SiteNav />
      <header className="ds-top">
        <a className="wm ds-wm" href="/">
          <Logo />
          doodl
        </a>
        <MenuButton />
      </header>
      <PanelScroll />
      <div className="ds-scrim" data-ds-close aria-hidden="true" />
      <div className="ds-body" id="ds-body">
        <main id="main" className="ds-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
