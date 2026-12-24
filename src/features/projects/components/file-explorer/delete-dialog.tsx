"use client";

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

import { TRASH_DAYS } from "../../../../../convex/lib/trashLimits";
import { describeEntries, type TreeEntry } from "./selection";
import { useLast } from "./use-last";

/** Paths named in the confirmation; the rest are counted. */
const MAX_NAMED = 5;

interface DeleteDialogProps {
  /** What to delete; null while the dialog is closed. */
  items: readonly TreeEntry[] | null;
  onDelete: (items: readonly TreeEntry[]) => void;
  onClose: () => void;
  /** The dialog is gone; may put focus elsewhere than where it was. */
  onCloseAutoFocus: (event: Event) => void;
}

const OneItem = ({ item }: { item: TreeEntry }) => (
  <>
    <AlertDialogTitle>Delete {item.type}?</AlertDialogTitle>
    <AlertDialogDescription>
      <span className="text-foreground font-mono break-all">{item.name}</span>
      {item.type === "folder" && " and everything inside it"} will move to
      Recently deleted, where you can restore it for {TRASH_DAYS} days.
    </AlertDialogDescription>
  </>
);

const ManyItems = ({ items }: { items: readonly TreeEntry[] }) => {
  const folders = items.filter((item) => item.type === "folder").length;
  const more = items.length - MAX_NAMED;
  return (
    <>
      <AlertDialogTitle>Delete {describeEntries(items)}?</AlertDialogTitle>
      <AlertDialogDescription asChild>
        <div className="flex min-w-0 flex-col gap-2">
          <ul className="text-foreground font-mono text-xs leading-5">
            {items.slice(0, MAX_NAMED).map((item) => (
              <li key={item._id} className="truncate" title={item.path}>
                {item.path}
                {item.type === "folder" && "/"}
              </li>
            ))}
            {more > 0 && (
              <li className="text-muted-foreground">and {more} more</li>
            )}
          </ul>
          <p>
            They will move to Recently deleted
            {folders > 0 &&
              `, with everything inside the folder${folders > 1 ? "s" : ""}`}
            . You can restore them for {TRASH_DAYS} days.
          </p>
        </div>
      </AlertDialogDescription>
    </>
  );
};

export const DeleteDialog = ({
  items,
  onDelete,
  onClose,
  onCloseAutoFocus,
}: DeleteDialogProps) => {
  const shown = useLast(items) ?? [];
  return (
    <AlertDialog
      open={items !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          {shown.length === 1 ? (
            <OneItem item={shown[0]} />
          ) : (
            <ManyItems items={shown} />
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (items) onDelete(items);
              onClose();
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
