"use client";

import { useQuery } from "convex/react";
import { GitBranchIcon } from "lucide-react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/**
 * The thread's branch in the header: its name and how many files it
 * changed; opens the branch's review. Nothing for main-line threads.
 */
export const ThreadBranchChip = ({
  conversationId,
  onOpen,
}: {
  conversationId: Id<"conversations">;
  onOpen: () => void;
}) => {
  const branch = useQuery(api.branches.forConversation, { conversationId });
  if (!branch) return null;
  const open = branch.status === "open";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            "hover:bg-muted/70 focus-visible:outline-ring flex h-7 max-w-[14rem] min-w-0 items-center gap-1.5 rounded-md px-1.5 text-[12px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10",
            open ? "text-muted-foreground" : "text-faint-foreground",
          )}
        >
          <GitBranchIcon aria-hidden className="size-3.5 shrink-0" />
          {/* On a phone the thread's title needs the room. */}
          <span className="min-w-0 truncate font-mono max-sm:sr-only">
            {branch.name}
          </span>
          {open && branch.changes > 0 && (
            <span className="text-faint-foreground shrink-0 font-mono tabular-nums">
              {branch.changes}
            </span>
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {open
          ? `${branch.changes} changed ${branch.changes === 1 ? "file" : "files"} on this branch. Review and merge`
          : branch.status === "merged"
            ? "Merged into main"
            : "Discarded"}
      </TooltipContent>
    </Tooltip>
  );
};
