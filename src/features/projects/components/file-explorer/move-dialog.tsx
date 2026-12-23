"use client";

import { useMemo, useState } from "react";

import { FolderTypeIcon } from "@/components/file-type-icon";
import {
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkbenchCommand } from "@/features/workbench/components/workbench-dialog";
import { useProjectFolders } from "@/features/workbench/hooks/use-project-paths";

import type { Id } from "../../../../../convex/_generated/dataModel";
import {
  canDropAll,
  describeEntries,
  toDragged,
  type TreeEntry,
} from "./selection";
import { useLast } from "./use-last";

/** Folders drawn at once; typing narrows them down. */
const MAX_SHOWN = 100;

interface MoveDialogProps {
  projectId: Id<"projects">;
  /** What to move; null while the dialog is closed. */
  items: readonly TreeEntry[] | null;
  /** Resolves to why nothing was moved, or null once it was. */
  onMove: (
    items: readonly TreeEntry[],
    parentId: Id<"files"> | undefined,
  ) => Promise<string | null>;
  onClose: () => void;
  /** The dialog has gone; puts focus back in the tree. */
  onClosed: () => void;
}

const MoveContent = ({
  projectId,
  items,
  onMove,
  onClose,
}: Omit<MoveDialogProps, "items" | "onClosed"> & {
  items: readonly TreeEntry[];
}) => {
  const { folders, isLoading } = useProjectFolders(projectId);
  const [search, setSearch] = useState("");
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = useMemo(() => {
    const dragged = items.map(toDragged);
    const query = search.trim().toLowerCase();
    const root = { id: undefined, name: "Project root", path: "" };
    return [root, ...folders].filter(
      ({ id, name, path }) =>
        (path || name).toLowerCase().includes(query) &&
        canDropAll(dragged, id, path),
    );
  }, [folders, items, search]);

  const move = async (parentId: Id<"files"> | undefined) => {
    if (moving) return;
    setMoving(true);
    setError(null);
    const problem = await onMove(items, parentId);
    setMoving(false);
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <WorkbenchCommand shouldFilter={false} aria-busy={moving}>
      <CommandInput
        autoFocus
        value={search}
        onValueChange={(value) => {
          setSearch(value);
          setError(null);
        }}
        placeholder="Move to folder…"
        aria-label="Folder"
      />
      {error && (
        <p
          role="alert"
          className="text-destructive border-b px-3.5 py-2 text-[13px] break-words"
        >
          {error}
        </p>
      )}
      <CommandList>
        {isLoading ? (
          <div
            className="flex flex-col gap-3 p-3"
            role="status"
            aria-busy="true"
            aria-label="Loading folders"
          >
            {[40, 56, 48].map((width) => (
              <Skeleton
                key={width}
                className="h-3"
                style={{ width: `${width}%` }}
              />
            ))}
          </div>
        ) : (
          <>
            <CommandEmpty>
              {search.trim() ? "No folders match." : "No other folder yet."}
            </CommandEmpty>
            {options.slice(0, MAX_SHOWN).map(({ id, name, path }) => (
              <CommandItem
                key={id ?? "root"}
                value={id ?? "root"}
                disabled={moving}
                onSelect={() => void move(id)}
              >
                <FolderTypeIcon folderName={name} className="size-4 shrink-0" />
                <span className="truncate" title={path || undefined}>
                  {path || name}
                </span>
              </CommandItem>
            ))}
            {options.length > MAX_SHOWN && (
              <p className="text-muted-foreground px-3.5 py-2 text-xs">
                Type to find more folders.
              </p>
            )}
          </>
        )}
      </CommandList>
    </WorkbenchCommand>
  );
};

/** Picks the folder one or more entries move to. */
export const MoveDialog = ({
  items,
  onClose,
  onClosed,
  ...props
}: MoveDialogProps) => {
  const shown = useLast(items);
  return (
    <Dialog open={items !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 max-sm:top-0 max-sm:max-w-full max-sm:rounded-t-none max-sm:border-x-0 max-sm:border-t-0 sm:max-w-md"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader className="border-b px-3.5 py-2.5">
          <DialogTitle className="truncate text-[13px] leading-5">
            Move{" "}
            {shown?.length === 1 ? shown[0].name : describeEntries(shown ?? [])}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Pick the folder to move to
          </DialogDescription>
        </DialogHeader>
        {shown && <MoveContent {...props} items={shown} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
};
