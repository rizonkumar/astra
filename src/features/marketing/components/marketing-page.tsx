import { ClosingSection } from "./closing-section";
import { Hero } from "./hero";
import { LayoutsChapter } from "./layouts-chapter";
import { ModelsChapter } from "./models-chapter";
import { RuntimeChapter } from "./runtime-chapter";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { SourceChapter } from "./source-chapter";

import type { AuthState } from "./auth-cta";

/**
 * The homepage, for everyone: a hero with the agent at work, four chapters
 * (layouts, models, runtime, self-host) and a close. Signed in, its actions
 * open the dashboard. Server-rendered; the demos, toggles, nav and copy
 * button hydrate.
 */
export const MarketingPage = (auth: AuthState) => (
  <div className="dark mk-ground text-foreground min-h-dvh overflow-x-clip">
    <a
      href="#main"
      className="bg-primary text-primary-foreground sr-only z-50 rounded-sm px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
    >
      Skip to content
    </a>
    <SiteHeader {...auth} />
    <main id="main" className="mk-grain relative">
      <Hero {...auth} />
      <LayoutsChapter />
      <ModelsChapter />
      <RuntimeChapter />
      <SourceChapter />
      <ClosingSection {...auth} />
    </main>
    <SiteFooter />
  </div>
);
