"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LineText } from "@/features/agent/components/line-text";
import { diffLines, splitLines, toRows } from "@/lib/diff";
import { lineChanges } from "@/lib/diff-words";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useFolderSync } from "../hooks/use-folder-sync";
import { useFolderSyncStore, type SyncConflict } from "../lib/engine";

const REASONS: Record<SyncConflict["reason"], string> = {
  "both-changed": "Changed in Flint and on disk since the last sync.",
  "deleted-in-flint": "Deleted in Flint, but changed on disk.",
  "deleted-on-disk": "Deleted on disk, but changed in Flint.",
};

const ROW_LIMIT = 400;

const lineMarker = (type: string) => {
  if (type === "add") return "+";
  return type === "del" ? "−" : " ";
};

/** Unified diff from the disk version to Flint's. */
const ConflictDiff = ({ disk, flint }: { disk: string; flint: string }) => {
  const { rows, marks } = useMemo(() => {
    const lines = diffLines(splitLines(disk), splitLines(flint));
    return { rows: toRows(lines), marks: lineChanges(lines).marks };
  }, [disk, flint]);
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground px-3 py-2 text-xs">
        The contents are the same.
      </p>
    );
  }
  return (
    <div
      role="group"
      aria-label="Differences from the disk version to Flint's"
      className="max-h-72 overflow-auto font-mono text-[12px] leading-5"
    >
      {rows.slice(0, ROW_LIMIT).map((row, index) =>
        row.kind === "gap" ? (
          <div
            key={index}
            className="text-faint-foreground bg-muted/40 px-3 text-[11px]"
          >
            ⋯ {row.hidden} unchanged lines
          </div>
        ) : (
          <div
            key={index}
            className={cn(
              "flex gap-2 px-3 whitespace-pre",
              row.line.type === "add" && "bg-success/10",
              row.line.type === "del" && "bg-destructive/10",
            )}
          >
            <span aria-hidden className="text-faint-foreground w-3 shrink-0">
              {lineMarker(row.line.type)}
            </span>
            <span>
              <LineText
                text={row.line.text}
                type={row.line.type}
                marks={marks.get(row.line)}
              />
            </span>
          </div>
        ),
      )}
      {rows.length > ROW_LIMIT && (
        <p className="text-faint-foreground px-3 py-1 text-[11px]">
          {rows.length - ROW_LIMIT} more lines not shown.
        </p>
      )}
    </div>
  );
};

/**
 * One dialog per conflicting file, in turn: keep Flint's version, keep the
 * disk's, or look at the diff first.
 */
export const FolderSyncConflictsDialog = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const { engine, view } = useFolderSync(projectId);
  const open = useFolderSyncStore((state) => state.conflictsOpen === projectId);
  const setOpen = useFolderSyncStore((state) => state.setConflictsOpen);
  const [diffFor, setDiffFor] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const conflict = view.conflicts[0];
  const total = view.conflicts.length;
  const showDiff = conflict !== undefined && diffFor === conflict.path;
  const canDiff =
    conflict !== undefined &&
    typeof conflict.flintText === "string" &&
    typeof conflict.diskText === "string";

  const resolve = async (path: string, keep: "flint" | "disk") => {
    setResolving(true);
    try {
      await engine.resolve(path, keep);
    } finally {
      setResolving(false);
    }
  };

  return (
    <Dialog
      open={open && conflict !== undefined}
      onOpenChange={(next) => setOpen(next ? projectId : null)}
    >
      <DialogContent className="sm:max-w-xl">
        {conflict && (
          <>
            <DialogHeader>
              <DialogTitle>
                Sync conflict
                {total > 1 && (
                  <span className="text-muted-foreground ml-2 text-[13px] font-normal tabular-nums">
                    1 of {total}
                  </span>
                )}
              </DialogTitle>
              <DialogDescription>{REASONS[conflict.reason]}</DialogDescription>
            </DialogHeader>
            <p
              className="bg-muted/50 truncate rounded-sm px-2 py-1.5 font-mono text-xs"
              title={conflict.path}
            >
              {conflict.path}
            </p>
            {!canDiff && (
              <p className="text-muted-foreground text-xs">
                No text diff for this file: it is binary or too large, or one
                side is deleted.
              </p>
            )}
            {showDiff && canDiff && (
              <div className="rounded-md border">
                <p className="text-muted-foreground border-b px-3 py-1.5 text-[11px]">
                  <span className="text-destructive">− disk</span>
                  {"  "}
                  <span className="text-success">+ Flint</span>
                </p>
                <ConflictDiff
                  disk={conflict.diskText!}
                  flint={conflict.flintText!}
                />
              </div>
            )}
            <DialogFooter className="gap-2 sm:justify-between">
              <Button
                variant="ghost"
                onClick={() => setDiffFor(showDiff ? null : conflict.path)}
                disabled={!canDiff}
                className="text-muted-foreground"
              >
                {showDiff ? "Hide diff" : "Open diff"}
              </Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button
                  variant="outline"
                  disabled={resolving}
                  onClick={() => void resolve(conflict.path, "disk")}
                >
                  {conflict.reason === "deleted-on-disk"
                    ? "Delete in Flint"
                    : "Keep disk"}
                </Button>
                <Button
                  disabled={resolving}
                  onClick={() => void resolve(conflict.path, "flint")}
                >
                  {conflict.reason === "deleted-in-flint"
                    ? "Delete on disk"
                    : "Keep Flint"}
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
