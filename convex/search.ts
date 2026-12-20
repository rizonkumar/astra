import { paginationOptsValidator } from "convex/server";
import { ConvexError, v, type Infer } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { touchProject } from "./lib/files";
import { verifyProjectAccess } from "./lib/guards";
import { MAX_REPLACE_BATCH } from "./lib/search-limits";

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
  fileId: Id<"files">;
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
    preview: `${prefix}${text.slice(start, end)}${end < text.length ? "…" : ""}`,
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

/** "src/app/page.tsx"-style path, caching folders shared between results. */
const resolvePath = async (
  ctx: QueryCtx,
  file: Doc<"files">,
  folders: Map<Id<"files">, Doc<"files"> | null>,
) => {
  const segments = [file.name];
  let parentId = file.parentId;
  while (parentId) {
    if (!folders.has(parentId))
      folders.set(parentId, await ctx.db.get(parentId));
    const parent = folders.get(parentId);
    if (!parent) break;
    segments.unshift(parent.name);
    parentId = parent.parentId;
  }
  return segments.join("/");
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
    await verifyProjectAccess(ctx, args.projectId);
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
  },
  handler: async (ctx, args): Promise<SearchResult> => {
    await verifyProjectAccess(ctx, args.projectId);
    validateQuery(args.query);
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
      if (file.type === "file" && file.content) candidates.set(file._id, file);
    }

    const folders = new Map<Id<"files">, Doc<"files"> | null>();
    const files: FileMatches[] = [];
    let totalMatches = 0;
    let shownMatches = 0;
    let truncated = !scan.isDone;

    for (const file of candidates.values()) {
      const budget = MAX_TOTAL_MATCHES - shownMatches;
      const { matches, matchCount } = matchFile(
        file.content ?? "",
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
      files.push({
        fileId: file._id,
        name: file.name,
        path: await resolvePath(ctx, file, folders),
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

/**
 * Replaces every match in the given files (at most `MAX_REPLACE_BATCH` per
 * call; the client batches). Regex mode supports `$1`-style group references;
 * plain mode inserts the replacement literally.
 */
export const replaceInFiles = mutation({
  args: {
    projectId: v.id("projects"),
    fileIds: v.array(v.id("files")),
    query: v.string(),
    replacement: v.string(),
    options: searchOptions,
  },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    validateQuery(args.query);
    if (args.fileIds.length > MAX_REPLACE_BATCH) {
      throw new ConvexError(
        `Replace at most ${MAX_REPLACE_BATCH} files at a time`,
      );
    }
    const matcher = buildMatcher(args.query, args.options);
    if (typeof matcher === "string") throw new ConvexError(matcher);

    const now = Date.now();
    let replacements = 0;
    let filesChanged = 0;

    for (const fileId of new Set(args.fileIds)) {
      const file = await ctx.db.get(fileId);
      if (!file || file.projectId !== args.projectId || file.type !== "file")
        continue;
      if (file.storageId || !file.content) continue;

      let count = 0;
      const replaceMatch = (...match: unknown[]) => {
        const [text] = match as [string];
        if (text.length === 0) return text;
        count++;
        if (!args.options.regex) return args.replacement;
        const offsetIndex = match.findIndex(
          (arg, i) => i > 0 && typeof arg === "number",
        );
        const groups = match.slice(1, offsetIndex) as (string | undefined)[];
        return args.replacement.replace(
          /\$(\$|&|\d{1,2})/g,
          (token, ref: string) => {
            if (ref === "$") return "$";
            if (ref === "&") return text;
            return groups[Number(ref) - 1] ?? token;
          },
        );
      };
      // Line by line, like `matchFile`, so only matches search showed change.
      const content = file.content
        .split(/(\r?\n)/)
        .map((part, index) =>
          index % 2 === 0 ? part.replace(matcher, replaceMatch) : part,
        )
        .join("");
      if (count === 0) continue;

      await ctx.db.patch(fileId, { content, updatedAt: now });
      replacements += count;
      filesChanged++;
    }

    if (filesChanged > 0) await touchProject(ctx, args.projectId, now);
    return { replacements, filesChanged };
  },
});
