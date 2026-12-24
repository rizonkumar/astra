"use client";

import { useQuery } from "convex/react";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";

import { FileTypeIcon, FolderTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import { TextSkeleton } from "@/components/skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { cn } from "@/lib/utils";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

const CodeSkeleton = () => (
  <TextSkeleton lines={6} className="p-4" label="Loading file" />
);

const ReadOnlyCode = dynamic(
  () =>
    import("@/features/sharing/components/read-only-code").then(
      (module) => module.ReadOnlyCode,
    ),
  { ssr: false, loading: CodeSkeleton },
);

/** Pixels: each folder level indents this much, from these starting offsets. */
const TREE_INDENT = 14;
const TREE_BASE_INDENT = 12;
const TREE_ROW_PADDING = 8;

export type Entry = { _id: Id<"files">; name: string; type: "file" | "folder" };

export const FolderEntries = ({
  projectId,
  parentId,
  depth,
  onOpen,
}: {
  projectId: Id<"projects">;
  parentId?: Id<"files">;
  depth: number;
  onOpen: (file: Entry) => void;
}) => {
  const entries = useQuery(api.files.getFolderContents, {
    projectId,
    parentId,
  });
  if (entries === undefined) {
    return (
      <Skeleton
        className="my-1.5 h-3 w-1/2"
        style={{ marginLeft: TREE_BASE_INDENT + depth * TREE_INDENT }}
      />
    );
  }
  if (entries.length === 0) {
    return (
      <p
        className="text-faint-foreground py-1.5 text-[13px]"
        style={{ paddingLeft: TREE_ROW_PADDING + depth * TREE_INDENT }}
      >
        {depth === 0 ? "No files yet" : "Empty folder"}
      </p>
    );
  }
  return (
    <ul aria-label={depth === 0 ? "Project files" : undefined}>
      {entries.map((entry) => (
        <TreeNode
          key={entry._id}
          projectId={projectId}
          entry={entry as Entry}
          depth={depth}
          onOpen={onOpen}
        />
      ))}
    </ul>
  );
};

const TreeNode = ({
  projectId,
  entry,
  depth,
  onOpen,
}: {
  projectId: Id<"projects">;
  entry: Entry;
  depth: number;
  onOpen: (file: Entry) => void;
}) => {
  const [open, setOpen] = useState(false);
  const folder = entry.type === "folder";
  return (
    <li>
      <button
        type="button"
        aria-expanded={folder ? open : undefined}
        onClick={() => (folder ? setOpen(!open) : onOpen(entry))}
        style={{ paddingLeft: TREE_ROW_PADDING + depth * TREE_INDENT }}
        className="hover:bg-muted/60 focus-visible:outline-ring flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md pr-2 text-left text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-9"
      >
        {folder ? (
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-faint-foreground size-3.5 shrink-0",
              open && "rotate-90",
            )}
          />
        ) : (
          <span className="size-3.5 shrink-0" />
        )}
        {folder ? (
          <FolderTypeIcon folderName={entry.name} className="size-4 shrink-0" />
        ) : (
          <FileTypeIcon fileName={entry.name} className="size-4 shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
      </button>
      {folder && open && (
        <FolderEntries
          projectId={projectId}
          parentId={entry._id}
          depth={depth + 1}
          onOpen={onOpen}
        />
      )}
    </li>
  );
};

export const FileViewer = ({
  fileId,
  onBack,
  onOpenInEditor,
}: {
  fileId: Id<"files">;
  onBack: () => void;
  onOpenInEditor: (path: string) => void;
}) => {
  const file = useQuery(api.files.getFile, { id: fileId });
  const path = useQuery(api.files.getFilePath, { id: fileId });
  const fullPath = path?.map((part) => part.name).join("/");
  let content: ReactNode = null;
  if (file === undefined) {
    content = <CodeSkeleton />;
  } else if (!file) {
    content = (
      <p className="text-muted-foreground p-4 text-[13px]">
        This file no longer exists.
      </p>
    );
  } else if (file.storageId) {
    content = (
      <p className="text-muted-foreground p-4 text-[13px]">
        Binary file. Open it in the Editor to view it.
      </p>
    );
  } else {
    content = (
      <ReadOnlyCode fileName={file.name} content={file.content ?? ""} />
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b px-2 pointer-coarse:h-12 pointer-coarse:px-1">
        <IconButton
          type="button"
          size="icon-xs"
          label="Back to files"
          onClick={onBack}
        >
          <ArrowLeftIcon />
        </IconButton>
        <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
          {fullPath ?? file?.name}
        </span>
        {fullPath && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="text-muted-foreground"
            onClick={() => onOpenInEditor(fullPath)}
          >
            <ExternalLinkIcon />
            Open in Editor
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto font-mono text-[12px]">
        {content}
      </div>
    </div>
  );
};
