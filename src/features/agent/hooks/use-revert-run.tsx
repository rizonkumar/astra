"use client";

import { useConvex, useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useRevertToast } from "./use-revert-toast";

/**
 * Reverts what a run changed and is still waiting for review. It happens at
 * once, with an Undo; only a run too large to undo that for asks first, in
 * `dialog`.
 */
export const useRevertRun = () => {
  const convex = useConvex();
  const revertRun = useMutation(api.checkpoints.revertRun);
  const showReverted = useRevertToast();
  const [reverting, setReverting] = useState(false);
  const [asking, setAsking] = useState<Id<"messages"> | null>(null);

  const run = async (messageId: Id<"messages">) =>
    showReverted(await revertRun({ messageId }), "Reverted the run");

  const revert = async (messageId: Id<"messages">) => {
    setReverting(true);
    try {
      const canUndo = await convex.query(api.checkpoints.canUndoRevertRun, {
        messageId,
      });
      if (canUndo) await run(messageId);
      else setAsking(messageId);
    } catch (error) {
      toast.error(errorText(error, "Couldn't revert the run. Try again."));
    } finally {
      setReverting(false);
    }
  };

  const dialog = (
    <ConfirmDialog
      open={asking !== null}
      onOpenChange={(open) => !open && setAsking(null)}
      title="Revert all changes from this run?"
      action="Revert all"
      onConfirm={() => asking && run(asking)}
      failed="Couldn't revert the run. Try again."
    >
      There are too many to undo this afterwards. Changes you already kept, and
      your own edits, stay. Files the agent created move to Recently deleted.
    </ConfirmDialog>
  );

  return { revert, reverting, dialog };
};
