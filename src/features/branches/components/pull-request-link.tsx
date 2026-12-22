"use client";

import {
  GitMergeIcon,
  GitPullRequestArrowIcon,
  GitPullRequestClosedIcon,
} from "lucide-react";
import { useEffect } from "react";

import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";

export interface PullRequestInfo {
  number: number;
  url: string;
  state: "open" | "closed" | "merged";
}

const STATE = {
  open: { label: "Open", icon: GitPullRequestArrowIcon, className: "" },
  merged: { label: "Merged", icon: GitMergeIcon, className: "" },
  closed: {
    label: "Closed",
    icon: GitPullRequestClosedIcon,
    className: "text-faint-foreground",
  },
} as const;

/** Branches whose PR state was refreshed this page load. */
const refreshed = new Set<string>();

/**
 * "#12 Open" linking to the pull request on GitHub. An open PR's state is
 * read again from GitHub once per page load, so a merge there shows here.
 */
export const PullRequestLink = ({
  branchId,
  pr,
  refresh = true,
  className,
}: {
  branchId: Id<"branches">;
  pr: PullRequestInfo;
  /** Ask GitHub for its state once; only the project's owner may. */
  refresh?: boolean;
  className?: string;
}) => {
  useEffect(() => {
    if (!refresh || pr.state !== "open" || refreshed.has(branchId)) return;
    refreshed.add(branchId);
    void fetch("/api/branches/pull-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branchId, refresh: true }),
    }).then(
      (response) => {
        if (!response.ok) refreshed.delete(branchId);
      },
      () => {
        // Try again on the next mount.
        refreshed.delete(branchId);
      },
    );
  }, [branchId, pr.state, refresh]);

  const state = STATE[pr.state];
  const Icon = state.icon;
  return (
    <a
      href={pr.url}
      target="_blank"
      rel="noopener noreferrer"
      title={`Pull request #${pr.number} on GitHub (${state.label.toLowerCase()})`}
      onClick={(event) => event.stopPropagation()}
      className={cn(
        "text-muted-foreground hover:text-foreground hover:bg-muted/60 focus-visible:outline-ring inline-flex h-6 shrink-0 items-center gap-1 rounded-sm px-1.5 text-[11.5px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10",
        state.className,
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      <span className="font-mono tabular-nums">#{pr.number}</span>
      <span>{state.label}</span>
    </a>
  );
};
