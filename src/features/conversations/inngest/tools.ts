import "server-only";

import { tool, type ToolSet } from "ai";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { z } from "zod";

import { convex } from "@/lib/convex-server";
import { firecrawl, scrapeUrls } from "@/lib/firecrawl";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** Everything a tool needs to act on the right project and message. */
export interface AgentToolContext {
  internalKey: string;
  projectId: Id<"projects">;
  messageId: Id<"messages">;
  runId: string;
}

interface ToolOutcome {
  /** Short human summary for the chat activity log, e.g. "Edited src/app.tsx". */
  summary: string;
  /** Concise result sent back to the model. */
  output: string;
  /** Set when the call partly failed (e.g. one of several files). */
  failed?: boolean;
}

interface AgentTool {
  description: string;
  inputSchema: z.ZodType;
  run: (input: unknown, ctx: AgentToolContext) => Promise<ToolOutcome>;
  failureSummary: (input: unknown) => string;
}

const MAX_FILE_CHARS = 60_000;
const MAX_PAGE_CHARS = 20_000;

/** Types a tool's `run` against its own schema while storing it untyped. */
const defineTool = <S extends z.ZodType>(definition: {
  description: string;
  inputSchema: S;
  run: (input: z.infer<S>, ctx: AgentToolContext) => Promise<ToolOutcome>;
  failureSummary: (input: z.infer<S>) => string;
}): AgentTool => ({
  description: definition.description,
  inputSchema: definition.inputSchema,
  run: (input, ctx) => definition.run(definition.inputSchema.parse(input), ctx),
  failureSummary: (input) =>
    definition.failureSummary(definition.inputSchema.parse(input)),
});

const describeError = (error: unknown) => {
  if (error instanceof ConvexError) return String(error.data);
  if (error instanceof Error) return error.message;
  return "Unknown error";
};

/** "Read src/a.ts" for one path, "Read 3 files" for many. */
const summarize = (verb: string, items: string[], noun = "files") =>
  items.length === 1
    ? `${verb} ${items[0]}`
    : `${verb} ${items.length} ${noun}`;

const truncate = (text: string, max: number) =>
  text.length > max
    ? `${text.slice(0, max)}\n… [truncated ${text.length - max} characters]`
    : text;

/** Formats per-item results from batch mutations for the model. */
const reportBatch = (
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
  };
};

const pathSchema = z
  .string()
  .min(1)
  .describe('Path relative to the project root, e.g. "src/app/page.tsx"');

const keyArgs = ({ internalKey, projectId }: AgentToolContext) => ({
  internalKey,
  projectId,
});

const LIST_PAGE = { numItems: 1000, maximumBytesRead: 4 * 1024 * 1024 };

/** Every file and folder in the project with its path, sorted by path. */
const listProjectFiles = async (ctx: AgentToolContext) => {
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

  return entries
    .map((entry) => ({ ...entry, path: pathOf(entry) }))
    .sort((a, b) => a.path.localeCompare(b.path));
};

