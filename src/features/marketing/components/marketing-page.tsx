import { AgentSection } from "./agent-section";
import { ClosingSection } from "./closing-section";
import { EditorSection } from "./editor-section";
import { GithubSection } from "./github-section";
import { Hero } from "./hero";
import { KeyboardSection } from "./keyboard-section";
import { ModelsSection } from "./models-section";
import { PreviewSection } from "./preview-section";
import { SelfHostSection } from "./self-host-section";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

interface MarketingPageProps {
  /** False on a fresh clone without Clerk/Convex env: CTAs point at the setup steps. */
  authEnabled: boolean;
}

/** The signed-out home page. Server-rendered; only the CTAs, nav, agent demo and copy buttons hydrate. */
export const MarketingPage = ({ authEnabled }: MarketingPageProps) => (
  <div className="dark bg-background text-foreground min-h-dvh overflow-x-clip">
    <a
      href="#main"
      className="bg-primary text-primary-foreground sr-only z-50 rounded-sm px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
    >
      Skip to content
    </a>
    <SiteHeader authEnabled={authEnabled} />
    <main id="main">
      <Hero authEnabled={authEnabled} />
      <AgentSection />
      <ModelsSection />
      <EditorSection />
      <PreviewSection />
      <GithubSection />
      <KeyboardSection />
      <SelfHostSection />
      <ClosingSection authEnabled={authEnabled} />
    </main>
    <SiteFooter />
  </div>
);
