"use client";

import { useMutation } from "convex/react";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  Link2Icon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  Trash2Icon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ComponentType } from "react";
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
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from "@/components/ui/context-menu";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { agentHref } from "../lib/routes";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

export interface ThreadRef {
  _id: Id<"conversations">;
  projectId: Id<"projects">;
  title: string;
  pinned: boolean;
  archived: boolean;
  /**
   * "settle" when the thread still asks for attention (review, failed,
   * stopped), "unsettle" once the user settled it; absent when neither fits.
   */
  settle?: "settle" | "unsettle";
}

/** Rename, pin, settle, archive, copy link and delete for one thread, with toasts. */
export const useThreadMenuActions = () => {
  const router = useRouter();
  const renameMutation = useMutation(api.conversations.rename);
  const setPinned = useMutation(api.conversations.setPinned);
  const setArchived = useMutation(api.conversations.setArchived);
  const setSettled = useMutation(api.conversations.setSettled);
  const removeMutation = useMutation(api.conversations.remove);

  return {
    rename: async (id: Id<"conversations">, title: string) => {
      try {
        await renameMutation({ id, title });
        return true;
      } catch (error) {
        toast.error(errorText(error));
        return false;
      }
    },
    togglePin: (thread: ThreadRef) =>
      setPinned({ id: thread._id, pinned: !thread.pinned }).catch(
        (error: unknown) => toast.error(errorText(error)),
      ),
    toggleSettled: (thread: ThreadRef) => {
      const settling = thread.settle === "settle";
      setSettled({ id: thread._id, settled: settling })
        .then(() => {
          if (!settling) return;
          toast("Thread settled", {
            description: "It's out of Review until its next run.",
            action: {
              label: "Undo",
              onClick: () =>
                void setSettled({ id: thread._id, settled: false }),
            },
          });
        })
        .catch((error: unknown) => toast.error(errorText(error)));
    },
    toggleArchive: (thread: ThreadRef, activeThreadId?: string | null) => {
      const archiving = !thread.archived;
      if (archiving && activeThreadId === thread._id) {
        router.replace(agentHref(thread.projectId));
      }
      setArchived({ id: thread._id, archived: archiving })
        .then(() => {
          if (!archiving) return;
          toast("Thread archived", {
            action: {
              label: "Undo",
              onClick: () =>
                void setArchived({ id: thread._id, archived: false }),
            },
          });
        })
        .catch((error: unknown) => toast.error(errorText(error)));
    },
    copyLink: async (thread: ThreadRef) => {
      try {
        await navigator.clipboard.writeText(
          new URL(
            agentHref(thread.projectId, { thread: thread._id }),
            location.origin,
          ).href,
        );
        toast.success("Link copied");
      } catch {
        toast.error("Couldn't copy the link.");
      }
    },
    remove: (thread: ThreadRef, activeThreadId?: string | null) => {
      if (activeThreadId === thread._id) {
        router.replace(agentHref(thread.projectId));
      }
      removeMutation({ id: thread._id }).catch((error: unknown) =>
        toast.error(errorText(error)),
      );
    },
  };
};

export type MenuKind = "dropdown" | "context";

/** Item and separator for a dropdown (⋯) or right-click menu, same props. */
export const MENU_PARTS: Record<
  MenuKind,
  {
    Item: ComponentType<React.ComponentProps<typeof DropdownMenuItem>>;
    Separator: ComponentType;
  }
> = {
  dropdown: { Item: DropdownMenuItem, Separator: DropdownMenuSeparator },
  context: {
    Item: ContextMenuItem as ComponentType<
      React.ComponentProps<typeof DropdownMenuItem>
    >,
    Separator: ContextMenuSeparator,
  },
};

/**
 * The same items for the row's ⋯ menu and its right-click menu: Rename, Pin,
 * Settle, Copy link, Archive, then Delete apart at the bottom.
 */
export const ThreadMenuItems = ({
  kind,
  thread,
  onRename,
  onTogglePin,
  onToggleSettled,
  onCopyLink,
  onToggleArchive,
  onDelete,
}: {
  kind: MenuKind;
  thread: ThreadRef;
  /** Omitted where titles can't be edited in place (Board cards). */
  onRename?: () => void;
  onTogglePin: () => void;
  onToggleSettled?: () => void;
  onCopyLink?: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
}) => {
  const { Item, Separator } = MENU_PARTS[kind];
  return (
    <>
      {onRename && (
        <Item onSelect={onRename}>
          <PencilIcon />
          Rename
        </Item>
      )}
      {!thread.archived && (
        <Item onSelect={onTogglePin}>
          {thread.pinned ? <PinOffIcon /> : <PinIcon />}
          {thread.pinned ? "Unpin" : "Pin to top"}
        </Item>
      )}
      {onToggleSettled && thread.settle && !thread.archived && (
        <Item onSelect={onToggleSettled}>
          {thread.settle === "settle" ? (
            <CircleCheckIcon />
          ) : (
            <CircleDashedIcon />
          )}
          {thread.settle === "settle" ? "Mark as settled" : "Unsettle"}
        </Item>
      )}
      {onCopyLink && (
        <Item onSelect={onCopyLink}>
          <Link2Icon />
          Copy link
        </Item>
      )}
      <Item onSelect={onToggleArchive}>
        {thread.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
        {thread.archived ? "Restore" : "Archive"}
      </Item>
      <Separator />
      <Item variant="destructive" onSelect={onDelete}>
        <Trash2Icon />
        Delete
      </Item>
    </>
  );
};

/** Confirms deleting a thread; its messages go, the files stay. */
export const DeleteThreadDialog = ({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete this thread?</AlertDialogTitle>
        <AlertDialogDescription>
          Its messages are removed for good. Files the agent changed stay as
          they are.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={onConfirm}>
          Delete
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

/**
 * A title edited in place: Enter or blur saves, Escape puts the old title
 * back. Selects the text on open so typing replaces it.
 */
export const InlineTitleInput = ({
  title,
  onSave,
  onDone,
  className,
}: {
  title: string;
  onSave: (title: string) => Promise<boolean> | boolean;
  onDone: () => void;
  className?: string;
}) => {
  const [draft, setDraft] = useState(title);
  const ref = useRef<HTMLInputElement>(null);
  const settled = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const commit = async () => {
    if (settled.current) return;
    settled.current = true;
    const next = draft.trim();
    if (next && next !== title) await onSave(next);
    onDone();
  };

  return (
    <input
      ref={ref}
      aria-label="Thread title"
      value={draft}
      maxLength={80}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => void commit()}
      onClick={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          void commit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          settled.current = true;
          onDone();
        }
      }}
      className={cn(
        "bg-background focus-visible:outline-ring min-w-0 flex-1 rounded-sm px-1 outline-1 -outline-offset-1 outline-(--border) focus-visible:outline-2",
        className,
      )}
    />
  );
};
