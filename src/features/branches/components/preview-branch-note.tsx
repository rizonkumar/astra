"use client";

import { useQuery } from "convex/react";
import { GitForkIcon } from "lucide-react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  useEditorBranch,
  useEditorBranchStore,
} from "../store/use-editor-branch";

/**
 * The page has one WebContainer, shared by the preview and the agent's
 * commands, and it holds main's files. While the editor views a branch, says
 * so above the preview instead of letting it pass for the branch.
 */
export const PreviewBranchNote = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const branchId = useEditorBranch(projectId);
  const branch = useQuery(api.branches.get, branchId ? { branchId } : "skip");
  if (!branchId || branch?.status !== "open") return null;
  return (
    <p
      role="note"
      className="bg-sidebar text-muted-foreground flex h-7 shrink-0 items-center gap-1.5 border-b px-2.5 text-[12px]"
    >
      <GitForkIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">
        Preview runs main.{" "}
        <span className="text-foreground font-mono text-[11.5px]">
          {branch.name}
        </span>{" "}
        shows here once merged.
      </span>
      <button
        type="button"
        onClick={() =>
          useEditorBranchStore.getState().setBranch(projectId, null)
        }
        className="hover:text-foreground ml-auto shrink-0 rounded-sm px-1 underline-offset-2 outline-none hover:underline focus-visible:outline-2"
      >
        View main
      </button>
    </p>
  );
};
