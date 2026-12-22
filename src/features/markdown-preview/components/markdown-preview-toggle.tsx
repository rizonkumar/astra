"use client";

import { BookOpenTextIcon } from "lucide-react";

import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useFile } from "@/features/projects/hooks/use-files";

import type { Id } from "../../../../convex/_generated/dataModel";
import { isMarkdownFile } from "../lib/document";
import {
  useMarkdownPreviewOpen,
  useMarkdownPreviewStore,
} from "../store/use-markdown-preview";

/** Opens and closes the preview of the group's Markdown file. */
export const MarkdownPreviewToggle = ({ fileId }: { fileId: Id<"files"> }) => {
  const name = useFile(fileId)?.name;
  const open = useMarkdownPreviewOpen(fileId);
  if (!name || !isMarkdownFile(name)) return null;
  return (
    <IconButton
      label="Markdown preview"
      pressed={open}
      onClick={() => useMarkdownPreviewStore.getState().toggle(fileId)}
    >
      <BookOpenTextIcon />
    </IconButton>
  );
};
