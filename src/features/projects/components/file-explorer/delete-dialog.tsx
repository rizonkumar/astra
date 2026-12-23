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

import { api } from "../../../../../convex/_generated/api";
import { TRASH_DAYS } from "../../../../../convex/lib/trashLimits";
import type { SelectedEntry } from "./explorer-context";
import { useDeleteFile } from "../../hooks/use-files";
import { getMutationErrorMessage } from "./errors";

interface DeleteDialogProps {
  item: SelectedEntry | null;
  onClose: () => void;
}

export const DeleteDialog = ({ item, onClose }: DeleteDialogProps) => {
  const deleteFile = useDeleteFile();
  const restoreFile = useMutation(api.trash.restoreFile);

  const handleDelete = () => {
    if (!item) return;
    const { name } = item;
    deleteFile({ id: item._id }).then(
      (trashId) =>
        toast(`Deleted ${name}`, {
          duration: 10_000,
          action: {
            label: "Undo",
            onClick: () =>
              void restoreFile({ id: trashId })
                .then((restored) => toast.success(`Restored ${restored.name}`))
                .catch((error: unknown) =>
                  toast.error(
                    getMutationErrorMessage(error, `Couldn't restore ${name}`),
                  ),
                ),
          },
        }),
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
            <span className="text-foreground font-mono break-all">
              {item?.name}
            </span>
            {item?.type === "folder" && " and everything inside it"} will move
            to Recently deleted, where you can restore it for {TRASH_DAYS} days.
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
