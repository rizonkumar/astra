"use client";

import { useMutation } from "convex/react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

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

  const handleDelete = () => {
    if (!project) return;
    removeProject({ id: project._id })
      .then(() => {
        toast(`Deleted ${project.name}`, {
          action: {
            label: "Undo",
            onClick: () =>
              void restoreProject({ id: project._id }).catch(() =>
                toast.error("Couldn't bring the project back"),
              ),
          },
        });
        onDeleted?.();
      })
      .catch(() => toast.error("Couldn't delete the project"));
  };

  return (
    <AlertDialog open={project !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {project?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its files and agent threads go with it. You can restore it from
            Recently deleted for {TRASH_DAYS} days.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={handleDelete}>
            Delete project
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
