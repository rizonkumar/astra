import { FaGithub } from "react-icons/fa";

import { Wordmark } from "@/components/brand/logo";
import {
  AUTHOR_NAME,
  AUTHOR_URL,
  LICENSE_URL,
  REPO_URL,
  SECTION_LINKS,
} from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { WRAP } from "./section";

const LINK =
  "text-muted-foreground hover:text-foreground inline-flex min-h-11 items-center gap-2 rounded-sm text-sm transition-colors duration-(--duration-fast) md:min-h-9";

export const SiteFooter = () => (
  <footer className="border-t">
    <div
      className={cn(
        WRAP,
        "flex flex-col gap-10 py-14 md:flex-row md:items-start md:justify-between",
      )}
    >
      <div className="flex max-w-xs flex-col gap-4">
        <a
          href="#top"
          aria-label="Flint, back to top"
          className="inline-flex min-h-11 w-fit items-center rounded-sm"
        >
          <Wordmark className="text-2xl" />
        </a>
        <p className="text-muted-foreground text-sm leading-relaxed">
          An open source AI code editor and coding agent that runs in your
          browser.
        </p>
      </div>
      <nav aria-label="Footer" className="grid grid-cols-2 gap-x-16 sm:flex">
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
              className={LINK}
            >
              <FaGithub aria-hidden />
              GitHub
            </a>
          </li>
          <li>
            <a
              href={`${REPO_URL}#setup`}
              target="_blank"
              rel="noreferrer"
              className={LINK}
            >
              Setup guide
            </a>
          </li>
          <li>
            <a
              href={LICENSE_URL}
              target="_blank"
              rel="noreferrer"
              className={LINK}
            >
              MIT license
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
      <p>
        © {new Date().getFullYear()} Flint · Built by{" "}
        <a
          href={AUTHOR_URL}
          target="_blank"
          rel="noreferrer"
          className="hover:text-foreground underline underline-offset-4 transition-colors duration-(--duration-fast)"
        >
          {AUTHOR_NAME}
        </a>
      </p>
      <p>Product names are trademarks of their owners.</p>
    </div>
  </footer>
);
