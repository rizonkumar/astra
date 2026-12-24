"use client";

import { useConvex } from "convex/react";
import { CopyIcon, FileDownIcon } from "lucide-react";
import type { ComponentType } from "react";

import type { DropdownMenuItem } from "@/components/ui/dropdown-menu";

import type { Id } from "../../../../convex/_generated/dataModel";
import { copyThreadAsMarkdown } from "../lib/copy-thread";

/** Menu items that take a whole thread along: prompts and replies as text. */
export const ThreadMarkdownItems = ({
  threadId,
  Item,
}: {
  threadId: Id<"conversations">;
  Item: ComponentType<React.ComponentProps<typeof DropdownMenuItem>>;
}) => {
  const convex = useConvex();
  return (
    <>
      <Item
        onSelect={() =>
          void copyThreadAsMarkdown(convex, threadId, "clipboard")
        }
      >
        <CopyIcon />
        Copy as Markdown
      </Item>
      <Item
        onSelect={() => void copyThreadAsMarkdown(convex, threadId, "file")}
      >
        <FileDownIcon />
        Download as Markdown
      </Item>
    </>
  );
};
