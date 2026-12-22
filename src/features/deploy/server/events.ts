import "server-only";

import { eventType, staticSchema } from "inngest";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { BuildSettings } from "../lib/targets";

/** Starts a deploy. Carries no token: the job reads it encrypted from Convex. */
export const deployRequested = eventType("deploy/requested", {
  schema: staticSchema<{
    deploymentId: Id<"deployments">;
    projectId: Id<"projects">;
    userId: string;
    settings: BuildSettings;
    /** Send the project's environment variables along (Vercel). */
    includeEnv?: boolean;
  }>(),
});
