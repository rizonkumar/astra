import "server-only";

import { loadProjectEnv } from "@/features/env/server/project-env";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { toStoredLog } from "../lib/build-log";
import type { DeployLogState } from "../lib/failure";
import { DeployApiError } from "./http";
import { readBuildLog } from "./providers";
import { getDeployToken } from "./tokens";

type FailedDeploy = Pick<
  Doc<"deployments">,
  "_id" | "projectId" | "ownerId" | "target" | "siteId" | "providerDeployId"
>;

/**
 * Reads a failed deploy's build log from its host and stores the part around
 * the error, without secrets. Never throws: a log that can't be read must not
 * hide why the deploy failed, and is never stored unredacted.
 */
export const saveFailureLog = async (
  deploy: FailedDeploy,
): Promise<Exclude<DeployLogState, "loading">> => {
  const { providerDeployId, target, siteId } = deploy;
  if (!providerDeployId) return "empty";
  try {
    const token = await getDeployToken(deploy.ownerId, target);
    if (!token) return "failed";
    const env = await loadProjectEnv(deploy.projectId);
    const raw = await readBuildLog(fetch, {
      target,
      token,
      providerDeployId,
      siteId,
    });
    const log = toStoredLog(raw, { token, env });
    if (!log.trim()) return "empty";
    await convex.mutation(api.deployments.updateForServer, {
      internalKey: getInternalKey(),
      id: deploy._id,
      log,
      logState: "ready",
    });
    return "ready";
  } catch (error) {
    // The deploy, or its log, is gone from the host.
    const gone =
      error instanceof DeployApiError && [404, 410].includes(error.status);
    return gone ? "empty" : "failed";
  }
};
