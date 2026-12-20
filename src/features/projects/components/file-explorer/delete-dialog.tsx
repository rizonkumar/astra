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

import type { FileEntry } from "../../../../../convex/lib/files";
import { useDeleteFile } from "../../hooks/use-files";
import { getMutationErrorMessage } from "./errors";

interface DeleteDialogProps {
  item: FileEntry | null;
  onClose: () => void;
}

export const DeleteDialog = ({ item, onClose }: DeleteDialogProps) => {
  const deleteFile = useDeleteFile();

  const handleDelete = () => {
    if (!item) return;
    deleteFile({ id: item._id }).then(
      () => toast.success(`Deleted ${item.name}`),
      (error: unknown) =>
        toast.error(getMutationErrorMessage(error, "Couldn't delete")),
    );
    onClose();
  };

  return (
    <AlertDialog
      open={item !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete {item?.type === "folder" ? "folder" : "file"}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            <span className="text-foreground font-mono">{item?.name}</span>
            {item?.type === "folder" && " and everything inside it"} will be
            permanently deleted. This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={handleDelete}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
