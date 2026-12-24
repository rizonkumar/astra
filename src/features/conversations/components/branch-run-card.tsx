"use client";

import { GitForkIcon } from "lucide-react";
import { useState } from "react";

import { FileTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/format";

import type { Id } from "../../../../convex/_generated/dataModel";
import { VISIBLE_FILES } from "./changed-files";
import { useTimeline, type BranchRuns } from "./timeline-context";

const KIND_LETTER = { added: "A", modified: "M", deleted: "D" } as const;
const KIND_LABEL = {
  added: "Added",
  modified: "Modified",
  deleted: "Deleted",
} as const;

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * Under a branch thread's turn that changed files: which files it changed
 * on the thread's branch, and Review to open the branch's diff.
 */
export const BranchRunCard = ({
  messageId,
  branchName,
  files,
}: {
  messageId: Id<"messages">;
  branchName: string;
  files: BranchRuns["byRun"][string];
}) => {
  const { onReview, reviewingId } = useTimeline();
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? files : files.slice(0, VISIBLE_FILES);
  const hidden = files.length - visible.length;

  return (
    <section
      aria-label="Changed files on the branch"
      className="border-border bg-card/40 overflow-hidden rounded-xl border"
    >
      <header className="flex min-h-12 items-center gap-2 py-2 pr-2 pl-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[13px] font-medium">
            Edited {plural(files.length, "file")}
          </span>
          <span className="text-faint-foreground flex min-w-0 items-center gap-1 text-[11.5px]">
            <GitForkIcon aria-hidden className="size-3 shrink-0" />
            <span className="truncate font-mono" title={branchName}>
              {branchName}
            </span>
          </span>
        </div>
        {onReview && (
          <Button
            type="button"
            variant={reviewingId === messageId ? "secondary" : "outline"}
            size="xs"
            aria-pressed={reviewingId === messageId}
            onClick={() => onReview(messageId)}
          >
            Review
          </Button>
        )}
      </header>
      <ul className="border-t">
        {visible.map((file) => {
          const slash = file.path.lastIndexOf("/");
          return (
            <li
              key={file.path}
              className="border-border/70 flex h-8 min-w-0 items-center gap-2 border-t px-3 first:border-t-0"
            >
              <FileTypeIcon
                fileName={baseName(file.path)}
                className="size-3.5 shrink-0 grayscale"
              />
              <span
                className={
                  file.kind === "deleted"
                    ? "text-faint-foreground min-w-0 flex-1 truncate font-mono text-xs line-through"
                    : "min-w-0 flex-1 truncate font-mono text-xs"
                }
                title={file.path}
              >
                {slash > -1 && (
                  <span className="text-faint-foreground">
                    {file.path.slice(0, slash + 1)}
                  </span>
                )}
                {file.path.slice(slash + 1)}
              </span>
              <span
                role="img"
                aria-label={KIND_LABEL[file.kind]}
                className="text-faint-foreground shrink-0 font-mono text-[11px]"
              >
                {KIND_LETTER[file.kind]}
              </span>
            </li>
          );
        })}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="text-muted-foreground hover:text-foreground focus-visible:outline-ring h-8 w-full border-t text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          Show {hidden} more {hidden === 1 ? "file" : "files"}
        </button>
      )}
    </section>
  );
};
