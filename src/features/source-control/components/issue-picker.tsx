"use client";

import { CircleDotIcon } from "lucide-react";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { IssueSummary } from "../lib/issues";
import { GithubItemPicker } from "./github-item-picker";

/** Finds an open issue of the project's GitHub repository. */
export const IssuePicker = (props: {
  projectId: Id<"projects">;
  onPick: (issue: IssueSummary) => void;
  className?: string;
}) => (
  <GithubItemPicker<IssueSummary>
    {...props}
    path="issues"
    itemsOf={(data) => data.issues}
    noun="issue"
    icon={<CircleDotIcon aria-hidden />}
    label="Start from an issue"
    note="Starts the agent on a new branch. Its pull request will close the issue."
    detailOf={(issue) => issue.labels[0]}
  />
);
