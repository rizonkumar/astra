"use client";

import { useMemo } from "react";

import { useProjectPaths } from "@/features/workbench/hooks/use-project-paths";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { Message } from "../types";

/**
 * The project's file list, loaded once for the whole timeline (and only when
 * a reply contains code) instead of once per message. Replies use it to link
 * code to files that exist.
 */
export const useTimelinePaths = (messages: Message[]) => {
  const projectId = messages[0]?.projectId;
  const needed =
    projectId !== undefined &&
    messages.some(
      (message) =>
        message.role === "assistant" && message.content.includes("`"),
    );
  // The query is skipped while `needed` is false, so the id is never read then.
  const { files, isLoading } = useProjectPaths(
    projectId as Id<"projects">,
    needed,
  );
  return useMemo(() => ({ files, isLoading }), [files, isLoading]);
};
