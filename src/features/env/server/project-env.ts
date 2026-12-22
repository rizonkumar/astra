import "server-only";

import { convex, getInternalKey } from "@/lib/convex-server";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { EnvVars } from "../lib/env-vars";

/** The project's decrypted variables. Never log or store the result. */
export const loadProjectEnv = async (
  projectId: Id<"projects">,
): Promise<EnvVars> => {
  const row = await convex.query(api.projectEnv.getForServer, {
    internalKey: getInternalKey(),
    projectId,
  });
  return row ? (JSON.parse(decryptSecret(row.encrypted)) as EnvVars) : {};
};

export const saveProjectEnv = (
  ownerId: string,
  projectId: Id<"projects">,
  env: EnvVars,
) =>
  convex.mutation(api.projectEnv.setForServer, {
    internalKey: getInternalKey(),
    ownerId,
    projectId,
    names: Object.keys(env),
    encrypted: encryptSecret(JSON.stringify(env)),
  });
