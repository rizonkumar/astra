"use client";

import { BookmarkIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { FileTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import {
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useEditorBranch } from "@/features/branches/store/use-editor-branch";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import {
  useCloseOverlay,
  WorkbenchCommand,
  WorkbenchDialog,
} from "@/features/workbench/components/workbench-dialog";

import type { Id } from "../../../../convex/_generated/dataModel";
import { placeBookmarks, type PlacedBookmark } from "../lib/bookmarks";
import { clearBookmarks, openBookmark, removeBookmark } from "../lib/navigate";
import {
  currentBookmarks,
  getBookmarks,
  useBookmarksStore,
} from "../store/use-bookmarks";

/** Enough to choose from; typing narrows the rest. */
const MAX_SHOWN = 200;

interface BookmarksDialogProps {
  projectId: Id<"projects">;
  isDesktop: boolean;
}

const NoBookmarks = () => {
  const shortcut = useShortcutText("editor.toggleBookmark");
  return (
    <EmptyState icon={BookmarkIcon} title="No bookmarks yet">
      Click a line number to mark its line
      {shortcut ? `, or press ${shortcut} at the cursor` : ""}. Marks stay in
      this browser.
    </EmptyState>
  );
};

const Bookmarks = ({ projectId, isDesktop }: BookmarksDialogProps) => {
  const close = useCloseOverlay();
  const branchId = useEditorBranch(projectId);
  const files = useBookmarksStore((store) =>
    getBookmarks(store, projectId, branchId),
  );
  const paths = useBookmarksStore((store) => store.paths);
  const [search, setSearch] = useState("");
  const input = useRef<HTMLInputElement>(null);

  // What was marked or typed a moment ago shows too.
  useEffect(() => void currentBookmarks(projectId), [projectId]);

  const marks = useMemo(
    () => placeBookmarks(files, (fileId) => paths.get(fileId)),
    [files, paths],
  );
  const { groups, matches } = useMemo(() => {
    const query = search.trim().toLowerCase();
    const found = marks.filter(
      ({ path, lines }) =>
        !query ||
        path.toLowerCase().includes(query) ||
        lines[0]?.toLowerCase().includes(query),
    );
    const byPath = new Map<string, PlacedBookmark[]>();
    for (const mark of found.slice(0, MAX_SHOWN)) {
      const group = byPath.get(mark.path);
      if (group) group.push(mark);
      else byPath.set(mark.path, [mark]);
    }
    return { groups: [...byPath], matches: found.length };
  }, [marks, search]);

  if (Object.keys(files).length === 0) return <NoBookmarks />;

  return (
    <WorkbenchCommand shouldFilter={false}>
      <CommandInput
        ref={input}
        autoFocus
        value={search}
        onValueChange={setSearch}
        placeholder="Search bookmarks by code or file"
        aria-label="Filter bookmarks"
      />
      <CommandList>
        <CommandEmpty>
          {marks.length === 0 ? "Loading bookmarks…" : "No bookmarks match."}
        </CommandEmpty>
        {groups.map(([path, items]) => (
          <CommandGroup
            key={path}
            heading={
              <span className="flex min-w-0 items-center gap-1.5 tracking-normal normal-case">
                <FileTypeIcon
                  fileName={path.split("/").pop() ?? path}
                  className="size-3.5 shrink-0"
                />
                <span className="truncate font-mono">{path}</span>
              </span>
            }
          >
            {items.map((mark) => (
              <CommandItem
                key={mark.line}
                value={`${path}:${mark.line}`}
                className="group/row"
                onSelect={() =>
                  close(() => openBookmark(projectId, isDesktop, mark), {
                    movesFocus: true,
                  })
                }
              >
                <span className="text-faint-foreground w-9 shrink-0 text-right font-mono text-[11px] tabular-nums">
                  {mark.line}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs">
                  {mark.lines[0]?.trim() || (
                    <span className="text-faint-foreground">Empty line</span>
                  )}
                </span>
                <button
                  type="button"
                  aria-label={`Remove the bookmark on line ${mark.line} of ${path}`}
                  title="Remove bookmark"
                  onClick={(event) => {
                    event.stopPropagation();
                    removeBookmark(projectId, mark);
                    input.current?.focus();
                  }}
                  // Enter here is for this button, not the row.
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.stopPropagation();
                  }}
                  className="text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-ring flex size-6 shrink-0 items-center justify-center rounded-sm opacity-0 outline-none group-hover/row:opacity-100 group-data-[selected=true]/row:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 pointer-coarse:size-9 pointer-coarse:opacity-100"
                >
                  <XIcon className="size-3.5" />
                </button>
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
        {matches > MAX_SHOWN && (
          <p className="text-muted-foreground px-3 py-2 text-xs">
            Showing the first {MAX_SHOWN} of {matches}. Type to narrow them
            down.
          </p>
        )}
      </CommandList>
      <div className="flex items-center justify-between gap-3 border-t px-3 py-1.5">
        <span className="text-faint-foreground min-w-0 truncate text-xs">
          {branchId ? "On the branch you are viewing" : "Kept in this browser"}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground h-7 text-xs pointer-coarse:h-9"
          onClick={() => close(() => clearBookmarks(projectId))}
        >
          Remove all
        </Button>
      </div>
    </WorkbenchCommand>
  );
};

/** ⌘K L: every line this person marked, by file. */
export const BookmarksDialog = (props: BookmarksDialogProps) => (
  <WorkbenchDialog
    overlay="bookmarks"
    title="Bookmarks"
    description="Choose a bookmark to open it in the editor"
    className="sm:max-w-2xl"
  >
    <Bookmarks {...props} />
  </WorkbenchDialog>
);
