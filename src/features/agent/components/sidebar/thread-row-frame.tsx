"use client";

import { EllipsisIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { Id } from "../../../../../convex/_generated/dataModel";
import {
  DeleteThreadDialog,
  InlineTitleInput,
  ThreadMenuItems,
  useThreadMenuActions,
  type ThreadRef,
} from "../thread-actions";

/**
 * Wraps a thread row with its actions: a ⋯ button that replaces the time on
 * hover or focus, the same items on right-click (long-press on touch), inline
 * rename and the delete confirmation.
 */
export const ThreadRowFrame = ({
  thread,
  activeThreadId,
  height,
  canManage,
  children,
}: {
  thread: ThreadRef;
  activeThreadId: Id<"conversations"> | null;
  /** Row height class, so the rename field keeps the row's size. */
  height: string;
  /** False for someone else's thread, unless the project is the reader's. */
  canManage?: boolean;
  children: ReactNode;
}) => {
  const actions = useThreadMenuActions();
  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const items = (kind: "dropdown" | "context") => (
    <ThreadMenuItems
      kind={kind}
      thread={thread}
      canManage={canManage}
      onRename={() => setRenaming(true)}
      onTogglePin={() => void actions.togglePin(thread)}
      onToggleSettled={() => actions.toggleSettled(thread)}
      onCopyLink={() => void actions.copyLink(thread)}
      onToggleArchive={() => actions.toggleArchive(thread, activeThreadId)}
      onDelete={() => setConfirmDelete(true)}
    />
  );

  return (
    <li className="group/row relative" data-menu-open={menuOpen || undefined}>
      {renaming ? (
        <div
          className={cn("bg-muted flex items-center rounded-md px-1.5", height)}
        >
          <InlineTitleInput
            title={thread.title}
            onSave={(title) => actions.rename(thread._id, title)}
            onDone={() => setRenaming(false)}
            className="h-6 text-[13px]"
          />
        </div>
      ) : (
        <ContextMenu>
          {/* On touch the ⋯ is always there: the row keeps clear of it. */}
          <ContextMenuTrigger asChild className="pointer-coarse:pr-10">
            {children}
          </ContextMenuTrigger>
          <ContextMenuContent className="w-48">
            {items("context")}
          </ContextMenuContent>
        </ContextMenu>
      )}
      {!renaming && (
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Options for ${thread.title}`}
              className="text-muted-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground absolute top-1 right-1 size-6 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:top-0 pointer-coarse:right-0 pointer-coarse:size-10 pointer-coarse:opacity-100 [&_svg]:size-3.5"
            >
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="right" className="w-48">
            {items("dropdown")}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <DeleteThreadDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        onConfirm={() => actions.remove(thread, activeThreadId)}
      />
    </li>
  );
};
