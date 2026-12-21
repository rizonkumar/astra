"use client";

import { ChevronRightIcon } from "lucide-react";

import { FileTypeIcon, FolderTypeIcon } from "@/components/file-type-icon";
import { cn } from "@/lib/utils";

import type { SharedEntry, SharedEntryId } from "../lib/file-tree";

interface SharedFileTreeProps {
  childrenOf: Map<SharedEntryId | null, SharedEntry[]>;
  expanded: ReadonlySet<SharedEntryId>;
  selectedId: SharedEntryId | undefined;
  onToggleFolder: (id: SharedEntryId) => void;
  onSelectFile: (id: SharedEntryId) => void;
}

const ROW =
  "hover:bg-muted/60 mx-2 flex h-7 w-[calc(100%-1rem)] items-center gap-1.5 rounded-md pr-2 text-left text-[13px] transition-colors duration-(--duration-fast) pointer-coarse:h-10";

/** Indent per depth level, in px, matching the IDE tree. */
const INDENT = 12;

/** The shared project's files as an expandable, read-only tree. */
export const SharedFileTree = ({
  childrenOf,
  expanded,
  selectedId,
  onToggleFolder,
  onSelectFile,
}: SharedFileTreeProps) => {
  const renderLevel = (parentId: SharedEntryId | null, depth: number) => (
    <ul role={depth === 0 ? undefined : "group"} className="flex flex-col">
      {(childrenOf.get(parentId) ?? []).map((entry) => {
        const paddingLeft = 8 + depth * INDENT;

        if (entry.type === "folder") {
          const isOpen = expanded.has(entry._id);
          return (
            <li key={entry._id}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => onToggleFolder(entry._id)}
                className={ROW}
                style={{ paddingLeft }}
              >
                <ChevronRightIcon
                  aria-hidden
                  className={cn(
                    "text-muted-foreground size-3.5 shrink-0 stroke-[1.5]",
                    isOpen && "rotate-90",
                  )}
                />
                <FolderTypeIcon
                  folderName={entry.name}
                  className="size-4 shrink-0"
                />
                <span className="truncate">{entry.name}</span>
              </button>
              {isOpen ? renderLevel(entry._id, depth + 1) : null}
            </li>
          );
        }

        const isSelected = entry._id === selectedId;
        return (
          <li key={entry._id}>
            <button
              type="button"
              aria-current={isSelected ? "true" : undefined}
              onClick={() => onSelectFile(entry._id)}
              className={cn(
                ROW,
                isSelected && "bg-muted text-foreground",
                !isSelected && "text-foreground/90",
              )}
              style={{ paddingLeft: paddingLeft + 18 }}
            >
              <FileTypeIcon fileName={entry.name} className="size-4 shrink-0" />
              <span className="truncate">{entry.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  return renderLevel(null, 0);
};
