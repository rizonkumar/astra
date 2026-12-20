import { Wordmark } from "@/components/brand/logo";
import { SECTION_LINKS } from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { SignInCta, StartCta } from "./auth-cta";
import { WRAP } from "./section";
import { SectionNav } from "./section-nav";

export const SiteHeader = ({ authEnabled }: { authEnabled: boolean }) => (
  <header className="bg-background sticky top-0 z-40 border-b">
    <div className={cn(WRAP, "flex h-14 items-center gap-6")}>
      <a href="#top" aria-label="Flint, back to top" className="rounded-sm">
        <Wordmark className="text-xl" />
      </a>
      <div className="ml-auto flex h-full items-center gap-2 lg:ml-6 lg:flex-1">
        <SectionNav links={SECTION_LINKS} />
        <div className="flex items-center gap-1.5 lg:ml-auto">
          <SignInCta
            authEnabled={authEnabled}
            size="default"
            className="hidden sm:inline-flex"
          />
          <StartCta authEnabled={authEnabled} size="default" />
        </div>
      </div>
    </div>
  </header>
);
