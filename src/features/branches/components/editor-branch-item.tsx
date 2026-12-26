"use client";

import { useQuery } from "convex/react";
import { CheckIcon, GitForkIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { flushAllSaves } from "@/features/editor/lib/autosave";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  useEditorBranch,
  useEditorBranchStore,
} from "../store/use-editor-branch";

const rowClass =
  "hover:bg-muted focus-visible:bg-muted flex h-8 w-full min-w-0 items-center gap-2 rounded-sm px-2 text-left text-[12.5px] outline-none pointer-coarse:h-10";

/**
 * Which files the editor shows: main, or one of the project's open thread
 * branches. On a branch, files read the branch's text and saves go to it.
 */
export const EditorBranchItem = ({
  projectId,
  className,
}: {
  projectId: Id<"projects">;
  className?: string;
}) => {
  const branches = useQuery(api.branches.listOpen, { projectId });
  const viewing = useEditorBranch(projectId);
  const setBranch = useEditorBranchStore((store) => store.setBranch);
  const [open, setOpen] = useState(false);
  const current = branches?.find((branch) => branch._id === viewing) ?? null;

  // A branch that was merged or discarded meanwhile: back to main.
  useEffect(() => {
    if (branches && viewing && !current) setBranch(projectId, null);
  }, [branches, viewing, current, projectId, setBranch]);

  // On main with nothing to switch to, it would only repeat the Git branch.
  if (!viewing && !branches?.length) return null;
  const count = branches?.length ?? 0;

  const select = (branchId: Id<"branches"> | null) => {
    setOpen(false);
    if (branchId === viewing) return;
    // Unsaved edits land where they were made before the view switches.
    void flushAllSaves(async () => undefined).then(
      () => setBranch(projectId, branchId),
      () => toast.error("Couldn't save your edits, so the branch stays open."),
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={
            current
              ? `Editor branch: ${current.name}${current.changes > 0 ? ` ${current.changes} changed` : ""}. Switch branch`
              : `Editor branch: main. ${plural(count, "branch", "branches")} to switch to`
          }
          title={
            current
              ? `Viewing ${current.name}: edits save to this branch`
              : `Viewing main: switch to one of ${count} open thread ${count === 1 ? "branch" : "branches"}`
          }
          className={cn(
            "hover:bg-muted/70 hover:text-foreground flex h-full max-w-48 shrink-0 items-center gap-1.5 px-2 whitespace-nowrap transition-colors duration-(--duration-fast) outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
            current && "bg-muted text-foreground",
            className,
          )}
        >
          <GitForkIcon className="size-3.5 shrink-0" />
          <span className="truncate">
            {current?.name ?? plural(count, "branch", "branches")}
          </span>
          {current && current.changes > 0 && (
            <span className="text-faint-foreground tabular-nums">
              {current.changes}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="View branch"
        side="top"
        align="start"
        className="w-72 p-1 font-sans"
      >
        <p className="label-micro text-faint-foreground px-2 pt-1.5 pb-1">
          View branch
        </p>
        <button type="button" className={rowClass} onClick={() => select(null)}>
          <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
            main
          </span>
          <span className="text-faint-foreground text-[11.5px]">
            Project files
          </span>
          {!current && <CheckIcon className="size-3.5 shrink-0" />}
        </button>
        {branches === undefined ? (
          <p className="text-faint-foreground px-2 py-1.5 text-xs">Loading…</p>
        ) : branches.length === 0 ? (
          <p className="text-muted-foreground px-2 py-1.5 text-xs">
            No thread branches yet. Agent threads run on their own branch by
            default.
          </p>
        ) : (
          branches.map((branch) => (
            <button
              key={branch._id}
              type="button"
              className={rowClass}
              onClick={() => select(branch._id)}
            >
              <span
                className="min-w-0 flex-1 truncate font-mono text-[12px]"
                title={branch.name}
              >
                {branch.name}
              </span>
              <span className="text-faint-foreground shrink-0 text-[11.5px] tabular-nums">
                {plural(branch.changes, "file")}
              </span>
              {branch._id === current?._id && (
                <CheckIcon className="size-3.5 shrink-0" />
              )}
            </button>
          ))
        )}
        {current && (
          <p className="text-muted-foreground mt-1 border-t px-2 pt-2 pb-1.5 text-xs">
            Edits save to {current.name}. Its changed files, including ones only
            the branch has, are listed in the Explorer.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
};
