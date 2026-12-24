"use client";

import { BookOpenTextIcon, ImageIcon, Table2Icon } from "lucide-react";

import { IconButton } from "@/features/projects/components/workspace/icon-button";

import type { Id } from "../../../../convex/_generated/dataModel";
import { viewKindOf, type FileViewKind } from "../lib/kinds";
import { useFileViewOpen, useFileViewStore } from "../store/use-file-view";

const VIEWS: Record<
  FileViewKind,
  { label: string; icon: typeof BookOpenTextIcon }
> = {
  markdown: { label: "Markdown preview", icon: BookOpenTextIcon },
  svg: { label: "Picture", icon: ImageIcon },
  table: { label: "Table", icon: Table2Icon },
};

/** Switches a file between its preview, picture or table and its source. */
export const FileViewToggle = ({
  fileId,
  name,
  className,
}: {
  fileId: Id<"files">;
  name: string;
  className?: string;
}) => {
  const open = useFileViewOpen(fileId, name);
  const kind = viewKindOf(name);
  if (!kind) return null;
  const { label, icon: Icon } = VIEWS[kind];
  return (
    <IconButton
      label={label}
      pressed={open}
      className={className}
      onClick={() => useFileViewStore.getState().toggle(fileId)}
    >
      <Icon />
    </IconButton>
  );
};
