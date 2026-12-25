/**
 * Search by meaning. The server splits a project's files into pieces, has the
 * owner's embedding model turn each into a vector and saves them here (see
 * `src/features/code-search/server/sync.ts`). A search compares the question's
 * vector with those of one index only, then reads the code from the files as
 * they are now, so it can't show deleted files or old text.
 */
import { v, type Infer } from "convex/values";

import {
  closenessOf,
  UNRELATED_QUESTIONS,
  unrelatedScore,
} from "../src/lib/code-index/closeness";
import {
  indexedPieces,
  isIndexablePath,
  type CodePiece,
} from "../src/lib/code-index/pieces";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { sizeOf, takeBatch } from "./lib/batches";
import { getEntry } from "./lib/branches";
import {
  claimIndex,
  countsOf,
  findIndex,
  isBehind,
  isDue,
  maxIndexPieces,
  removeIndexes,
} from "./lib/codeIndex";
import {
  findProjectAccess,
  getLiveProject,
  getProjectRole,
  roleAllows,
  validateInternalKey,
  verifyProjectAccess,
  type ProjectNeed,
} from "./lib/guards";
import { createPathResolver } from "./lib/paths";
import { addDailyUsage } from "./lib/usage";

const internalKey = v.string();
const MB = 1024 * 1024;

/** The project, when `userId` may do this in it. For calls by the server. */
const projectFor = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  userId: string,
  need: ProjectNeed,
) => {
  const project = await getLiveProject(ctx, projectId);
  const role = project && (await getProjectRole(ctx, project, userId));
  return project && roleAllows(role, need) ? project : null;
};

/** The project's index as its people see it; null when it is off. */
export const status = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const access = await findProjectAccess(ctx, projectId, "view");
    const index = access && (await findIndex(ctx, projectId));
    if (!index) return null;
    return {
      id: index._id,
      modelRef: index.modelRef,
      state: index.state,
      error: index.error ?? null,
      waiting: index.waiting ?? null,
      /** Whether it can be searched, also while an update runs. */
      searchable: index.syncedAt !== undefined,
      behind: isBehind(index, access.project),
      total: index.total ?? null,
      files: index.files,
      pieces: index.pieces,
      maxPieces: maxIndexPieces(),
      leftOut: index.leftOut,
      indexedAt: index.indexedAt ?? null,
    };
  },
});

/** Turns search by meaning off and deletes what it stored. */
export const turnOff = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await verifyProjectAccess(ctx, projectId, "own");
    return await removeIndexes(ctx, projectId);
  },
});

/** Counts what an index of the project would hold, a part at a time. */
export const measure = query({
  args: {
    internalKey,
    projectId: v.id("projects"),
    userId: v.string(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (!(await projectFor(ctx, args.projectId, args.userId, "own"))) {
      return null;
    }
    const page = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .paginate({
        cursor: args.cursor,
        numItems: 500,
        maximumBytesRead: 2 * MB,
      });
    const pathOf = createPathResolver(ctx);
    const size = { files: 0, pieces: 0, chars: 0 };
    for (const file of page.page) {
      if (file.type !== "file" || !file.content) continue;
      const pieces = indexedPieces(await pathOf(file), file.content);
      if (pieces.length === 0) continue;
      size.files += 1;
      size.pieces += pieces.length;
      for (const { text } of pieces) size.chars += text.length;
    }
    return {
      ...size,
      maxPieces: maxIndexPieces(),
      cursor: page.isDone ? null : page.continueCursor,
    };
  },
});

/** Turns it on, builds it again or switches model: always a new index. */
export const start = mutation({
  args: {
    internalKey,
    projectId: v.id("projects"),
    userId: v.string(),
    modelRef: v.string(),
    dimensions: v.number(),
    total: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (!(await projectFor(ctx, args.projectId, args.userId, "own"))) {
      return null;
    }
    await removeIndexes(ctx, args.projectId);
    const now = Date.now();
    return await ctx.db.insert("codeIndexes", {
      projectId: args.projectId,
      ownerId: args.userId,
      modelRef: args.modelRef,
      dimensions: args.dimensions,
      state: "building",
      total: args.total,
      files: 0,
      pieces: 0,
      leftOut: 0,
      activeAt: now,
      checkedAt: now,
    });
  },
});

/**
 * Someone wants the index up to date. Returns it when there is work to do
 * that nobody is doing yet.
 */
export const claim = mutation({
  args: {
    internalKey,
    projectId: v.id("projects"),
    userId: v.string(),
    /** A failed build starts again only when its owner says so. */
    retry: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await projectFor(
      ctx,
      args.projectId,
      args.userId,
      args.retry ? "own" : "view",
    );
    const index = project && (await findIndex(ctx, args.projectId));
    const now = Date.now();
    if (!index || !isDue(index, project, now, args.retry)) return null;
    await claimIndex(ctx, index, now);
    return index._id;
  },
});

/** How many indexes the regular check looks at, and starts, in one go. */
const CHECKED_AT_ONCE = 200;
const STARTED_AT_ONCE = 50;

/** The indexes to bring up to date now, longest unchecked first. */
export const claimDue = mutation({
  args: { internalKey },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const now = Date.now();
    const indexes = await ctx.db
      .query("codeIndexes")
      .withIndex("by_checked")
      .take(CHECKED_AT_ONCE);
    const claimed: Id<"codeIndexes">[] = [];
    for (const index of indexes) {
      if (claimed.length === STARTED_AT_ONCE) break;
      const project = await ctx.db.get(index.projectId);
      if (project && isDue(index, project, now)) {
        await claimIndex(ctx, index, now);
        claimed.push(index._id);
      } else {
        await ctx.db.patch(index._id, { checkedAt: now });
      }
    }
    return claimed;
  },
});

