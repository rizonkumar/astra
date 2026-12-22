import { AgentWorkspace } from "@/features/agent/components/agent-workspace";
import { ProjectGate } from "@/features/members/components/project-gate";

import type { Id } from "../../../../convex/_generated/dataModel";

const AgentProjectPage = async ({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) => {
  const { projectId } = await params;
  const id = projectId as Id<"projects">;
  return (
    <ProjectGate projectId={id}>
      <AgentWorkspace projectId={id} />
    </ProjectGate>
  );
};

export default AgentProjectPage;
