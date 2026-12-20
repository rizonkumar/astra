"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  setReview,
  type ReviewHandlers,
  type ReviewSource,
  type ReviewSummary,
} from "../extensions/review";
import { getEditorView } from "../lib/editor-bridge";
import type { GroupIndex } from "../store/use-editor-store";
import { useFileSaver } from "./use-file-saver";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

/** Files opened with "Next file": jump to their first change once it renders. */
const revealFirstChange = new Set<Id<"files">>();
export const markRevealFirstChange = (fileId: Id<"files">) =>
  revealFirstChange.add(fileId);
export const takeRevealFirstChange = (fileId: Id<"files">) =>
  revealFirstChange.delete(fileId);

/**
 * The agent changes to review in one open file: the run the editor places
 * hunks from, the handlers that persist Keep / Undo, and the current hunk
 * summary for the review bar.
 */
export const useFileReview = (
  fileId: Id<"files">,
  group: GroupIndex,
  /** Off while the editor views a branch: runs' hunks are on main's text. */
  enabled = true,
) => {
  const review = useQuery(
    api.checkpoints.reviewForFile,
    enabled ? { fileId } : "skip",
  );
  const keepHunk = useMutation(api.checkpoints.keepHunk);
  const syncReview = useMutation(api.checkpoints.syncReview);
  const { flush } = useFileSaver();
  // Null until the editor has placed the hunks once.
  const [summary, setSummary] = useState<ReviewSummary | null>(null);

  const active = review && !review.running ? review : null;
  const checkpointId = active?.checkpointId ?? null;
  const keptKey = active?.keptIds.join(",");
  // A new object only when the run or its kept hunks change.
  const source = useMemo<ReviewSource | null>(
    () =>
      active
        ? {
            before: active.before,
            final: active.final,
            keptIds: active.keptIds,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [checkpointId, active?.before, active?.final, keptKey],
  );

  /** Puts the server's state back, e.g. after a Keep that failed. */
  const resync = useCallback(() => {
    getEditorView(group)?.dispatch({ effects: setReview.of(source) });
  }, [group, source]);

  const handlers = useMemo<ReviewHandlers>(
    () => ({
      keep: (hunkId: number) => {
        if (!checkpointId) return;
        keepHunk({ checkpointId, hunkId }).catch((error: unknown) => {
          toast.error(errorText(error));
          resync();
        });
      },
      undone: () => {
        if (!checkpointId) return;
        // Once the edit is saved, so the server reads the new text.
        flush(fileId)
          .then(() => syncReview({ checkpointId }))
          .catch((error: unknown) => toast.error(errorText(error)));
      },
      blocked: (message: string) => toast.error(message),
      summary: setSummary,
    }),
    [checkpointId, keepHunk, syncReview, flush, fileId, resync],
  );

  const handlersRef = useRef<ReviewHandlers | null>(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  }, [handlers]);

  return {
    /** Undefined while loading; null when nothing in this file awaits review. */
    review,
    source,
    handlersRef,
    summary: source === null ? null : summary,
  };
};
