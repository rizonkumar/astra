import { FaGithub } from "react-icons/fa";

import { Wordmark } from "@/components/brand/logo";
import { REPO_URL, SECTION_LINKS } from "@/features/marketing/lib/content";
import { PROVIDER_LIST } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { WRAP } from "./section";

const PROVIDER_NAMES = new Intl.ListFormat("en", {
  type: "conjunction",
}).format(PROVIDER_LIST.map((provider) => provider.label));

const LINK =
  "text-muted-foreground hover:text-foreground inline-flex min-h-10 items-center rounded-sm text-sm underline-offset-4 transition-colors duration-(--duration-fast) hover:underline md:min-h-8";

export const SiteFooter = () => (
  <footer className="border-t">
    <div
      className={cn(
        WRAP,
        "flex flex-col gap-10 py-12 md:flex-row md:items-start md:justify-between",
      )}
    >
      <div className="flex max-w-sm flex-col gap-3">
        <Wordmark className="text-xl" />
        <p className="text-foreground/80 text-sm leading-relaxed">
          An AI code editor in the browser that works with {PROVIDER_NAMES}.
        </p>
      </div>
      <nav aria-label="Footer" className="flex gap-16">
        <ul className="flex flex-col">
          {SECTION_LINKS.map(({ id, label }) => (
            <li key={id}>
              <a href={`#${id}`} className={LINK}>
                {label}
              </a>
            </li>
          ))}
        </ul>
        <ul className="flex flex-col">
          <li>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className={cn(LINK, "gap-2")}
            >
              <FaGithub aria-hidden />
              Source on GitHub
            </a>
          </li>
          <li>
            <a href="#keyboard" className={LINK}>
              Shortcuts
            </a>
          </li>
          <li>
            <a href="#github" className={LINK}>
              GitHub sync
            </a>
          </li>
        </ul>
      </nav>
    </div>
    <div
      className={cn(
        WRAP,
        "text-muted-foreground flex flex-col gap-2 border-t py-6 text-xs sm:flex-row sm:justify-between",
      )}
    >
      <p>© {new Date().getFullYear()} Flint</p>
      <p>Product names are trademarks of their owners.</p>
    </div>
  </footer>
);
