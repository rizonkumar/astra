import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../../convex/_generated/api";
import type { StartedSync } from "../store/use-started-syncs";

type GitLinkStatus = FunctionReturnType<typeof api.git.status>;

export type SyncOutcome =
  | { state: "running" }
  /** `url` is the commit that was pushed. */
  | { state: "done"; title: string; note?: string; url?: string }
  | { state: "failed"; title: string; error: string }
  /** The project or its repository link is gone: nothing left to say. */
  | { state: "gone" };

/** After this the server lets another one start, so it isn't waited for. */
export const SYNC_TIMEOUT_MS = 15 * 60 * 1000;

const files = (count: number) => `${count} ${count === 1 ? "file" : "files"}`;

export const runningTitle = ({
  operation,
  files: count,
  branch,
}: StartedSync) =>
  operation === "push"
    ? `Pushing ${files(count)} to ${branch}…`
    : `Pulling from ${branch}…`;

/** Where a push or pull this tab asked for is, by what the project says. */
export const syncOutcome = (
  sync: StartedSync,
  status: GitLinkStatus | Error | undefined,
  now: number,
): SyncOutcome => {
  if (status instanceof Error || status?.connected === false) {
    return { state: "gone" };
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
      title: `Pushed ${files(sync.files)} to ${sync.branch}`,
      url:
        result.headSha &&
        `https://github.com/${sync.owner}/${sync.repo}/commit/${result.headSha}`,
    };
  }
  return {
    state: "done",
    title:
      result.headSha && result.headSha === sync.headSha
        ? `Already up to date with ${sync.branch}`
        : `Pulled from ${sync.branch}`,
    note: status.note,
  };
};
