"use client";

import { useQuery } from "convex/react";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { Markdown } from "@/components/ai-elements/markdown";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { BranchDiffView } from "@/features/agent/components/diff-view";
import { StatusGlyph } from "@/features/agent/components/thread-status";
import { STATE_LABEL } from "@/features/agent/lib/thread-state";
import { formatCost, formatTokens } from "@/features/usage/lib/usage";
import { getModelLabel } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Attempt } from "./comparison-bar";

const duration = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

/** "2m 5s · 48K tokens · $0.12", leaving out what isn't known. */
const facts = ({ workedMs, tokens, costUsd }: Attempt) =>
  [
    workedMs > 0 && duration(workedMs),
    tokens > 0 && `${formatTokens(tokens)} tokens`,
    costUsd !== null && formatCost(costUsd),
  ]
    .filter(Boolean)
    .join(" · ");

/** The files a try changed; undefined while loading. */
const useChanges = (attempt: Attempt) => {
  const data = useQuery(
    api.branches.changes,
    attempt.branch ? { branchId: attempt.branch._id } : "skip",
  );
  if (!attempt.branch) return [];
  return data === undefined ? undefined : (data?.files ?? []);
};

type Files = ReturnType<typeof useChanges>;

const Column = ({
  attempt,
  files,
  onKeep,
}: {
  attempt: Attempt;
  files: Files;
  /** Omitted for people who may not decide. */
  onKeep?: () => void;
}) => {
  const added = files?.reduce((sum, file) => sum + (file.added ?? 0), 0) ?? 0;
  const removed =
    files?.reduce((sum, file) => sum + (file.removed ?? 0), 0) ?? 0;
  const answer = attempt.answer.trim();
  return (
    <section
      aria-label={getModelLabel(attempt.modelRef)}
      className="bg-card edge-paper flex min-w-0 flex-col gap-2 rounded-lg p-3"
    >
      <div className="flex min-w-0 items-center gap-2">
        <StatusGlyph state={attempt.state} />
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-medium">
          {getModelLabel(attempt.modelRef)}
        </h3>
        {onKeep && (
          <Button variant="outline" size="xs" onClick={onKeep}>
            Keep this one
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-xs tabular-nums">
        {attempt.activity ?? STATE_LABEL[attempt.state]}
        {files && files.length > 0 && (
          <>
            {" · "}
            {files.length} {files.length === 1 ? "file" : "files"}{" "}
            <span className="font-mono text-[11px]">
              <span className="text-diff-add">+{added}</span>{" "}
              <span className="text-diff-del">−{removed}</span>
            </span>
          </>
        )}
      </p>
      {facts(attempt) && (
        <p className="text-faint-foreground text-xs tabular-nums">
          {facts(attempt)}
        </p>
      )}
      {attempt.state === "failed" && attempt.error ? (
        <p className="text-destructive border-t pt-2 text-[13px] leading-5 break-words">
          {attempt.error}
        </p>
      ) : (
        answer && (
          <div className="max-h-40 overflow-y-auto border-t pt-2">
            <Markdown>{answer}</Markdown>
          </div>
        )
      )}
    </section>
  );
};

/** One file: each try's diff of it, next to each other. */
const FileRow = ({
  path,
  attempts,
  files,
  defaultOpen,
}: {
  path: string;
  attempts: Attempt[];
  files: Files[];
  defaultOpen: boolean;
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const sides = attempts.map((attempt, index) => ({
    attempt,
    file: files[index]?.find((file) => file.path === path),
  }));
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-t">
      <CollapsibleTrigger className="hover:bg-muted/60 focus-visible:outline-ring flex h-9 w-full items-center gap-2 px-1 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-11">
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "text-muted-foreground size-3.5 shrink-0 transition-transform duration-(--duration-fast)",
            open && "rotate-90",
          )}
        />
        <span
          className="min-w-0 flex-1 truncate font-mono text-xs"
          title={path}
        >
          {path}
        </span>
        {sides.some(({ file }) => !file) && (
          <span className="text-faint-foreground shrink-0 text-xs">
            Only{" "}
            {getModelLabel(sides.find(({ file }) => file)!.attempt.modelRef)}
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="grid gap-3 pb-3 md:grid-cols-2">
          {sides.map(({ attempt, file }) => (
            <div
              key={attempt._id}
              className="bg-card edge-paper min-w-0 overflow-hidden rounded-md"
            >
              <p className="text-muted-foreground flex items-center border-b px-3 py-1.5 text-xs">
                <span className="min-w-0 flex-1 truncate">
                  {getModelLabel(attempt.modelRef)}
                </span>
                {file && file.added !== null && (
                  <span className="shrink-0 font-mono text-[11px] tabular-nums">
                    <span className="text-diff-add">+{file.added}</span>{" "}
                    <span className="text-diff-del">−{file.removed}</span>
                  </span>
                )}
              </p>
              {file && attempt.branch ? (
                <div className="max-h-96 overflow-auto">
                  <BranchDiffView
                    branchId={attempt.branch._id}
                    path={path}
                    bare
                    readOnly
                  />
                </div>
              ) : (
                <p className="text-faint-foreground p-3 text-[13px]">
                  Not changed
                </p>
              )}
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
};

/** Two tries at one task next to each other: how they went and what they changed. */
export const ComparisonDialog = ({
  attempts,
  onKeep,
  onOpenChange,
}: {
  attempts: Attempt[];
  onKeep?: (attempt: Attempt) => void;
  onOpenChange: (open: boolean) => void;
}) => {
  const [first, second] = attempts;
  const files = [useChanges(first), useChanges(second)];
  const loading = files.includes(undefined);
  const paths = [
    ...new Set(files.flatMap((list) => (list ?? []).map(({ path }) => path))),
  ].sort((a, b) => a.localeCompare(b));
  const pair = [first, second];
  const hasChanges = pair.some(({ branch }) => (branch?.changes ?? 0) > 0);

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "flex max-h-[min(56rem,92dvh)] flex-col sm:max-w-6xl",
          // Its full height from the start, so it doesn't grow as diffs load.
          hasChanges && "h-[min(56rem,92dvh)]",
        )}
      >
        <DialogHeader>
          <DialogTitle>Compare</DialogTitle>
          <DialogDescription>
            The same task, two models. Keep one; the other moves to Recently
            deleted.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <div className="grid gap-3 pb-4 md:grid-cols-2">
            {pair.map((attempt, index) => (
              <Column
                key={attempt._id}
                attempt={attempt}
                files={files[index]}
                onKeep={onKeep && (() => onKeep(attempt))}
              />
            ))}
          </div>
          {loading && (
            <div aria-hidden className="flex flex-col gap-2 border-t pt-3">
              <Skeleton className="h-3.5 w-1/3" />
              <Skeleton className="h-3.5 w-1/2" />
            </div>
          )}
          {!loading && paths.length === 0 && (
            <p className="text-muted-foreground border-t pt-3 text-[13px]">
              Neither has changed a file yet.
            </p>
          )}
          {!loading &&
            paths.map((path, index) => (
              <FileRow
                key={path}
                path={path}
                attempts={pair}
                files={files}
                defaultOpen={index === 0}
              />
            ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};
