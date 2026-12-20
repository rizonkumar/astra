"use client";

import { useParams, useSearchParams } from "next/navigation";

import type { Id } from "../../../../convex/_generated/dataModel";

/** Project, thread and run selected by the Agent layout's URL. */
export const useAgentRoute = () => {
  const params = useParams<{ projectId?: string }>();
  const search = useSearchParams();
  return {
    projectId: (params.projectId ?? null) as Id<"projects"> | null,
    threadId: search.get("thread") as Id<"conversations"> | null,
    runId: search.get("run") as Id<"messages"> | null,
  };
};
