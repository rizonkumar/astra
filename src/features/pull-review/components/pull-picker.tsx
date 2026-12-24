"use client";

import { GitPullRequestIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { GithubItemPicker } from "@/features/source-control/components/github-item-picker";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { PullSummary } from "../lib/pulls";
import {
  takePullPickerRequest,
  usePullPickerStore,
} from "../store/use-pull-picker";

/**
 * Finds an open pull request of the project's repository to review. Opens by
 * itself when a command palette asked for it.
 */
export const PullPicker = (props: {
  projectId: Id<"projects">;
  onPick: (pull: PullSummary) => void;
  className?: string;
}) => {
  const { projectId } = props;
  const wrapper = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const open = () => {
      const trigger = wrapper.current?.querySelector("button");
      if (!trigger || !takePullPickerRequest(projectId)) return;
      if (trigger.getAttribute("aria-expanded") !== "true") trigger.click();
    };
    // After the page's message field took the focus, which would close it.
    let timer = setTimeout(open, 0);
    const unsubscribe = usePullPickerStore.subscribe(({ request }) => {
      if (!request) return;
      clearTimeout(timer);
      timer = setTimeout(open, 0);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [projectId]);

  return (
    <span ref={wrapper} className="contents">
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
    </span>
  );
};