/** Starts a round of work. Null when the index is gone or the project is. */
export const begin = mutation({
  args: { internalKey, indexId: v.id("codeIndexes") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const index = await ctx.db.get(args.indexId);
    const project = index && (await getLiveProject(ctx, index.projectId));
    if (!project || project.importStatus === "importing") {
      // Not left as busy: the regular check starts it once it can be done.
      if (index) await ctx.db.patch(index._id, { state: "ready", activeAt: 0 });
      return null;
    }
    await claimIndex(ctx, index, Date.now());
    await ctx.db.patch(index._id, { counted: undefined });
    return {
      /** What the index covers once this round is done. */
      syncTo: project.updatedAt,
      /** Undefined to look at every file. */
      syncedAt: index.syncedAt,
    };
  },
});

/** What the work on an index needs to know. Null once it should stop. */
export const forWork = query({
  args: { internalKey, indexId: v.id("codeIndexes") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const index = await ctx.db.get(args.indexId);
    if (!index || !(await getLiveProject(ctx, index.projectId))) return null;
    const { ownerId, projectId, modelRef } = index;
    return { ownerId, projectId, modelRef };
  },
});

/** Changes this much before the last round are looked at again, to be safe. */
const OVERLAP_MS = 60_000;

const scanArgs = {
  /**
   * "all" files, those "changed" since the last round, or those "added": a
   * file back from the trash is a new row with an old `updatedAt`. Last, those
   * "leftOut" before, when there is room again.
   */
  scan: v.union(
    v.literal("all"),
    v.literal("changed"),
    v.literal("added"),
    v.literal("leftOut"),
  ),
  since: v.number(),
  cursor: v.union(v.string(), v.null()),
};
export type Scan = Infer<typeof scanArgs.scan>;

/** Text of left out files read at once, well under what a query may read. */
const MAX_LEFT_OUT_BYTES = 2 * MB;

/** The next files there was no room for; the cursor is the last one seen. */
const leftOutFiles = async (
  ctx: QueryCtx,
  indexId: Id<"codeIndexes">,
  cursor: string | null,
) => {
  const rows = await ctx.db
    .query("codeFiles")
    .withIndex("by_index_file", (q) =>
      q.eq("indexId", indexId).gt("fileId", (cursor ?? "") as Id<"files">),
    )
    .take(200);
  const page: Doc<"files">[] = [];
  let bytes = 0;
  let last = cursor;
  for (const row of rows) {
    if (bytes > MAX_LEFT_OUT_BYTES) break;
    last = row.fileId;
    const file = row.leftOut ? await ctx.db.get(row.fileId) : null;
    if (!file) continue;
    page.push(file);
    // At most three bytes for each UTF-16 unit.
    bytes += 3 * (file.content?.length ?? 0);
  }
  const isDone = rows.length < 200 && last === (rows.at(-1)?.fileId ?? last);
  return { page, isDone, continueCursor: last ?? "" };
};

