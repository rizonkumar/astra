import "server-only";

import type { FunctionReturnType } from "convex/server";
import { z } from "zod";

import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { describeBinaryFile } from "../lib/binary-files";
import { escapeXmlText } from "../lib/xml";
import {
  defineTool,
  isMissingPathMessage,
  keyArgs,
  pathSchema,
  readArgs,
  summarize,
  truncate,
  writeArgs,
  type AgentTool,
  type AgentToolContext,
  type ToolOutcome,
} from "./tool-kit";

const MAX_FILE_CHARS = 60_000;
/** Files one call may read, create or delete. */
const MAX_READ_PATHS = 20;
const MAX_WRITE_PATHS = 50;
/** What `describeProject` shows a model that can't call tools. */
const MAX_LISTED_FILES = 400;
const MAX_MANIFEST_CHARS = 8_000;

/** Formats per-item results from batch mutations for the model. */
export const reportBatch = (
  results: { path: string; error?: string }[],
  verb: string,
): ToolOutcome => {
  const done = results.filter((r) => !r.error).map((r) => r.path);
  const failed = results.filter((r) => r.error);
  const lines = [
    ...done.map((path) => `${verb}: ${path}`),
    ...failed.map((r) => `Error (${r.path}): ${r.error}`),
  ];
  return {
    summary: done.length
      ? summarize(verb, done)
      : summarize(
          `Failed to ${verb.toLowerCase()}`,
          failed.map((r) => r.path),
        ),
    output: lines.join("\n"),
    failed: failed.length > 0,
    paths: done,
  };
};

const LIST_PAGE = { numItems: 1000, maximumBytesRead: 4 * 1024 * 1024 };

