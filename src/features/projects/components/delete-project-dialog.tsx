"use client";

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

import type { Doc } from "../../../../convex/_generated/dataModel";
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

  const handleDelete = () => {
    if (!project) return;
    removeProject({ id: project._id })
      .then(() => {
        toast.success(`Deleted ${project.name}`);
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
            This permanently removes the project, its files and its agent
            conversations. It can&apos;t be undone.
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