/**
 * Some of the project's files: the text of those that differ from what the
 * index has. Files it already has are left out, so the same page can be asked
 * for again after a failure or when only a part of it was done.
 */
export const page = query({
  args: { internalKey, indexId: v.id("codeIndexes"), ...scanArgs },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const index = await ctx.db.get(args.indexId);
    const project = index && (await getLiveProject(ctx, index.projectId));
    if (!project) return null;
    const after = args.since - OVERLAP_MS;
    const inProject = () =>
      args.scan === "changed"
        ? ctx.db
            .query("files")
            .withIndex("by_project_updated", (q) =>
              q.eq("projectId", project._id).gt("updatedAt", after),
            )
        : ctx.db
            .query("files")
            .withIndex("by_project", (q) =>
              args.scan === "all"
                ? q.eq("projectId", project._id)
                : q.eq("projectId", project._id).gt("_creationTime", after),
            );
    const found =
      args.scan === "leftOut"
        ? await leftOutFiles(ctx, args.indexId, args.cursor)
        : await inProject().paginate({
            cursor: args.cursor,
            numItems: 200,
            maximumBytesRead: MB,
          });

    const pathOf = createPathResolver(ctx);
    const files: {
      fileId: Id<"files">;
      path: string;
      updatedAt: number;
      /** Null for one that doesn't belong in the index. */
      text: string | null;
      /** Pieces the index has of it already. */
      known: string[];
    }[] = [];
    let folderMoved = false;
    for (const file of found.page) {
      if (file.type === "folder") {
        // The files inside have a new path but aren't changed themselves.
        if (args.scan === "changed" && file._creationTime < after) {
          folderMoved = true;
        }
        continue;
      }
      const path = await pathOf(file);
      const row = await ctx.db
        .query("codeFiles")
        .withIndex("by_index_file", (q) =>
          q.eq("indexId", args.indexId).eq("fileId", file._id),
        )
        .unique();
      if (
        args.scan !== "leftOut" &&
        row?.fileUpdatedAt === file.updatedAt &&
        row.path === path
      ) {
        continue;
      }
      files.push({
        fileId: file._id,
        path,
        updatedAt: file.updatedAt,
        text: isIndexablePath(path) ? (file.content ?? null) : null,
        known: row?.pieces.map((piece) => piece.hash) ?? [],
      });
    }
    return {
      files,
      folderMoved,
      room: maxIndexPieces() - index.pieces,
      /** Room that makes it worth looking at the left out files again. */
      worthwhile: index.leftOut > 0 ? maxIndexPieces() / 20 : null,
      cursor: found.isDone ? null : found.continueCursor,
    };
  },
});

/**
 * Saves files with the vectors of their new pieces, and what those cost.
 * Without files it only says that the work is still going, or `waiting` for
 * the provider. False once the
 * index is gone.
 */
