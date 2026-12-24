"use client";

import { useQuery } from "convex/react";
import { type ReactNode, useMemo } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { leaveUnsaved } from "@/components/unsaved-changes";
import { MergeEditor } from "@/features/merge/components/merge-editor";
import { diffLines, splitLines } from "@/lib/diff";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** Most lines shown per side, so a huge file can't stall the dialog. */
const MAX_LINES = 2000;

/**
 * One side of the comparison: the file's lines, those that differ from the
 * merge base marked, or why there is nothing to show.
 */
const Side = ({
  label,
  text,
  base,
  missing,
}: {
  label: string;
  text: string | undefined;
  base: string | undefined;
  missing: string;
}) => {
  // Lines this side changed since the base, by their line number here.
  const changed = useMemo(() => {
    const lines = new Set<number>();
    if (text === undefined) return lines;
    // Only the lines shown below are marked, so only those are compared.
    const shown = splitLines(text).slice(0, MAX_LINES);
    const baseLines = splitLines(base).slice(0, MAX_LINES);
    for (const line of diffLines(baseLines, shown)) {
      if (line.type === "add" && line.newNo) lines.add(line.newNo);
    }
    return lines;
  }, [text, base]);
  const lines = text === undefined ? [] : splitLines(text).slice(0, MAX_LINES);

  return (
    <section
      aria-label={label}
      className="bg-background flex min-h-0 min-w-0 flex-1 flex-col rounded-md border"
    >
      <h3 className="label-micro text-faint-foreground flex h-8 shrink-0 items-center border-b px-3">
        {label}
      </h3>
      {text === undefined ? (
        <p className="text-muted-foreground p-3 text-[13px]">{missing}</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto font-mono text-[12px] leading-5">
          {lines.map((line, index) => (
            <div
              key={index}
              className={cn(
                "flex min-w-max",
                changed.has(index + 1) && "bg-diff-add/10",
              )}
            >
              <span className="text-muted-foreground/70 w-10 shrink-0 pr-2 text-right tabular-nums select-none">
                {index + 1}
              </span>
              <span className="pr-4 whitespace-pre">{line || " "}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

/** The versions a merged text was made from, to refuse it once they change. */
export interface MergedFile {
  path: string;
  content: string;
  main: string;
  branch: string;
}

/**
 * Main's and the branch's version of a conflicting file, to merge line by
 * line or to take either one whole. A file one side deleted can't be merged,
 * so there it only shows both.
 */
export const ConflictDialog = ({
  branchId,
  path,
  onOpenChange,
  onTake,
  onSaveMerged,
  readOnly,
  busy,
}: {
  branchId: Id<"branches">;
  path: string | null;
  onOpenChange: (open: boolean) => void;
  onTake: (path: string, take: "branch" | "main") => void;
  onSaveMerged: (file: MergedFile) => void;
  readOnly: boolean;
  busy: boolean;
}) => {
  const sides = useQuery(
    api.branches.conflictFile,
    path ? { branchId, path } : "skip",
  );
  const takeButtons = path && !readOnly && (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={busy}
        onClick={() => onTake(path, "main")}
      >
        Take main
      </Button>
      <Button
        type="button"
        variant="secondary"
        disabled={busy || sides?.mainIsFolder}
        onClick={() => onTake(path, "branch")}
      >
        Take branch
      </Button>
    </>
  );

  let body: ReactNode;
  if (sides === undefined) {
    body = (
      <div className="flex flex-1 gap-3" aria-hidden>
        <Skeleton className="h-full flex-1" />
        <Skeleton className="h-full flex-1 max-sm:hidden" />
      </div>
    );
  } else if (sides === null || !sides.conflict) {
    body = (
      <p className="text-muted-foreground text-[13px]">
        This file no longer conflicts with main.
      </p>
    );
  } else if (
    sides.main !== undefined &&
    sides.branch !== undefined &&
    !sides.truncated
  ) {
    const { main, branch } = sides;
    body = (
      <MergeEditor
        key={sides.path}
        base={sides.base}
        theirs={main}
        mine={branch}
        names={{ theirs: "main", mine: "branch" }}
        readOnly={readOnly}
        busy={busy}
        onSave={(content) =>
          onSaveMerged({ path: sides.path, content, main, branch })
        }
      >
        {takeButtons}
      </MergeEditor>
    );
  } else {
    body = (
      <>
        <div className="flex min-h-0 flex-1 flex-col gap-3 sm:flex-row">
          <Side
            label="Main"
            text={sides.mainIsFolder ? undefined : sides.main}
            base={sides.base}
            missing={
              sides.mainIsFolder
                ? "Main has a folder at this path now."
                : "Main has no text here: it deleted, renamed or replaced this file."
            }
          />
          <Side
            label="Branch"
            text={sides.branch}
            base={sides.base}
            missing="The branch deletes this file."
          />
        </div>
        {takeButtons && <DialogFooter>{takeButtons}</DialogFooter>}
      </>
    );
  }
  return (
    <Dialog
      open={path !== null}
      onOpenChange={(open) => leaveUnsaved("merge", () => onOpenChange(open))}
    >
      <DialogContent
        className="flex h-[min(44rem,90dvh)] flex-col gap-3 sm:max-w-5xl"
        // A stray click next to the dialog shouldn't lose a half-done merge.
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="truncate pr-8 font-mono text-[13px]">
            {path}
          </DialogTitle>
          <DialogDescription>
            Main changed this file after the branch did. Highlighted lines are
            what each side changed since the branch started.
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
};
