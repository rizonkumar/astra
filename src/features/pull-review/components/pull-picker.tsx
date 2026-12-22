"use client";

import { GitPullRequestIcon } from "lucide-react";

import { GithubItemPicker } from "@/features/source-control/components/github-item-picker";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { PullSummary } from "../lib/pulls";

/** Finds an open pull request of the project's repository to review. */
export const PullPicker = (props: {
  projectId: Id<"projects">;
  onPick: (pull: PullSummary) => void;
  className?: string;
}) => (
  <GithubItemPicker<PullSummary>
    {...props}
    path="pulls"
    itemsOf={(data) => data.pulls}
    noun="pull request"
    icon={<GitPullRequestIcon aria-hidden />}
    label="Review a pull request"
    note="The agent reads it and drafts comments. You pick which ones go to GitHub."
    detailOf={(pull) => pull.author}
  />
);
