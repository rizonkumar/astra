"use client";

import { useQuery } from "convex/react";
import { GitForkIcon } from "lucide-react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useEditorBranch } from "../store/use-editor-branch";

/**
 * While the editor views a branch the preview doesn't run, says so above the
 * preview instead of letting it pass for the branch, and offers to switch.
 */
export const PreviewBranchNote = ({
  projectId,
  shown,
  onShow,
}: {
  projectId: Id<"projects">;
  /** The branch the preview runs; null for main. */
  shown: Id<"branches"> | null;
  onShow: (branchId: Id<"branches">) => void;
}) => {
  const branchId = useEditorBranch(projectId);
  const branch = useQuery(api.branches.get, branchId ? { branchId } : "skip");
  if (!branchId || branchId === shown || branch?.status !== "open") return null;
  return (
    <p
      role="note"
      className="bg-sidebar text-muted-foreground flex min-h-7 shrink-0 items-center gap-1.5 border-b px-2.5 text-[12px]"
    >
      <GitForkIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">
        This preview isn&apos;t the branch you&apos;re editing,{" "}
        <span className="text-foreground font-mono text-[11.5px]">
          {branch.name}
        </span>
        .
      </span>
      <button
        type="button"
        onClick={() => onShow(branchId)}
        className="bg-muted hover:text-foreground focus-visible:outline-ring ml-auto shrink-0 rounded-sm px-1.5 py-0.5 transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:py-2"
      >
        Preview it
      </button>
    </p>
  );
};