const fileTools = {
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
          ? files
              .map((f) =>
                f.type === "folder"
                  ? `${f.path}/`
                  : f.binary
                    ? `${f.path} (binary)`
                    : f.path,
              )
              .join("\n")
          : "The project is empty.",
      };
    },
  }),

  readFiles: defineTool({
    description:
      "Read the full contents of one or more text files. Read every file before editing it.",
    inputSchema: z.object({ paths: z.array(pathSchema).min(1).max(20) }),
    failureSummary: ({ paths }) => summarize("Failed to read", paths),
    run: async ({ paths }, ctx) => {
      const files = await convex.query(api.system.readFiles, {
        ...keyArgs(ctx),
        paths,
      });
      const read = files.filter((f) => f.content !== undefined);
      return {
        summary: read.length
          ? summarize(
              "Read",
              read.map((f) => f.path),
            )
          : summarize("Failed to read", paths),
        output: files
          .map((f) =>
            f.content !== undefined
              ? `=== ${f.path} ===\n${truncate(f.content, MAX_FILE_CHARS)}`
              : `=== ${f.path} ===\nError: ${f.error}`,
          )
          .join("\n\n"),
        failed: read.length < files.length,
      };
    },
  }),

  createFiles: defineTool({
    description:
      "Create one or more new files with their full contents. Missing folders are created automatically. Fails for paths that already exist; use updateFile for those.",
    inputSchema: z.object({
      files: z
        .array(z.object({ path: pathSchema, content: z.string() }))
        .min(1)
        .max(50),
    }),
    failureSummary: ({ files }) =>
      summarize(
        "Failed to create",
        files.map((f) => f.path),
      ),
    run: async ({ files }, ctx) =>
      reportBatch(
        await convex.mutation(api.system.createFiles, {
          ...keyArgs(ctx),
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
      const result = await convex.mutation(api.system.updateFile, {
        ...keyArgs(ctx),
        path,
        edits,
        content,
      });
      return {
        summary: `Edited ${result.path}`,
        output: `Updated ${result.path} (${result.lines} lines)`,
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
        ...keyArgs(ctx),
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
      newName: z.string().min(1).describe('New name, e.g. "index.tsx"'),
    }),
    failureSummary: ({ path }) => `Failed to rename ${path}`,
    run: async ({ path, newName }, ctx) => {
      const { from, to } = await convex.mutation(api.system.renameFile, {
        ...keyArgs(ctx),
        path,
        newName,
      });
      return {
        summary: `Renamed ${from} → ${to}`,
        output: `Renamed ${from} to ${to}`,
      };
    },
  }),

  deleteFiles: defineTool({
    description:
      "Delete files or folders. Folders are deleted with everything inside them. Only delete what the user asked for or what your change makes obsolete.",
    inputSchema: z.object({ paths: z.array(pathSchema).min(1).max(50) }),
    failureSummary: ({ paths }) => summarize("Failed to delete", paths),
    run: async ({ paths }, ctx) =>
      reportBatch(
        await convex.mutation(api.system.deleteFiles, {
          ...keyArgs(ctx),
          paths,
        }),
        "Deleted",
      ),
  }),
} satisfies Record<string, AgentTool>;

const scrapeUrlsTool = defineTool({
  description:
    "Fetch web pages (docs, references, examples) as Markdown. Use when the user shares a URL or you need current documentation.",
  inputSchema: z.object({ urls: z.array(z.url()).min(1).max(5) }),
  failureSummary: ({ urls }) => summarize("Failed to read", urls, "web pages"),
  run: async ({ urls }) => {
    const pages = await scrapeUrls(urls);
    const missing = urls.filter((url) => !pages.some((p) => p.url === url));
    return {
      summary: pages.length
        ? summarize(
            "Read",
            pages.map((p) => new URL(p.url).host),
            "web pages",
          )
        : summarize("Failed to read", urls, "web pages"),
      output: [
        ...pages.map(
          (p) => `=== ${p.url} ===\n${truncate(p.markdown, MAX_PAGE_CHARS)}`,
        ),
        ...missing.map(
          (url) => `=== ${url} ===\nError: could not fetch this page`,
        ),
      ].join("\n\n"),
      failed: missing.length > 0,
    };
  },
});

const getAgentTools = (): Record<string, AgentTool> =>
  firecrawl ? { ...fileTools, scrapeUrls: scrapeUrlsTool } : fileTools;

/**
 * Tool schemas for the model. They intentionally have no `execute`: the
 * agent loop runs each call in its own durable Inngest step instead.
 */
export const getToolDefinitions = (): ToolSet =>
  Object.fromEntries(
    Object.entries(getAgentTools()).map(([name, definition]) => [
      name,
      tool({
        description: definition.description,
        inputSchema: definition.inputSchema,
      }),
    ]),
  );

/**
 * Runs one tool call, records a summary in the message's activity log, and
 * returns the text result for the model. Never throws: failures are reported
 * to the model so it can correct itself.
 */
export const executeToolCall = async (
  call: { toolName: string; input: unknown },
  ctx: AgentToolContext,
): Promise<string> => {
  const definition = getAgentTools()[call.toolName];
  if (!definition) {
    return `Error: unknown tool "${call.toolName}"`;
  }

  const parsed = definition.inputSchema.safeParse(call.input);
  if (!parsed.success) {
    return `Error: invalid input for ${call.toolName}. ${z.prettifyError(parsed.error)}`;
  }

  let outcome: ToolOutcome;
  try {
    outcome = await definition.run(parsed.data, ctx);
  } catch (error) {
    outcome = {
      summary: definition.failureSummary(parsed.data),
      output: `Error: ${describeError(error)}`,
      failed: true,
    };
  }

  await convex.mutation(api.system.appendToolActivity, {
    internalKey: ctx.internalKey,
    messageId: ctx.messageId,
    runId: ctx.runId,
    activity: {
      tool: call.toolName,
      summary: outcome.summary,
      status: outcome.failed ? "error" : "ok",
    },
  });

  return outcome.output;
};
