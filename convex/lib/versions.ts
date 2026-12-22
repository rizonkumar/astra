/**
 * File version history: each version is a file's text right after a write,
 * labelled with who wrote it. Bursts of user saves coalesce into one version
 * so typing doesn't flood the history; two people's saves never do.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export type VersionSource = Doc<"fileVersions">["source"];

/** Versions kept per file; older ones are pruned as new ones arrive. */
export const MAX_VERSIONS_PER_FILE = 50;

/** Files larger than this are not versioned, which keeps pruning reads bounded. */
export const MAX_VERSION_CHARS = 100_000;

/** User saves within this window of the latest user version update it in place. */
const COALESCE_WINDOW_MS = 2 * 60 * 1000;

/** A save that changes the size this much starts a new version even inside the window. */
const LARGE_CHANGE_CHARS = 400;
const LARGE_CHANGE_RATIO = 0.2;

const isLargeChange = (before: string, after: string) => {
  const delta = Math.abs(after.length - before.length);
  return (
    delta >= LARGE_CHANGE_CHARS ||
    delta >= Math.max(before.length, 1) * LARGE_CHANGE_RATIO
  );
};

export const newestVersions = (
  ctx: QueryCtx,
  fileId: Id<"files">,
  count: number,
) =>
  ctx.db
    .query("fileVersions")
    .withIndex("by_file_created", (q) => q.eq("fileId", fileId))
    .order("desc")
    .take(count);

const pruneVersions = async (ctx: MutationCtx, fileId: Id<"files">) => {
  const versions = await newestVersions(ctx, fileId, MAX_VERSIONS_PER_FILE + 5);
  await Promise.all(
    versions
      .slice(MAX_VERSIONS_PER_FILE)
      .map((version) => ctx.db.delete(version._id)),
  );
};

const insertVersion = async (
  ctx: MutationCtx,
  file: Doc<"files">,
  content: string,
  source: VersionSource,
  createdAt: number,
  userId?: string,
) => {
  await ctx.db.insert("fileVersions", {
    projectId: file.projectId,
    fileId: file._id,
    content,
    source,
    userId,
    createdAt,
  });
};

/**
 * Records `next` as the file's newest version. Call it with the file as it is
 * before the write: the first time a file is versioned, its current text is
 * kept as a baseline so the original can be restored too.
 */
export const recordVersion = async (
  ctx: MutationCtx,
  file: Doc<"files">,
  next: string,
  source: VersionSource,
) => {
  if (file.type !== "file" || file.storageId) return;
  if (next.length > MAX_VERSION_CHARS) return;

  const now = Date.now();
  // The agent and the app's server write without a signed-in user.
  const userId =
    source === "user" ? (await ctx.auth.getUserIdentity())?.subject : undefined;
  const [latest] = await newestVersions(ctx, file._id, 1);
  if (latest?.content === next) return;

  const previous = file.content ?? "";
  const canKeepPrevious =
    previous !== next && previous.length <= MAX_VERSION_CHARS;
  if (!latest) {
    if (previous && canKeepPrevious) {
      await insertVersion(ctx, file, previous, "user", file.updatedAt);
    }
  } else if (latest.content !== previous && canKeepPrevious) {
    // Changed by a pull, a replace or an undo since: kept apart, so those
    // lines aren't put down to whoever writes now.
    const at = Math.max(file.updatedAt, latest.createdAt);
    await insertVersion(ctx, file, previous, "other", at);
  } else if (
    source === "user" &&
    latest.source === "user" &&
    latest.userId === userId &&
    now - latest.createdAt < COALESCE_WINDOW_MS &&
    !isLargeChange(latest.content, next)
  ) {
    await ctx.db.patch(latest._id, { content: next });
    return;
  }

  await insertVersion(ctx, file, next, source, now, userId);
  await pruneVersions(ctx, file._id);
};
