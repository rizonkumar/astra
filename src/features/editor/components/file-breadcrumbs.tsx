"use client";

import {
  BoxIcon,
  BracesIcon,
  CheckIcon,
  ChevronRightIcon,
  HashIcon,
  type LucideIcon,
  ShapesIcon,
  SquareFunctionIcon,
  VariableIcon,
} from "lucide-react";
import { Fragment, useState } from "react";

import { FileTypeIcon, FolderTypeIcon } from "@/components/file-type-icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  useFilePath,
  useFolderContents,
} from "@/features/projects/hooks/use-files";
import { revealInExplorer } from "@/features/workbench/lib/workspace";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useGroupActions } from "../hooks/use-editor";
import { getOutline, revealLine } from "../lib/editor-bridge";
import type { OutlineItem } from "../lib/editor-commands";
import type { GroupIndex } from "../store/use-editor-store";

const CRUMB =
  "hover:text-foreground data-[state=open]:text-foreground data-[state=open]:bg-muted flex h-5 min-w-0 items-center gap-1 rounded-xs px-1 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2";

const MENU = "max-h-80 w-64 overflow-y-auto font-mono text-[12px]";

const KIND_ICONS: Record<OutlineItem["kind"], LucideIcon> = {
  function: SquareFunctionIcon,
  method: SquareFunctionIcon,
  class: BoxIcon,
  variable: VariableIcon,
  type: ShapesIcon,
  rule: BracesIcon,
  heading: HashIcon,
};

interface CrumbProps {
  projectId: Id<"projects">;
  group: GroupIndex;
}

/** Entries next to a crumb: folders reveal in the explorer, files open. */
const SiblingItems = ({
  projectId,
  group,
  parentId,
  currentId,
  enabled,
}: CrumbProps & {
  parentId?: Id<"files">;
  currentId: Id<"files">;
  enabled: boolean;
}) => {
  const entries = useFolderContents({ projectId, parentId, enabled });
  const { openFile } = useGroupActions(projectId, group);

  if (entries === undefined) {
    return (
      <DropdownMenuLabel className="text-muted-foreground font-sans font-normal">
        Loading…
      </DropdownMenuLabel>
    );
  }
  return entries.map((entry) => {
    const isCurrent = entry._id === currentId;
    return (
      <DropdownMenuItem
        key={entry._id}
        aria-current={isCurrent || undefined}
        className={cn(isCurrent && "bg-muted/60 text-foreground")}
        onSelect={() =>
          entry.type === "folder"
            ? revealInExplorer(entry._id)
            : openFile(entry._id)
        }
      >
        {entry.type === "folder" ? (
          <FolderTypeIcon folderName={entry.name} className="size-4" />
        ) : (
          <FileTypeIcon fileName={entry.name} className="size-4" />
        )}
        <span className="truncate" title={entry.name}>
          {entry.name}
        </span>
        {isCurrent && (
          <CheckIcon aria-hidden className="ml-auto size-3.5 stroke-[1.5]" />
        )}
      </DropdownMenuItem>
    );
  });
};

/** A folder crumb: lists its siblings (like VS Code); folders reveal, files open. */
const FolderCrumb = ({
  projectId,
  group,
  folderId,
  parentId,
  name,
}: CrumbProps & {
  folderId: Id<"files">;
  parentId?: Id<"files">;
  name: string;
}) => {
  const [open, setOpen] = useState(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        title={name}
        className={cn(CRUMB, "max-w-40 shrink-0")}
      >
        <FolderTypeIcon folderName={name} className="size-3.5 shrink-0" />
        <span className="truncate">{name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={MENU}>
        <DropdownMenuItem onSelect={() => revealInExplorer(folderId)}>
          Reveal in explorer
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <SiblingItems
          projectId={projectId}
          group={group}
          parentId={parentId}
          currentId={folderId}
          enabled={open}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** The file crumb: an outline of the file's symbols from its syntax tree. */
const FileCrumb = ({
  projectId,
  group,
  fileId,
  parentId,
  name,
}: CrumbProps & {
  fileId: Id<"files">;
  parentId?: Id<"files">;
  name: string;
}) => {
  const [outline, setOutline] = useState<OutlineItem[] | null>(null);

  return (
    <DropdownMenu
      onOpenChange={(open) => setOutline(open ? getOutline(group) : null)}
    >
      <DropdownMenuTrigger
        aria-label={`${name}: go to symbol`}
        className={cn(CRUMB, "text-foreground")}
      >
        <FileTypeIcon fileName={name} className="size-3.5 shrink-0" />
        <span className="truncate">{name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className={MENU}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <DropdownMenuLabel className="label-micro">Symbols</DropdownMenuLabel>
        {outline?.length === 0 && (
          <DropdownMenuLabel className="text-muted-foreground font-sans font-normal">
            No symbols in this file.
          </DropdownMenuLabel>
        )}
        {outline?.map((item, index) => {
          const Icon = KIND_ICONS[item.kind];
          return (
            <DropdownMenuItem
              key={`${item.line}:${index}`}
              onSelect={() => revealLine(group, item.line)}
              style={{ paddingLeft: 8 + Math.min(item.depth, 5) * 12 }}
            >
              <Icon className="text-muted-foreground size-3.5" />
              <span className="truncate">{item.label}</span>
              <span className="text-muted-foreground ml-auto tabular-nums">
                {item.line}
              </span>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="label-micro">Files</DropdownMenuLabel>
        <SiblingItems
          projectId={projectId}
          group={group}
          parentId={parentId}
          currentId={fileId}
          enabled={outline !== null}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** Path of the file in `group`: each crumb lists its siblings; the file also lists its symbols. */
export const FileBreadcrumbs = ({
  projectId,
  group,
  fileId,
}: CrumbProps & { fileId: Id<"files"> }) => {
  const path = useFilePath(fileId);

  return (
    <nav
      aria-label={group > 0 ? `File path, group ${group + 1}` : "File path"}
      className="bg-background text-muted-foreground flex h-6 shrink-0 items-center gap-0.5 overflow-hidden px-2 font-mono text-[11.5px]"
    >
      {path?.map((segment, index) => {
        const isLast = index === path.length - 1;
        return (
          <Fragment key={segment._id}>
            {isLast ? (
              <FileCrumb
                projectId={projectId}
                group={group}
                fileId={segment._id}
                parentId={path[index - 1]?._id}
                name={segment.name}
              />
            ) : (
              <FolderCrumb
                projectId={projectId}
                group={group}
                folderId={segment._id}
                parentId={path[index - 1]?._id}
                name={segment.name}
              />
            )}
            {!isLast && (
              <ChevronRightIcon aria-hidden className="size-3 shrink-0" />
            )}
          </Fragment>
        );
      })}
    </nav>
  );
};
