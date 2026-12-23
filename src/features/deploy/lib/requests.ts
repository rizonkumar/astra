import { postJson } from "@/features/conversations/hooks/use-agent-actions";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { BuildSettings, DeployTargetId } from "./targets";

/** Queues a deploy; throws with a message for the user. */
export const startDeploy = async (body: {
  projectId: Id<"projects">;
  target: DeployTargetId;
  name: string;
  settings: BuildSettings;
  includeEnv: boolean;
}) => {
  const { deploymentId } = await postJson<{
    deploymentId: Id<"deployments">;
  }>("/api/deploy", body);
  return deploymentId;
};

/** Reads a failed deploy's build log from its host again. */
export const fetchDeployLog = (deploymentId: Id<"deployments">) =>
  postJson<unknown>("/api/deploy/log", { deploymentId });
