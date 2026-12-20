import { eventType, staticSchema } from "inngest";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { GithubReadAccess } from "../lib/github";

export const githubImportRequested = eventType("github/import.requested", {
  schema: staticSchema<{
    projectId: Id<"projects">;
    userId: string;
    /** Decided once by the import route; "public" was verified anonymously. */
    access: GithubReadAccess;
    owner: string;
    repo: string;
    branch?: string;
  }>(),
});

export const githubExportRequested = eventType("github/export.requested", {
  schema: staticSchema<{
    projectId: Id<"projects">;
    userId: string;
    repoName: string;
    visibility: "public" | "private";
    description?: string;
  }>(),
});

export const githubExportCancelled = eventType("github/export.cancelled", {
  schema: staticSchema<{ projectId: Id<"projects"> }>(),
});
