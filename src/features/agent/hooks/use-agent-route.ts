"use client";

import { useParams, useSearchParams } from "next/navigation";

import type { Id } from "../../../../convex/_generated/dataModel";
import { idFromUrl } from "../lib/routes";

/** Project, thread, run and message selected by the Agent layout's URL. */
export const useAgentRoute = () => {
  const params = useParams<{ projectId?: string }>();
  const search = useSearchParams();
  return {
    projectId: idFromUrl<Id<"projects">>(params.projectId),
    threadId: idFromUrl<Id<"conversations">>(search.get("thread")),
    runId: idFromUrl<Id<"messages">>(search.get("run")),
    messageId: idFromUrl<Id<"messages">>(search.get("message")),
  };
};
