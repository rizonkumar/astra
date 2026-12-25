import { paginationOptsValidator } from "convex/server";
import { ConvexError, v, type Infer } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  listEntries as listBranchEntries,
  readNode,
  requireOpenBranch,
  writeBranchFile,
  type BranchFile,
} from "./lib/branches";
import { touchProject } from "./lib/files";
import { verifyProjectAccess } from "./lib/guards";
import { createPathResolver } from "./lib/paths";
import { hasNestedRepetition } from "./lib/regex";
import { MAX_REPLACE_BATCH } from "./lib/searchLimits";
import { cutText } from "./lib/text";
import { recordVersion } from "./lib/versions";

/** Files returned per search, and line matches kept per file / in total. */
const MAX_RESULT_FILES = 50;
const MAX_MATCHES_PER_FILE = 100;
const MAX_TOTAL_MATCHES = 1_000;
/** Line previews are trimmed to a window around the first match. */
const PREVIEW_LEAD = 32;
const PREVIEW_LENGTH = 180;
/** Upper bound on bytes the substring scan reads, well under the query limit. */
const SCAN_BYTES = 8 * 1024 * 1024;
const MAX_QUERY_LENGTH = 500;

export const searchOptions = v.object({
  matchCase: v.boolean(),
  wholeWord: v.boolean(),
  regex: v.boolean(),
});

export type SearchOptions = Infer<typeof searchOptions>;

export interface LineMatch {
  /** 1-based line number. */
  line: number;
  /** 0-based column and length of the first match on the line. */
  column: number;
  length: number;
  preview: string;
  /** Match ranges inside `preview`, as [start, end). */
  ranges: [number, number][];
}

export interface FileMatches {
  /** Null for a file only the searched branch has (open it by `path`). */
  fileId: Id<"files"> | null;
  name: string;
  path: string;
  matches: LineMatch[];
  /** Matches found in the file, which may exceed `matches.length`. */
  matchCount: number;
}

export type SearchResult =
  | { ok: true; files: FileMatches[]; totalMatches: number; truncated: boolean }
  | { ok: false; error: string };

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Builds the global matcher for a query, or returns an error message. */
const buildMatcher = (
  search: string,
  options: SearchOptions,
): RegExp | string => {
  if (options.regex && hasNestedRepetition(search)) {
    return "This pattern could take too long to run; avoid repeating a repetition like (a+)+";
  }
  const source = options.regex ? search : escapeRegExp(search);
  const bounded = options.wholeWord
    ? `(?<![\\w$])(?:${source})(?![\\w$])`
    : source;
  try {
    return new RegExp(bounded, options.matchCase ? "gm" : "gim");
  } catch {
    return "Invalid regular expression";
  }
};

const validateQuery = (search: string) => {
  if (search.length > MAX_QUERY_LENGTH) {
    throw new ConvexError(
      `Search is limited to ${MAX_QUERY_LENGTH} characters`,
    );
  }
};

/** Every match of `matcher` in `text`, skipping empty matches. */
const findRanges = (text: string, matcher: RegExp) => {
  const ranges: [number, number][] = [];
  matcher.lastIndex = 0;
  for (const match of text.matchAll(matcher)) {
    if (match[0].length === 0) continue;
    ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
};

const toLineMatch = (
  text: string,
  line: number,
  ranges: [number, number][],
): LineMatch => {
  const [firstStart, firstEnd] = ranges[0];
  const start = Math.max(0, firstStart - PREVIEW_LEAD);
  const end = Math.min(text.length, start + PREVIEW_LENGTH);
  const prefix = start > 0 ? "…" : "";
  const shift = prefix.length - start;
  return {
    line,
    column: firstStart,
    length: firstEnd - firstStart,
    preview: `${prefix}${cutText(text, start, end)}${end < text.length ? "…" : ""}`,
    ranges: ranges
      .filter(([from]) => from < end)
      .map(([from, to]) => [from + shift, Math.min(to, end) + shift]),
  };
};

const matchFile = (content: string, matcher: RegExp, budget: number) => {
  const matches: LineMatch[] = [];
  let matchCount = 0;
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const ranges = findRanges(lines[index], matcher);
    if (ranges.length === 0) continue;
    matchCount += ranges.length;
    if (matches.length < Math.min(MAX_MATCHES_PER_FILE, budget)) {
      matches.push(toLineMatch(lines[index], index + 1, ranges));
    }
  }
  return { matches, matchCount };
};

/**
 * Metadata-only page of a project's entries (no file contents), for the
 * quick-open path list. Pages are bounded by bytes read so large text files
 * can't exceed the query read limit.
 */