export const save = mutation({
  args: {
    internalKey,
    indexId: v.id("codeIndexes"),
    files: v.array(
      v.object({
        fileId: v.id("files"),
        path: v.string(),
        updatedAt: v.number(),
        /** All its pieces, new and known. */
        hashes: v.array(v.string()),
        /** There was no room for it. */
        leftOut: v.optional(v.boolean()),
      }),
    ),
    vectors: v.array(
      v.object({
        fileId: v.id("files"),
        hash: v.string(),
        embedding: v.array(v.float64()),
      }),
    ),
    usage: v.optional(v.object({ tokens: v.number(), costUsd: v.number() })),
    waiting: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const index = await ctx.db.get(args.indexId);
    if (!index) return false;
    const { projectId } = index;
    const now = Date.now();
    const counts = {
      files: index.files,
      pieces: index.pieces,
      leftOut: index.leftOut,
    };
    const max = maxIndexPieces();

    for (const file of args.files) {
      const current = await ctx.db.get(file.fileId);
      // Deleted meanwhile: whoever deleted it also cleans up its row.
      if (current?.projectId !== projectId) continue;
      const row = await ctx.db
        .query("codeFiles")
        .withIndex("by_index_file", (q) =>
          q.eq("indexId", index._id).eq("fileId", file.fileId),
        )
        .unique();
      const before = countsOf(row);
      const old = new Map(row?.pieces.map((p) => [p.hash, p.vectorId]));
      const fresh = new Map(
        args.vectors
          .filter((vector) => vector.fileId === file.fileId)
          .map((vector) => [vector.hash, vector.embedding]),
      );
      const leftOut =
        file.leftOut ||
        counts.pieces - before.pieces + file.hashes.length > max;

      const pieces: Doc<"codeFiles">["pieces"] = [];
      for (const hash of leftOut ? [] : file.hashes) {
        const embedding = fresh.get(hash);
        let vectorId = old.get(hash);
        if (!vectorId && embedding?.length === index.dimensions) {
          vectorId = await ctx.db.insert("codeVectors", {
            indexId: index._id,
            projectId,
            fileId: file.fileId,
            hash,
            embedding,
          });
        }
        if (vectorId) pieces.push({ hash, vectorId });
        old.delete(hash);
      }
      for (const vectorId of old.values()) await ctx.db.delete(vectorId);

      const next = {
        path: file.path,
        fileUpdatedAt: file.updatedAt,
        pieces,
        leftOut: leftOut || undefined,
      };
      if (row) await ctx.db.patch(row._id, next);
      else {
        await ctx.db.insert("codeFiles", {
          ...next,
          indexId: index._id,
          projectId,
          fileId: file.fileId,
        });
      }
      counts.files += (pieces.length > 0 ? 1 : 0) - before.files;
      counts.pieces += pieces.length - before.pieces;
      counts.leftOut += (leftOut ? 1 : 0) - before.leftOut;
    }

    if (args.usage) {
      await addDailyUsage(ctx, {
        ownerId: index.ownerId,
        at: now,
        projectId,
        modelId: index.modelRef,
        inputTokens: args.usage.tokens,
        outputTokens: 0,
        costUsd: args.usage.costUsd,
        // One round of work is one run, however many requests it takes.
        runs: index.counted ? 0 : 1,
      });
    }
    await ctx.db.patch(index._id, {
      ...counts,
      activeAt: now,
      waiting: args.waiting,
      ...(args.usage && { counted: true }),
    });
    return true;
  },
});

/** The index covers the project as it was at `syncTo`. */
export const finish = mutation({
  args: { internalKey, indexId: v.id("codeIndexes"), syncTo: v.number() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (!(await ctx.db.get(args.indexId))) return;
    const now = Date.now();
    await ctx.db.patch(args.indexId, {
      state: "ready",
      error: undefined,
      waiting: undefined,
      syncedAt: args.syncTo,
      indexedAt: now,
      activeAt: now,
    });
  },
});

/** The work stopped. What is done stays, and the next try goes on from there. */
export const fail = mutation({
  args: { internalKey, indexId: v.id("codeIndexes"), error: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (!(await ctx.db.get(args.indexId))) return;
    await ctx.db.patch(args.indexId, {
      state: "failed",
      error: args.error,
      waiting: undefined,
      activeAt: Date.now(),
    });
  },
});

/** Deletes what an index held, once its own row is gone. */
export const purge = internalMutation({
  args: { indexId: v.id("codeIndexes") },
  handler: async (ctx, { indexId }): Promise<void> => {
    const files = await takeBatch(
      ctx.db
        .query("codeFiles")
        .withIndex("by_index_file", (q) => q.eq("indexId", indexId)),
      200,
    );
    for (const row of files.batch) await ctx.db.delete(row._id);
    let done = files.done;
    if (done) {
      const vectors = await takeBatch(
        ctx.db
          .query("codeVectors")
          .withIndex("by_index", (q) => q.eq("indexId", indexId)),
        200,
      );
      for (const row of vectors.batch) await ctx.db.delete(row._id);
      done = vectors.done;
    }
    if (!done) {
      await ctx.scheduler.runAfter(0, internal.codeIndex.purge, { indexId });
    }
  },
});

