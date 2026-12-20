"use client";

import { useQuery } from "convex/react";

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
import { VersionDiff } from "@/features/history/components/version-diff";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitRequest } from "../hooks/use-git-request";
import type { GitChange } from "../lib/types";
import { CHANGE_KIND } from "./changes-list";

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
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  /** Restores the synced version ("Take theirs" for conflicts). */
  onDiscard: (change: GitChange) => void;
  onKeepMine: (change: GitChange) => void;
}

export const ChangeDiffDialog = ({
  projectId,
  change,
  busy,
  onOpenChange,
  onDiscard,
  onKeepMine,
}: ChangeDiffDialogProps) => (
  <Dialog open={change !== null} onOpenChange={onOpenChange}>
    <DialogContent className="flex max-h-[85dvh] flex-col gap-3 sm:max-w-3xl">
      {change && (
        <>
          <DialogHeader>
            <DialogTitle className="truncate font-mono text-sm">
              {change.path}
            </DialogTitle>
            <DialogDescription>
              {change.conflict
                ? "Changed on GitHub and here. Removed lines are the GitHub version, added lines are yours."
                : `${CHANGE_KIND[change.kind].label} since the last sync.`}
            </DialogDescription>
          </DialogHeader>
          <div className="bg-background min-h-0 flex-1 overflow-y-auto rounded-sm border">
            <ChangeDiff projectId={projectId} change={change} />
          </div>
          <DialogFooter>
            {change.conflict ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => onDiscard(change)}
                >
                  Take theirs
                </Button>
                <Button type="button" onClick={() => onKeepMine(change)}>
                  Keep mine
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => onDiscard(change)}
              >
                Discard changes
              </Button>
            )}
          </DialogFooter>
        </>
      )}
    </DialogContent>
  </Dialog>
);