export const listEntries = query({
  args: {
    projectId: v.id("projects"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    const result = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .paginate({ ...args.paginationOpts, maximumBytesRead: SCAN_BYTES });
    return {
      ...result,
      page: result.page.map(({ _id, name, type, parentId, storageId }) => ({
        _id,
        name,
        type,
        parentId,
        isBinary: storageId !== undefined,
      })),
    };
  },
});

/**
 * Project-wide text search. Candidates come from the full-text index (for
 * plain queries) plus a bounded substring scan of the project, so partial
 * identifiers and regexes match too. Line matches and previews are computed
 * here so the client never downloads file contents.
 */
export const searchContent = query({
  args: {
    projectId: v.id("projects"),
    query: v.string(),
    options: searchOptions,
    /** Search a thread branch: its text where it changed main, over main. */
    branchId: v.optional(v.id("branches")),
  },
  handler: async (ctx, args): Promise<SearchResult> => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    validateQuery(args.query);
    const layer = args.branchId
      ? await branchLayer(ctx, args.projectId, args.branchId)
      : null;
    if (!args.query)
      return { ok: true, files: [], totalMatches: 0, truncated: false };

    const matcher = buildMatcher(args.query, args.options);
    if (typeof matcher === "string") return { ok: false, error: matcher };

    const indexed = args.options.regex
      ? []
      : await ctx.db
          .query("files")
          .withSearchIndex("search_content", (q) =>
            q.search("content", args.query).eq("projectId", args.projectId),
          )
          .take(MAX_RESULT_FILES);
    const scan = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .paginate({
        cursor: null,
        numItems: 2_000,
        maximumBytesRead: SCAN_BYTES,
      });

    const candidates = new Map<Id<"files">, Doc<"files">>();
    for (const file of [...indexed, ...scan.page]) {
      // On a branch an empty main file may have text on the branch.
      const text = file.content || (layer !== null && !file.storageId);
      if (file.type === "file" && text) candidates.set(file._id, file);
    }

    const pathOf = createPathResolver(ctx);
    const files: FileMatches[] = [];
    let totalMatches = 0;
    let shownMatches = 0;
    let truncated = !scan.isDone;

    // On a branch: main's files read through its layer, then the branch's
    // files the search didn't come to that way: new ones, ones main deleted
    // since, and changed ones outside the scan.
    const targets: {
      fileId: Id<"files"> | null;
      name: string;
      path: string | null;
      content: string;
    }[] = [];
    const seen = new Set<string>();
    for (const file of candidates.values()) {
      if (!layer) {
        targets.push({
          fileId: file._id,
          name: file.name,
          path: null,
          content: file.content ?? "",
        });
        continue;
      }
      const path = await pathOf(file);
      seen.add(path);
      const row = layer.get(path);
      if (row?.kind === "deleted" || row?.kind === "folder") continue;
      targets.push({
        fileId: file._id,
        name: file.name,
        path,
        content: row ? (row.content ?? "") : (file.content ?? ""),
      });
    }
    for (const row of layer?.values() ?? []) {
      if (row.kind !== "file" || seen.has(row.path)) continue;
      targets.push({
        fileId: null,
        name: row.path.slice(row.path.lastIndexOf("/") + 1),
        path: row.path,
        content: row.content ?? "",
      });
    }

    for (const target of targets) {
      const budget = MAX_TOTAL_MATCHES - shownMatches;
      const { matches, matchCount } = matchFile(
        target.content,
        matcher,
        budget,
      );
      if (matchCount === 0) continue;
      if (files.length === MAX_RESULT_FILES || budget <= 0) {
        truncated = true;
        break;
      }
      totalMatches += matchCount;
      shownMatches += matches.length;
      const file = target.fileId ? candidates.get(target.fileId) : null;
      files.push({
        fileId: target.fileId,
        name: target.name,
        path: target.path ?? (file ? await pathOf(file) : ""),
        matches,
        matchCount,
      });
    }

    files.sort((a, b) =>
      a.path.localeCompare(b.path, undefined, { numeric: true }),
    );
    return { ok: true, files, totalMatches, truncated };
  },
});

/** A branch's changed rows by path, for searching it over main. */
const branchLayer = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  branchId: Id<"branches">,
) => {
  // A branch merged or discarded meanwhile: its files are main's again.
  const branch = await ctx.db.get(branchId);
  if (branch?.projectId !== projectId || branch.status !== "open") return null;
  const rows = await listBranchEntries(ctx, branchId);
  return new Map<string, BranchFile>(rows.map((row) => [row.path, row]));
};

