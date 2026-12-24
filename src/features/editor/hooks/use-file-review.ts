"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useRevertToast } from "@/features/agent/hooks/use-revert-toast";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type {
  ReviewHandlers,
  ReviewSource,
  ReviewSummary,
} from "../extensions/review";
import { showReviewSource } from "../lib/editor-bridge";
import type { GroupIndex } from "../store/use-editor-store";
import { useFileSaver } from "./use-file-saver";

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
  const showReverted = useRevertToast();
  const { flush } = useFileSaver();
  // Null until the editor has placed the hunks once.
  const [summary, setSummary] = useState<ReviewSummary | null>(null);

  const reopenReview = useMutation(api.checkpoints.reopenReview);
  const current = review && !review.running ? review : null;
  // The last review stays loaded after it closes, so an edit that brings a
  // hunk back (⌘Z after the last Undo) can reopen it.
  const [last, setLast] = useState(
    current ? { fileId, review: current } : null,
  );
  if (current && current !== last?.review) setLast({ fileId, review: current });
  // Keeps made here, so the closed copy shows the one that closed it.
  const [localKept, setLocalKept] = useState<{
    checkpointId: Id<"checkpoints">;
    ids: number[];
  } | null>(null);
  const closedReview =
    review === null && enabled && last?.fileId === fileId ? last.review : null;
  const active =
    current ??
    (closedReview && localKept?.checkpointId === closedReview.checkpointId
      ? {
          ...closedReview,
          keptIds: [...new Set([...closedReview.keptIds, ...localKept.ids])],
        }
      : closedReview);
  const closed = active !== null && current === null;
  const checkpointId = active?.checkpointId ?? null;
  const before = active?.before;
  const final = active?.final;
  const path = active?.path;
  const keptKey = active?.keptIds.join(",") ?? "";
  // A new object only when the run or its kept hunks change. The kept ids are
  // derived from `keptKey`, which is what changes when the set does.
  const source = useMemo<ReviewSource | null>(
    () =>
      before === undefined || final === undefined
        ? null
        : {
            before,
            final,
            keptIds: keptKey === "" ? [] : keptKey.split(",").map(Number),
          },
    [before, final, keptKey],
  );

  /** Puts the server's state back, e.g. after a Keep that failed. */
  const resync = useCallback(() => {
    showReviewSource(group, source);
  }, [group, source]);

  /** The file a hunk was undone in here, so ⌘Z may bring a review back. */
  const undoneIn = useRef<Id<"files"> | null>(null);

  const handlers = useMemo<ReviewHandlers>(
    () => ({
      keep: (hunkId: number) => {
        if (!checkpointId) return;
        // The keep that closes the review never comes back from the server.
        setLocalKept((prev) => ({
          checkpointId,
          ids: [
            ...(prev?.checkpointId === checkpointId ? prev.ids : []),
            hunkId,
          ],
        }));
        keepHunk({ checkpointId, hunkId }).catch((error: unknown) => {
          toast.error(errorText(error));
          resync();
        });
      },
      undone: () => {
        if (!checkpointId) return;
        undoneIn.current = fileId;
        // Once the edit is saved, so the server reads the new text.
        flush(fileId)
          .then(() => syncReview({ checkpointId }))
          .then((result) => {
            // The run created the file, so it went away with its last change.
            if (result?.removed) {
              showReverted(
                result,
                `Deleted ${path?.split("/").pop() ?? "the file"}`,
              );
            }
          })
          .catch((error: unknown) => toast.error(errorText(error)));
      },
      restored: () => {
        // An older run's review is open; a newer one may be back. A closed
        // review opens again below.
        if (!checkpointId || closed || undoneIn.current !== fileId) return;
        flush(fileId)
          .then(() => reopenReview({ checkpointId }))
          .catch((error: unknown) => toast.error(errorText(error)));
      },
      blocked: (message: string) => toast.error(message),
      summary: setSummary,
    }),
    [
      checkpointId,
      closed,
      keepHunk,
      syncReview,
      showReverted,
      path,
      reopenReview,
      flush,
      fileId,
      resync,
    ],
  );

  // A closed review whose change is back word for word (⌘Z after the last
  // Undo): open it again. Typing over an undone hunk doesn't count. When the
  // server has nothing to reopen, the changes were kept (Keep all, here or in
  // the Changes panel): stop showing them.
  const reopenCount = closed ? (summary?.untouched ?? 0) : 0;
  useEffect(() => {
    if (!checkpointId || reopenCount === 0) return;
    flush(fileId)
      .then(() => reopenReview({ checkpointId }))
      .then((reopened) => {
        if (reopened) return;
        setLast((prev) =>
          prev?.review.checkpointId === checkpointId ? null : prev,
        );
      })
      .catch((error: unknown) => toast.error(errorText(error)));
  }, [checkpointId, reopenCount, flush, fileId, reopenReview]);

  const handlersRef = useRef<ReviewHandlers | null>(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  }, [handlers]);

  return {
    /** Undefined while loading; null when nothing in this file awaits review. */
    review,
    source,
    /** Whether the review is closed on the server (every hunk kept or undone). */
    closed,
    handlersRef,
    summary: source === null || closed ? null : summary,
  };
};
