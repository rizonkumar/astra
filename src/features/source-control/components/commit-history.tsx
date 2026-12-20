"use client";

import { formatDistanceToNowStrict } from "date-fns";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { CommitSummary } from "../lib/types";

interface CommitHistoryProps {
  commits: CommitSummary[] | undefined;
  error: string | undefined;
  /** The commit the project is synced to; newer ones are marked as incoming. */
  headSha: string | undefined;
}

/** Recent commits on the branch, newest first, linking to GitHub. */
export const CommitHistory = ({
  commits,
  error,
  headSha,
}: CommitHistoryProps) => {
  const [open, setOpen] = useState(true);
  const headIndex = commits?.findIndex((commit) => commit.sha === headSha);

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-t">
      <CollapsibleTrigger className="hover:text-foreground focus-visible:outline-ring flex h-7 w-full items-center gap-1 pl-1 text-left focus-visible:outline-2 pointer-coarse:h-10">
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "text-muted-foreground size-3.5 stroke-[1.5]",
            open && "rotate-90",
          )}
        />
        <span className="label-micro">Commits</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {error ? (
          <p className="text-muted-foreground px-3 pb-3 text-xs">{error}</p>
        ) : commits === undefined ? (
          <div className="flex flex-col gap-2 px-3 pb-3" aria-hidden>
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        ) : commits.length === 0 ? (
          <p className="text-muted-foreground px-3 pb-3 text-xs">
            No commits on this branch yet.
          </p>
        ) : (
          <ol aria-label="Recent commits" className="pb-2">
            {commits.map((commit, index) => {
              const [subject] = commit.message.split("\n");
              const incoming =
                headIndex !== undefined && headIndex > 0 && index < headIndex;
              return (
                <li
                  key={commit.sha}
                  className="flex flex-col gap-0.5 px-3 py-1.5"
                >
                  <p className="truncate text-[13px]" title={commit.message}>
                    {subject}
                  </p>
                  <p className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
                    <a
                      href={commit.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-foreground font-mono underline-offset-2 hover:underline"
                      aria-label={`Commit ${commit.sha.slice(0, 7)} on GitHub`}
                    >
                      {commit.sha.slice(0, 7)}
                    </a>
                    <span className="truncate">{commit.author}</span>
                    {commit.date && (
                      <time
                        dateTime={commit.date}
                        className="shrink-0 tabular-nums"
                      >
                        {formatDistanceToNowStrict(new Date(commit.date), {
                          addSuffix: true,
                        })}
                      </time>
                    )}
                    {incoming && (
                      <span className="text-foreground ml-auto shrink-0 font-mono">
                        incoming
                      </span>
                    )}
                    {commit.sha === headSha && (
                      <span className="text-foreground ml-auto shrink-0 font-mono">
                        synced
                      </span>
                    )}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
};