/**
 * `content` with every match replaced, line by line like `matchFile` so only
 * matches search showed change, and how many there were.
 */
const replaceText = (
  content: string,
  matcher: RegExp,
  replacement: string,
  regex: boolean,
) => {
  let count = 0;
  const replaceMatch = (...match: unknown[]) => {
    const [text] = match as [string];
    if (text.length === 0) return text;
    count++;
    if (!regex) return replacement;
    const offsetIndex = match.findIndex(
      (arg, i) => i > 0 && typeof arg === "number",
    );
    const groups = match.slice(1, offsetIndex) as (string | undefined)[];
    return replacement.replace(/\$(\$|&|\d{1,2})/g, (token, ref: string) => {
      if (ref === "$") return "$";
      if (ref === "&") return text;
      // As in JavaScript: without a tenth group, $10 is the first and a 0.
      const digits =
        Number(ref) > groups.length && ref.length === 2 ? ref[0] : ref;
      const group = Number(digits);
      if (group < 1 || group > groups.length) return token;
      // A group that took no part in the match is empty.
      return (groups[group - 1] ?? "") + ref.slice(digits.length);
    });
  };
  const next = content
    .split(/(\r?\n)/)
    .map((part, index) =>
      index % 2 === 0 ? part.replace(matcher, replaceMatch) : part,
    )
    .join("");
  return { content: next, count };
};

/** Replace on a branch: each file's branch text, written back to the branch. */
const replaceOnBranch = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  branchId: Id<"branches">,
  fileIds: Id<"files">[],
  paths: string[],
  replace: (content: string) => { content: string; count: number },
) => {
  const branch = await requireOpenBranch(ctx, projectId, branchId);
  const pathOf = createPathResolver(ctx);
  const targets = new Set(paths);
  for (const fileId of fileIds) {
    const file = await ctx.db.get(fileId);
    if (file?.projectId === projectId && file.type === "file") {
      targets.add(await pathOf(file));
    }
  }
  let replacements = 0;
  let filesChanged = 0;
  for (const path of targets) {
    const node = await readNode(ctx, projectId, branch._id, path);
    if (node?.type !== "file" || (!node.entry && node.mainFile?.storageId)) {
      continue;
    }
    const { content, count } = replace(node.content ?? "");
    if (count === 0) continue;
    const current = (await ctx.db.get(branch._id)) ?? branch;
    await writeBranchFile(ctx, current, path, content, { agent: false });
    replacements += count;
    filesChanged++;
  }
  return { replacements, filesChanged };
};

/**
 * Replaces every match in the given files (at most `MAX_REPLACE_BATCH` per
 * call; the client batches). Regex mode supports `$1`-style group references;
 * plain mode inserts the replacement literally. With `branchId` the files'
 * branch text changes, on the branch; `paths` names files only it has.
 */
export const replaceInFiles = mutation({
  args: {
    projectId: v.id("projects"),
    fileIds: v.array(v.id("files")),
    query: v.string(),
    replacement: v.string(),
    options: searchOptions,
    branchId: v.optional(v.id("branches")),
    paths: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "edit");
    validateQuery(args.query);
    const paths = args.paths ?? [];
    if (args.fileIds.length + paths.length > MAX_REPLACE_BATCH) {
      throw new ConvexError(
        `Replace at most ${MAX_REPLACE_BATCH} files at a time`,
      );
    }
    const matcher = buildMatcher(args.query, args.options);
    if (typeof matcher === "string") throw new ConvexError(matcher);
    const replace = (content: string) =>
      replaceText(content, matcher, args.replacement, args.options.regex);

    if (args.branchId) {
      return await replaceOnBranch(
        ctx,
        args.projectId,
        args.branchId,
        args.fileIds,
        paths,
        replace,
      );
    }

    const now = Date.now();
    let replacements = 0;
    let filesChanged = 0;

    for (const fileId of new Set(args.fileIds)) {
      const file = await ctx.db.get(fileId);
      if (!file || file.projectId !== args.projectId || file.type !== "file")
        continue;
      if (file.storageId || !file.content) continue;

      const { content, count } = replace(file.content);
      if (count === 0) continue;

      await recordVersion(ctx, file, content, "user");
      await ctx.db.patch(fileId, { content, updatedAt: now });
      replacements += count;
      filesChanged++;
    }

    if (filesChanged > 0) await touchProject(ctx, args.projectId, now);
    return { replacements, filesChanged };
  },
});