/** Vectors deleted at once when files go. */
const FORGET_VECTORS = 500;

/** Takes deleted files out of the index they were in. */
export const forget = internalMutation({
  args: { fileIds: v.array(v.id("files")) },
  handler: async (ctx, { fileIds }): Promise<void> => {
    let vectors = 0;
    let next = 0;
    for (; next < fileIds.length && next < 200; next++) {
      if (vectors >= FORGET_VECTORS) break;
      const rows = await ctx.db
        .query("codeFiles")
        .withIndex("by_file", (q) => q.eq("fileId", fileIds[next]))
        .collect();
      for (const row of rows) {
        for (const { vectorId } of row.pieces) await ctx.db.delete(vectorId);
        vectors += row.pieces.length;
        await ctx.db.delete(row._id);
        const index = await ctx.db.get(row.indexId);
        if (!index) continue;
        const gone = countsOf(row);
        await ctx.db.patch(index._id, {
          files: index.files - gone.files,
          pieces: index.pieces - gone.pieces,
          leftOut: index.leftOut - gone.leftOut,
        });
      }
    }
    if (next < fileIds.length) {
      await ctx.scheduler.runAfter(0, internal.codeIndex.forget, {
        fileIds: fileIds.slice(next),
      });
    }
  },
});

/** What a search needs to know first. Null for someone who may not see it. */
export const forSearch = query({
  args: { internalKey, projectId: v.id("projects"), userId: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await projectFor(ctx, args.projectId, args.userId, "view");
    if (!project) return null;
    const index = await findIndex(ctx, args.projectId);
    return {
      index:
        index?.syncedAt === undefined
          ? null
          : {
              id: index._id,
              modelRef: index.modelRef,
              behind: isBehind(index, project),
            },
    };
  },
});

/** Pieces compared, and the most that are returned and per file. */
const CANDIDATES = 64;
const MAX_HITS = 20;
const MAX_HITS_PER_FILE = 3;
/** Text read to show the results, well under what a query may read. */
const MAX_READ_BYTES = 6 * MB;

export interface MeaningHit {
  /** Its file in main; on a branch its text can be the branch's. */
  fileId: Id<"files">;
  path: string;
  startLine: number;
  endLine: number;
  text: string;
  score: number;
  /** `score` against what an unrelated question gets; null if not measured. */
  closeness: number | null;
}

/**
 * The code closest in meaning to a question, given as a vector. Null when
 * `userId` may not see the project or the index isn't that one any more.
 */
export const search = action({
  args: {
    internalKey,
    projectId: v.id("projects"),
    userId: v.string(),
    indexId: v.id("codeIndexes"),
    embedding: v.array(v.float64()),
    /** Questions no code answers, as vectors (`UNRELATED_QUESTIONS`). */
    unrelated: v.optional(v.array(v.array(v.float64()))),
    branchId: v.optional(v.id("branches")),
    usage: v.object({ tokens: v.number(), costUsd: v.number() }),
  },
  handler: async (ctx, args): Promise<MeaningHit[] | null> => {
    validateInternalKey(args.internalKey);
    const { projectId, userId, indexId, embedding, branchId } = args;
    const dimensions: number | null = await ctx.runMutation(
      internal.codeIndex.allowSearch,
      { projectId, userId, indexId, usage: args.usage },
    );
    if (dimensions !== embedding.length) return null;
    const closest = (vector: number[], limit: number) =>
      ctx.vectorSearch(
        "codeVectors",
        dimensions === 1024 ? "by_embedding_1024" : "by_embedding_768",
        { vector, limit, filter: (q) => q.eq("indexId", indexId) },
      );
    const [matches, ...others] = await Promise.all([
      closest(embedding, CANDIDATES),
      ...(args.unrelated ?? [])
        .slice(0, UNRELATED_QUESTIONS.length)
        .filter((vector) => vector.length === dimensions)
        .map((vector) => closest(vector, 1)),
    ]);
    const unrelated = unrelatedScore(
      others.flatMap((found) => found.map(({ _score }) => _score)),
    );
    return await ctx.runQuery(internal.codeIndex.hits, {
      projectId,
      userId,
      indexId,
      branchId,
      unrelated,
      matches: matches.map(({ _id, _score }) => ({ id: _id, score: _score })),
    });
  },
});

