import { AgentWorkspace } from "@/features/agent/components/agent-workspace";

import type { Id } from "../../../../convex/_generated/dataModel";

const AgentProjectPage = async ({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) => {
  const { projectId } = await params;
  return <AgentWorkspace projectId={projectId as Id<"projects">} />;
};

export default AgentProjectPage;
