"use client";

import {
  BoxIcon,
  BracesIcon,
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

/** A folder crumb: lists the folder's entries; files open, folders reveal. */
const FolderCrumb = ({
  projectId,
  group,
  folderId,
  name,
}: CrumbProps & { folderId: Id<"files">; name: string }) => {
  const [open, setOpen] = useState(false);
  const entries = useFolderContents({
    projectId,
    parentId: folderId,
    enabled: open,
  });
  const { openFile } = useGroupActions(projectId, group);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger className={cn(CRUMB, "shrink-0")}>
        <FolderTypeIcon folderName={name} className="size-3.5 shrink-0" />
        <span className="truncate">{name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={MENU}>
        <DropdownMenuItem onSelect={() => revealInExplorer(folderId)}>
          Reveal in explorer
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {entries === undefined && (
          <DropdownMenuLabel className="text-muted-foreground font-normal">
            Loading…
          </DropdownMenuLabel>
        )}
        {entries?.map((entry) => (
          <DropdownMenuItem
            key={entry._id}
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
            <span className="truncate">{entry.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** The file crumb: an outline of the file's symbols from its syntax tree. */
const FileCrumb = ({ group, name }: { group: GroupIndex; name: string }) => {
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** Path of the file in `group`: folders list their entries, the file lists its symbols. */
export const FileBreadcrumbs = ({
  projectId,
  group,
  fileId,
}: CrumbProps & { fileId: Id<"files"> }) => {
  const path = useFilePath(fileId);

  return (
    <nav
      aria-label="File path"
      className="bg-background text-muted-foreground flex h-7 shrink-0 items-center gap-0.5 overflow-hidden border-b px-2 font-mono text-[11.5px]"
    >
      {path?.map((segment, index) => {
        const isLast = index === path.length - 1;
        return (
          <Fragment key={segment._id}>
            {isLast ? (
              <FileCrumb group={group} name={segment.name} />
            ) : (
              <FolderCrumb
                projectId={projectId}
                group={group}
                folderId={segment._id}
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
