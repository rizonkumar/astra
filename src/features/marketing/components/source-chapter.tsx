import { ArrowUpRightIcon } from "lucide-react";
import { FaGithub } from "react-icons/fa";

import {
  CLONE_COMMAND,
  LICENSE_URL,
  REPO_URL,
} from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { CopyButton } from "./copy-button";
import { Chapter, WRAP } from "./section";

const LINK =
  "group text-muted-foreground hover:text-foreground inline-flex min-h-11 items-center gap-2 text-[15px] font-medium transition-colors duration-(--duration-fast)";

/** Chapter 4: the open source repo, and the one command that starts a self-hosted copy. */
export const SourceChapter = () => (
  <Chapter
    id="self-host"
    label="Self-host"
    title="Your copy, on your server."
    lede="Flint is open source under the MIT license. Clone it, add a Convex project, a Clerk app and one model, and run it yourself."
    className="pb-4 md:pb-8 lg:pb-8"
  >
    <div className={WRAP}>
      <div className="mk-window bg-sidebar flex items-center gap-3 rounded-lg py-3 pr-3 pl-5 md:py-4 md:pl-7">
        <span
          aria-hidden
          className="text-muted-foreground font-mono text-[15px] md:text-[18px]"
        >
          $
        </span>
        <code className="min-w-0 flex-1 overflow-x-auto [mask-image:linear-gradient(90deg,black_80%,transparent)] font-mono text-[13px] whitespace-nowrap [scrollbar-width:none] md:text-[18px] lg:[mask-image:none]">
          {CLONE_COMMAND}
        </code>
        <CopyButton value={CLONE_COMMAND} />
      </div>
      <div className="mt-6 flex flex-col gap-x-8 sm:flex-row">
        <a
          href={`${REPO_URL}#setup`}
          target="_blank"
          rel="noreferrer"
          className={LINK}
        >
          Read the setup guide
          <ArrowUpRightIcon className="size-4 stroke-[1.5] transition-transform duration-(--duration-normal) ease-(--ease-out) group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </a>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noreferrer"
          className={cn(LINK)}
        >
          <FaGithub aria-hidden className="size-4" />
          Browse the source
        </a>
        <a href={LICENSE_URL} target="_blank" rel="noreferrer" className={LINK}>
          MIT license
        </a>
      </div>
    </div>
  </Chapter>
);