/** Every file and folder in the project with its path, sorted by path. */
export const listProjectFiles = async (ctx: AgentToolContext) => {
  const entries: FunctionReturnType<
    typeof api.system.listFileEntries
  >["entries"] = [];
  let cursor: string | null = null;
  for (;;) {
    const page: FunctionReturnType<typeof api.system.listFileEntries> =
      await convex.query(api.system.listFileEntries, {
        ...keyArgs(ctx),
        paginationOpts: { ...LIST_PAGE, cursor },
      });
    entries.push(...page.entries);
    if (page.isDone) break;
    cursor = page.continueCursor;
  }
  const layer = ctx.branchId
    ? await convex.query(api.system.listBranchLayer, {
        ...keyArgs(ctx),
        branchId: ctx.branchId,
      })
    : [];

  const byId = new Map(entries.map((entry) => [entry._id, entry]));
  const paths = new Map<Id<"files">, string>();
  const pathOf = (entry: (typeof entries)[number]): string => {
    const cached = paths.get(entry._id);
    if (cached) return cached;
    const parent = entry.parentId ? byId.get(entry.parentId) : undefined;
    const path = parent ? `${pathOf(parent)}/${entry.name}` : entry.name;
    paths.set(entry._id, path);
    return path;
  };

  const files = new Map(
    entries.map((entry) => {
      const path = pathOf(entry);
      return [path, { path, type: entry.type, binary: entry.binary }];
    }),
  );
  // A branch lays its changes over main: deletions hide paths, its files
  // (and the folders they imply) are added.
  for (const row of layer) {
    if (row.kind === "deleted") {
      files.delete(row.path);
      continue;
    }
    files.set(row.path, { path: row.path, type: row.kind, binary: false });
    const segments = row.path.split("/");
    for (let i = 1; i < segments.length; i++) {
      const folder = segments.slice(0, i).join("/");
      if (!files.has(folder)) {
        files.set(folder, { path: folder, type: "folder", binary: false });
      }
    }
  }
  return [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
};

/**
 * For a path that doesn't exist: project files with the same name
 * (any case, any folder), e.g. "README.md" for "src/app/README.md" or
 * "README". Empty when nothing is close.
 */
const similarPaths = async (ctx: AgentToolContext, missing: string) => {
  const name = missing.split("/").pop()?.toLowerCase() ?? "";
  if (!name) return [];
  const files = (await listProjectFiles(ctx)).filter(
    (file) => file.type === "file",
  );
  const base = (path: string) => path.split("/").pop()!.toLowerCase();
  const stem = (path: string) => base(path).replace(/\.[^.]+$/, "");
  const exact = files.filter((file) => base(file.path) === name);
  const close = exact.length
    ? exact
    : files.filter((file) => stem(file.path) === name.replace(/\.[^.]+$/, ""));
  return close.slice(0, 3).map((file) => file.path);
};

/** A failed path lookup only costs the hint, but it is worth a log line. */
const logAndEmpty = (error: unknown): string[] => {
  console.warn("Similar-path lookup failed", error);
  return [];
};

/** " Did you mean README.md?" for a missing path, or "". */
export const didYouMean = async (ctx: AgentToolContext, missing: string) => {
  const paths = await similarPaths(ctx, missing).catch(logAndEmpty);
  return paths.length
    ? ` Did you mean ${paths.map((path) => `"${path}"`).join(" or ")}?`
    : "";
};

/**
 * The one file a missing path surely meant: the only file in the project
 * with that name ("src/app/README.md" or "README" → "README.md"). Small models
 * often guess the folder; this saves a round of failed calls.
 */
const onlyFileNamed = async (ctx: AgentToolContext, missing: string) => {
  const matches = await similarPaths(ctx, missing).catch(logAndEmpty);
  const name = missing.split("/").pop()?.toLowerCase() ?? "";
  const found = matches[0]?.split("/").pop()?.toLowerCase() ?? "";
  // The same name, or the same name with an extension ("README" → "README.md").
  const same =
    found === name || (!name.includes(".") && found.startsWith(`${name}.`));
  return matches.length === 1 && same ? matches[0] : undefined;
};

/** One line of the listFiles output. */
const describeListedFile = (file: {
  path: string;
  type: "file" | "folder";
  binary?: unknown;
}) => {
  if (file.type === "folder") return `${file.path}/`;
  return file.binary ? `${file.path} (binary)` : file.path;
};

/** One file's block of the readFiles output. */
const describeReadFile = (
  file: {
    path: string;
    content?: string;
    binary?: Parameters<typeof describeBinaryFile>[1];
    error?: string;
  },
  maxChars: number,
) => {
  const header = `=== ${file.path} ===\n`;
  if (file.content !== undefined) {
    return header + truncate(file.content, maxChars);
  }
  if (file.binary !== undefined) {
    return header + describeBinaryFile(file.path, file.binary);
  }
  return `${header}Error: ${file.error}`;
};

/**
 * The files one after another. Those that no longer fit in `maxChars` are
 * named, for the model to ask for them again on their own.
 */
const describeReadFiles = (
  files: Parameters<typeof describeReadFile>[0][],
  maxChars: number,
) => {
  let left = maxChars;
  return files
    .map((file, index) => {
      const size = file.content?.length ?? 0;
      if (index > 0 && Math.min(size, MAX_FILE_CHARS) > left) {
        return `=== ${file.path} ===\nNot shown: this answer is full. Read this file in a call of its own.`;
      }
      const text = describeReadFile(file, Math.min(MAX_FILE_CHARS, left));
      left -= text.length;
      return text;
    })
    .join("\n\n");
};

export const readTools = {
  listFiles: defineTool({
    description:
      "List every file and folder in the project. Folders end with '/'.",
    inputSchema: z.object({}),
    failureSummary: () => "Failed to list files",
    run: async (_input, ctx) => {
      const files = await listProjectFiles(ctx);
      const fileCount = files.filter((f) => f.type === "file").length;
      return {
        summary: `Listed ${fileCount} ${fileCount === 1 ? "file" : "files"}`,
        output: files.length
          ? files.map(describeListedFile).join("\n")
          : "The project is empty.",
      };
    },
  }),

  readFiles: defineTool({
    description:
      'Read the full contents of one or more text files. "paths" is a list, e.g. ["src/app/page.tsx"]. Read every file before editing it. Images and other binary files come back as a short description.',
    inputSchema: z.object({
      paths: z.array(pathSchema).min(1).max(MAX_READ_PATHS),
    }),
    failureSummary: ({ paths }) => summarize("Failed to read", paths),
    run: async ({ paths }, ctx) => {
      const asked = await convex.query(api.system.readFiles, {
        ...readArgs(ctx),
        paths,
      });
      // A wrong folder with an unambiguous name reads the right file.
      const files = await Promise.all(
        asked.map(async (f) => {
          if (!isMissingPathMessage(f.error)) return f;
          const meant = await onlyFileNamed(ctx, f.path);
          if (!meant || paths.includes(meant)) return f;
          const [found] = await convex.query(api.system.readFiles, {
            ...readArgs(ctx),
            paths: [meant],
          });
          return found ?? f;
        }),
      );
      // A binary file is read as a note about it, never as a failure.
      const read = files.filter(
        (f) => f.content !== undefined || f.binary !== undefined,
      );
      return {
        summary: read.length
          ? summarize(
              "Read",
              read.map((f) => f.path),
            )
          : summarize("Failed to read", paths),
        output: describeReadFiles(
          await Promise.all(
            files.map(async (f) =>
              isMissingPathMessage(f.error)
                ? { ...f, error: f.error + (await didYouMean(ctx, f.path)) }
                : f,
            ),
          ),
          // Room for the headers, so the whole answer isn't cut again.
          (ctx.maxOutputChars ?? Infinity) - 200 * paths.length,
        ),
        failed: read.length < files.length,
        paths: read.map((f) => f.path),
      };
    },
  }),

  searchFiles: defineTool({
    description:
      "Full-text search across the project's file contents. Returns matching files with a few matching lines each. Use it to find where something is defined or used before reading files.",
    inputSchema: z.object({
      query: z.string().min(1).max(200).describe("Words to search for"),
    }),
    failureSummary: ({ query }) => `Failed to search for "${query}"`,
    run: async ({ query }, ctx) => {
      const results = await convex.query(api.system.searchFiles, {
        ...readArgs(ctx),
        query,
      });
      return {
        summary: `Searched "${query}" (${results.length} ${results.length === 1 ? "file" : "files"})`,
        output: results.length
          ? results
              .map(
                (r) =>
                  `=== ${r.path} ===\n${r.matches.map((m) => `${m.line}: ${m.text}`).join("\n")}`,
              )
              .join("\n\n")
          : "No files matched.",
        paths: results.map((r) => r.path),
      };
    },
  }),
} satisfies Record<string, AgentTool>;

export const writeTools = {
  createFiles: defineTool({
    description:
      "Create one or more new files with their full contents. Missing folders are created automatically. Fails for paths that already exist; use updateFile for those.",
    inputSchema: z.object({
      files: z
        .array(z.object({ path: pathSchema, content: z.string() }))
        .min(1)
        .max(MAX_WRITE_PATHS),
    }),
    failureSummary: ({ files }) =>
      summarize(
        "Failed to create",
        files.map((f) => f.path),
      ),
    run: async ({ files }, ctx) =>
      reportBatch(
        await convex.mutation(api.system.createFiles, {
          ...writeArgs(ctx),
          files,
        }),
        "Created",
      ),
  }),

  updateFile: defineTool({
    description:
      'Change an existing file. Prefer "edits": exact find/replace pairs, where each "find" is copied verbatim from the file and matches exactly once. Use "content" only to replace the whole file.',
    inputSchema: z
      .object({
        path: pathSchema,
        edits: z
          .array(
            z.object({
              find: z.string().min(1).describe("Exact text to replace"),
              replace: z.string().describe("Replacement text"),
            }),
          )
          .min(1)
          .optional(),
        content: z
          .string()
          .optional()
          .describe("Complete new file content (replaces everything)"),
      })
      .refine(
        (input) =>
          (input.edits === undefined) !== (input.content === undefined),
        {
          message: 'Provide exactly one of "edits" or "content"',
        },
      ),
    failureSummary: ({ path }) => `Failed to edit ${path}`,
    run: async ({ path, edits, content }, ctx) => {
      // A missing path is never redirected to a similarly named file: a write
      // to the wrong file is worse than a failed call. `executeToolCall` adds
      // the "did you mean" hint to the error.
      const result = await convex.mutation(api.system.updateFile, {
        ...writeArgs(ctx),
        path,
        edits,
        content,
      });
      return {
        summary: `Edited ${result.path}`,
        output: `Updated ${result.path} (${result.lines} lines)`,
        paths: [result.path],
      };
    },
  }),

  createFolder: defineTool({
    description:
      "Create an empty folder (parents included). Not needed before createFiles.",
    inputSchema: z.object({ path: pathSchema }),
    failureSummary: ({ path }) => `Failed to create folder ${path}`,
    run: async ({ path }, ctx) => {
      const created = await convex.mutation(api.system.createFolder, {
        ...writeArgs(ctx),
        path,
      });
      return {
        summary: `Created folder ${created}`,
        output: `Created folder ${created}/`,
      };
    },
  }),

  renameFile: defineTool({
    description:
      "Rename a file or folder in place. newName is only the new final name, not a path.",
    inputSchema: z.object({
      path: pathSchema,
      newName: z
        .string()
        .min(1)
        .refine((name) => !name.includes("/") && name !== "..", {
          message: 'must be a bare name without "/"',
        })
        .describe('New name, e.g. "index.tsx"'),
    }),
    failureSummary: ({ path }) => `Failed to rename ${path}`,
    run: async ({ path, newName }, ctx) => {
      const { from, to } = await convex.mutation(api.system.renameFile, {
        ...writeArgs(ctx),
        path,
        newName,
      });
      return {
        summary: `Renamed ${from} → ${to}`,
        output: `Renamed ${from} to ${to}`,
        paths: [to],
      };
    },
  }),

  deleteFiles: defineTool({
    description:
      "Delete files or folders. Folders are deleted with everything inside them. Only delete what the user asked for or what your change makes obsolete.",
    inputSchema: z.object({
      paths: z.array(pathSchema).min(1).max(MAX_WRITE_PATHS),
    }),
    failureSummary: ({ paths }) => summarize("Failed to delete", paths),
    run: async ({ paths }, ctx) =>
      reportBatch(
        await convex.mutation(api.system.deleteFiles, {
          ...writeArgs(ctx),
          paths,
        }),
        "Deleted",
      ),
  }),
} satisfies Record<string, AgentTool>;

/**
 * The project's file list plus package.json, for a model that can't call
 * listFiles/readFiles itself.
 */
export const describeProject = async (ctx: AgentToolContext) => {
  const files = await listProjectFiles(ctx);
  const listing = files
    .filter((file) => file.type === "file")
    .map((file) => file.path)
    .slice(0, MAX_LISTED_FILES)
    .join("\n");
  const [manifest] = files.some((file) => file.path === "package.json")
    ? await convex.query(api.system.readFiles, {
        ...readArgs(ctx),
        paths: ["package.json"],
      })
    : [];
  return [
    `<project_files>\n${escapeXmlText(listing, "project_files") || "The project is empty."}\n</project_files>`,
    manifest?.content !== undefined &&
      `<file path="package.json">\n${escapeXmlText(truncate(manifest.content, MAX_MANIFEST_CHARS), "file")}\n</file>`,
  ]
    .filter(Boolean)
    .join("\n");
};
