import type { FunctionReturnType } from "convex/server";

import { plural } from "@/lib/format";

import type { api } from "../../../../convex/_generated/api";
import type { StartedSync } from "../store/use-started-syncs";

type GitLinkStatus = FunctionReturnType<typeof api.git.status>;

export type SyncOutcome =
  | { state: "running" }
  /** `url` is the commit that was pushed, `conflicts` the files to merge. */
  | {
      state: "done";
      title: string;
      note?: string;
      url?: string;
      conflicts?: number;
    }
  | { state: "failed"; title: string; error: string }
  /** The project or its repository link is gone: nothing left to say. */
  | { state: "gone" };

/** After this the server lets another one start, so it isn't waited for. */
export const SYNC_TIMEOUT_MS = 15 * 60 * 1000;

/** " 3 files", or nothing when they weren't counted. */
const files = (count: number | null) =>
  count === null ? "" : ` ${plural(count, "file")}`;

const pulledTitle = (sync: StartedSync, headSha: string | undefined) => {
  if (sync.switching) return `Switched to ${sync.branch}`;
  return headSha && headSha === sync.headSha
    ? `Already up to date with ${sync.branch}`
    : `Pulled from ${sync.branch}`;
};

export const runningTitle = ({
  operation,
  files: count,
  branch,
  switching,
}: StartedSync) => {
  if (switching) return `Switching to ${branch}…`;
  return operation === "push"
    ? `Pushing${files(count)} to ${branch}…`
    : `Pulling from ${branch}…`;
};

/** Where a push or pull this tab asked for is, by what the project says. */
export const syncOutcome = (
  sync: StartedSync,
  status: GitLinkStatus | Error | undefined,
  now: number,
): SyncOutcome => {
  if (status instanceof Error) return { state: "gone" };
  if (status?.connected === false) {
    return sync.linking && now - sync.startedAt < SYNC_TIMEOUT_MS
      ? { state: "running" }
      : { state: "gone" };
  }
  const isPush = sync.operation === "push";
  const failed = isPush ? "Push failed" : "Pull failed";
  const result = status?.lastResult;
  // Any other result, or a sync without ours, is somebody else's.
  if (!status || result?.id !== sync.id) {
    return status && now - sync.startedAt >= SYNC_TIMEOUT_MS
      ? {
          state: "failed",
          title: `${isPush ? "Push" : "Pull"} not confirmed`,
          error: `It took too long to hear back. Check ${sync.branch} on GitHub.`,
        }
      : { state: "running" };
  }
  if (result.error !== undefined) {
    return { state: "failed", title: failed, error: result.error };
  }
  if (isPush) {
    return {
      state: "done",
      title: `Pushed${files(sync.files)} to ${sync.branch}`,
      url:
        result.headSha &&
        `https://github.com/${sync.owner}/${sync.repo}/commit/${result.headSha}`,
    };
  }
  const title = pulledTitle(sync, result.headSha);
  // As of now rather than of the pull's end: some may be settled already.
  const conflicts = status.conflictCount;
  return conflicts > 0
    ? {
        state: "done",
        title: `${title}.${files(conflicts)} ${conflicts === 1 ? "needs" : "need"} merging`,
        note: status.note,
        conflicts,
      }
    : { state: "done", title, note: status.note };
};
