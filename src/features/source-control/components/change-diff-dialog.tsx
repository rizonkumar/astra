"use client";

import { useQuery } from "convex/react";
import type { ReactNode } from "react";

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
import { VersionDiff } from "@/features/history/components/version-diff";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitRequest } from "../hooks/use-git-request";
import type { GitChange } from "../lib/types";
import { CHANGE_KIND } from "./changes-list";
import { StagingDiff } from "./staging-diff";

type BaseBlob = { binary: true } | { binary: false; content: string };

const DiffSkeleton = () => (
  <div className="flex flex-col gap-2 p-3" aria-hidden>
    <Skeleton className="h-3 w-1/2" />
    <Skeleton className="h-3 w-4/5" />
    <Skeleton className="h-3 w-3/5" />
  </div>
);

const Notice = ({ children }: { children: string }) => (
  <p className="text-muted-foreground p-3 text-[13px]">{children}</p>
);

/** The versions a merged text was made from, to refuse it once they change. */
export interface MergedChange {
  path: string;
  content: string;
  current: string;
  baseSha: string;
}

/**
 * A file changed on GitHub and here, to merge line by line. A side without
 * text (deleted, binary) can't be merged, so there it shows the plain diff.
 */
const ConflictBody = ({
  projectId,
  change,
  busy,
  onSaveMerged,
  children,
}: {
  projectId: Id<"projects">;
  change: GitChange;
  busy: boolean;
  onSaveMerged: (file: MergedChange) => void;
  children: ReactNode;
}) => {
  const local = useQuery(api.git.fileDiff, { projectId, path: change.path });
  const baseSha = local?.baseSha ?? null;
  const theirs = useGitRequest<BaseBlob>(
    "blob",
    baseSha ? { projectId, sha: baseSha } : null,
  );
  const base = useGitRequest<BaseBlob>(
    "blob",
    local?.mergeBaseSha ? { projectId, sha: local.mergeBaseSha } : null,
  );

  if (local === undefined || theirs.loading || base.loading) {
    return (
      <div className="bg-background min-h-0 flex-1 rounded-md border">
        <DiffSkeleton />
      </div>
    );
  }
  if (
    local.current === null ||
    !baseSha ||
    !theirs.data ||
    theirs.data.binary
  ) {
    return (
      <>
        <div className="bg-background min-h-0 flex-1 overflow-y-auto rounded-md border">
          <ChangeDiff projectId={projectId} change={change} />
        </div>
        <DialogFooter>{children}</DialogFooter>
      </>
    );
  }
  const { current } = local;
  return (
    <MergeEditor
      // Without the older text (it couldn't be read, or there never was one)
      // every difference is a choice.
      base={base.data && !base.data.binary ? base.data.content : undefined}
      theirs={theirs.data.content}
      mine={current}
      names={{ theirs: "GitHub", mine: "your version" }}
      busy={busy}
      onSave={(content) =>
        onSaveMerged({ path: change.path, content, current, baseSha })
      }
    >
      {children}
    </MergeEditor>
  );
};

/** Synced version (from GitHub) → local version of one changed path. */
const ChangeDiff = ({
  projectId,
  change,
}: {
  projectId: Id<"projects">;
  change: GitChange;
}) => {
  const local = useQuery(api.git.fileDiff, { projectId, path: change.path });
  const base = useGitRequest<BaseBlob>(
    "blob",
    change.baseSha ? { projectId, sha: change.baseSha } : null,
  );

  if (local === undefined || base.loading) return <DiffSkeleton />;
  if (base.error) return <Notice>{base.error}</Notice>;
  if (local.binary || base.data?.binary) {
    return <Notice>Binary or very large file: no text diff to show.</Notice>;
  }
  return (
    <VersionDiff
      before={base.data?.content ?? ""}
      after={local.current ?? ""}
    />
  );
};

interface ChangeDiffDialogProps {
  projectId: Id<"projects">;
  change: GitChange | null;
  /** The whole file is staged (when nothing is staged in part). */
  stagedWhole: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  /** Restores the synced version ("Use GitHub's file" for conflicts). */
  onDiscard: (change: GitChange) => void;
  onKeepMine: (change: GitChange) => void;
  onSaveMerged: (file: MergedChange) => void;
}

export const ChangeDiffDialog = ({
  projectId,
  change,
  stagedWhole,
  busy,
  onOpenChange,
  onDiscard,
  onKeepMine,
  onSaveMerged,
}: ChangeDiffDialogProps) => (
  <Dialog
    open={change !== null}
    onOpenChange={(open) => leaveUnsaved("merge", () => onOpenChange(open))}
  >
    {change && (
      <DialogContent
        className={cn(
          "flex flex-col gap-3",
          change.conflict
            ? "h-[min(44rem,90dvh)] sm:max-w-5xl"
            : "max-h-[85dvh] sm:max-w-3xl",
        )}
        // A stray click next to the dialog shouldn't lose a half-done merge.
        onInteractOutside={(event) => {
          if (change.conflict) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="truncate pr-8 font-mono text-sm">
            {change.path}
          </DialogTitle>
          <DialogDescription>
            {change.conflict
              ? "Changed on GitHub and here. Pick what to keep, then save it as a change to commit."
              : `${CHANGE_KIND[change.kind].label} since the last sync.`}
          </DialogDescription>
        </DialogHeader>
        {change.conflict ? (
          <ConflictBody
            key={change.path}
            projectId={projectId}
            change={change}
            busy={busy}
            onSaveMerged={onSaveMerged}
          >
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => onDiscard(change)}
            >
              Use GitHub&apos;s file
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => onKeepMine(change)}
            >
              Keep your file
            </Button>
          </ConflictBody>
        ) : (
          <>
            <div className="bg-background min-h-0 flex-1 overflow-y-auto rounded-sm border">
              <StagingDiff
                key={change.path}
                projectId={projectId}
                change={change}
                stagedWhole={stagedWhole}
                busy={busy}
                fallback={<ChangeDiff projectId={projectId} change={change} />}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => onDiscard(change)}
              >
                Discard changes
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    )}
  </Dialog>
);
