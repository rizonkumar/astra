import "server-only";

import { eventType, staticSchema } from "inngest";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { GithubReadAccess } from "./github";

export type SyncOperation =
  /** Brings remote changes in; `replace` clears local files first, `importing` drives the dashboard import status. */
  | { kind: "pull"; replace: boolean; importing: boolean }
  /** Commits the given changed paths on top of the synced head. */
  | { kind: "push"; message: string; paths: string[] }
  /** Commits every local file as the branch's new tree (first push to a repo). */
  | { kind: "publish"; message: string };

export const gitSyncRequested = eventType("git/sync.requested", {
  schema: staticSchema<{
    projectId: Id<"projects">;
    userId: string;
    /** Decided once by the route; "public" was verified anonymously. */
    access: GithubReadAccess;
    operation: SyncOperation;
  }>(),
});
