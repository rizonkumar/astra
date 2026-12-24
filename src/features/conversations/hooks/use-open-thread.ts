"use client";

import { usePathname, useRouter } from "next/navigation";

import { agentHref, editorHref } from "@/features/agent/lib/routes";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";

import {
  useThreadRequest,
  type RequestedThread,
} from "../store/use-thread-request";

/** Opens a thread, at a message if one is given, in the layout this tab is in. */
export const useOpenThread = () => {
  const router = useRouter();
  const pathname = usePathname();
  return (thread: RequestedThread) => {
    const options = {
      thread: thread._id,
      message: thread.messageId ?? undefined,
    };
    if (!pathname.startsWith("/projects/")) {
      router.push(agentHref(thread.projectId, options));
      return;
    }
    const workspace = useWorkspaceStore.getState();
    workspace.setZen(false);
    workspace.setShowAgent(true);
    workspace.setMobilePane("agent");
    if (pathname === editorHref(thread.projectId)) {
      useThreadRequest.getState().request(thread);
    } else {
      router.push(editorHref(thread.projectId, options));
    }
  };
};
