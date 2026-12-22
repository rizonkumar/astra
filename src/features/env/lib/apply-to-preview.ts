import type { Id } from "../../../../convex/_generated/dataModel";
import type { EnvVars } from "./env-vars";

/**
 * Gives a running preview the project's new variables; commands get them
 * either way. True when it restarted for them.
 */
export const applyToPreview = async (
  projectId: Id<"projects">,
  env: EnvVars,
) => {
  const { getSharedRuntime } =
    await import("@/features/preview/lib/shared-runtime");
  return getSharedRuntime(projectId).applyEnv(env);
};
