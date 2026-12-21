import "server-only";

import { convex, getInternalKey } from "@/lib/convex-server";
import { decryptSecret } from "@/lib/crypto";

import { api } from "../../../../convex/_generated/api";
import type { DeployTargetId } from "../lib/targets";

/** The user's decrypted token for a host, or null. Never log the result. */
export const getDeployToken = async (
  userId: string,
  target: DeployTargetId,
) => {
  const encrypted = await convex.query(api.deployments.getTokenForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
    target,
  });
  return encrypted ? decryptSecret(encrypted) : null;
};
