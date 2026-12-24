"use client";

import { useMutation } from "convex/react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { toastUndo } from "@/lib/undo-toast";

import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { TRASH_DAYS } from "../../../../convex/lib/trashLimits";
import { useRemoveProject } from "../hooks/use-projects";

interface DeleteProjectDialogProps {
  project: Doc<"projects"> | null;
  onOpenChange: (open: boolean) => void;
  /** Runs once the project is gone, e.g. to leave its page. */
  onDeleted?: () => void;
}

export const DeleteProjectDialog = ({
  project,
  onOpenChange,
  onDeleted,
}: DeleteProjectDialogProps) => {
  const removeProject = useRemoveProject();
  const restoreProject = useMutation(api.trash.restoreProject);

  const remove = async () => {
    if (!project) return;
    await removeProject({ id: project._id });
    toastUndo(`Deleted ${project.name}`, () =>
      restoreProject({ id: project._id }),
    );
    onDeleted?.();
  };

  return (
    <ConfirmDialog
      open={project !== null}
      onOpenChange={onOpenChange}
      title={`Delete ${project?.name}?`}
      action="Delete project"
      onConfirm={remove}
      failed="Couldn't delete the project. Try again."
    >
      Its files and threads go with it, replies the agent is writing stop, and
      people you share it with can&apos;t open it. You can restore the project
      from Recently deleted for {TRASH_DAYS} days.
    </ConfirmDialog>
  );
};