const searchable = async (
  ctx: QueryCtx,
  {
    projectId,
    userId,
    indexId,
  }: {
    projectId: Id<"projects">;
    userId: string;
    indexId: Id<"codeIndexes">;
  },
) => {
  if (!(await projectFor(ctx, projectId, userId, "view"))) return null;
  const index = await ctx.db.get(indexId);
  return index?.projectId === projectId && index.syncedAt !== undefined
    ? index
    : null;
};

/** Counts the question's tokens for whoever asked, and checks they may ask. */
export const allowSearch = internalMutation({
  args: {
    projectId: v.id("projects"),
    userId: v.string(),
    indexId: v.id("codeIndexes"),
    usage: v.object({ tokens: v.number(), costUsd: v.number() }),
  },
  handler: async (ctx, { usage, ...args }) => {
    const index = await searchable(ctx, args);
    if (!index) return null;
    await addDailyUsage(ctx, {
      ownerId: args.userId,
      at: Date.now(),
      projectId: args.projectId,
      modelId: index.modelRef,
      inputTokens: usage.tokens,
      outputTokens: 0,
      costUsd: usage.costUsd,
      // Tokens and cost only: a search is no run.
      runs: 0,
    });
    return index.dimensions;
  },
});

/**
 * The code behind the matches, read from the files as they are now. A piece
 * that is no longer in its file is left out. On a branch the file's text there
 * counts, so main's old text never shows for a file the branch changed.
 */
export const hits = internalQuery({
  args: {
    projectId: v.id("projects"),
    userId: v.string(),
    indexId: v.id("codeIndexes"),
    branchId: v.optional(v.id("branches")),
    /** The score an unrelated question gets here. */
    unrelated: v.optional(v.union(v.number(), v.null())),
    matches: v.array(v.object({ id: v.id("codeVectors"), score: v.number() })),
  },
  handler: async (ctx, args): Promise<MeaningHit[] | null> => {
    const { unrelated = null } = args;
    // Access can have been taken away since the search began.
    if (!(await searchable(ctx, args))) return null;
    const branch = args.branchId && (await ctx.db.get(args.branchId));
    if (branch && branch.projectId !== args.projectId) return null;
    // A merged or discarded branch's files are main's again.
    const branchId = branch?.status === "open" ? branch._id : null;

    const pathOf = createPathResolver(ctx);
    let bytes = 0;
    const files = new Map<
      Id<"files">,
      { path: string; pieces: Map<string, CodePiece>; hits: number } | null
    >();
    const readPieces = async (fileId: Id<"files">) => {
      const file = await ctx.db.get(fileId);
      if (file) bytes += sizeOf(file);
      if (file?.projectId !== args.projectId || file.type !== "file") {
        return null;
      }
      const path = await pathOf(file);
      let text = file.content;
      if (branchId) {
        const entry = await getEntry(ctx, branchId, path);
        if (entry) {
          bytes += sizeOf(entry);
          text = entry.kind === "file" ? entry.content : undefined;
        }
      }
      if (!text) return null;
      const pieces = new Map(
        indexedPieces(path, text).map((piece) => [piece.hash, piece]),
      );
      return { path, pieces, hits: 0 };
    };

    const results: MeaningHit[] = [];
    for (const { id, score } of args.matches) {
      if (results.length === MAX_HITS || bytes > MAX_READ_BYTES) break;
      const vector = await ctx.db.get(id);
      if (vector?.indexId !== args.indexId) continue;
      const { fileId, hash } = vector;
      let file = files.get(fileId);
      if (file === undefined) {
        file = await readPieces(fileId);
        files.set(fileId, file);
      }
      const piece = file?.pieces.get(hash);
      if (!file || !piece || file.hits === MAX_HITS_PER_FILE) continue;
      file.hits += 1;
      results.push({
        fileId,
        path: file.path,
        startLine: piece.startLine,
        endLine: piece.endLine,
        text: piece.text,
        score,
        closeness: unrelated === null ? null : closenessOf(score, unrelated),
      });
    }
    return results;
  },
});
