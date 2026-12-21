import "server-only";

import { tool, type ToolSet } from "ai";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { z } from "zod";

import { convex } from "@/lib/convex-server";
import { firecrawl, scrapeUrls } from "@/lib/firecrawl";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  COMMAND_TIMEOUT_MS,
  MAX_COMMANDS_PER_RUN,
} from "../../../../convex/lib/commands";
import {
  FLINT_RULES_PATH,
  MAX_REMEMBERED_RULE_CHARS,
  appendRememberedRule,
} from "../../../../convex/lib/rules";
import { ASK_USER_TIMEOUT_MS } from "../../../../convex/lib/runs";
import { describeBinaryFile } from "../lib/binary-files";
import type { AgentMode } from "../types";
import {
  coerceToSchema,
  correctiveToolError,
  fixToolInput,
  TOOL_ERROR_NOTE,
} from "./tool-repair";

/** Everything a tool needs to act on the right project and message. */
export interface AgentToolContext {
  internalKey: string;
  projectId: Id<"projects">;
  messageId: Id<"messages">;
  runId: string;
  mode: AgentMode;
  /** Set on branch threads: files are read and written on this branch. */
  branchId?: Id<"branches">;
}

interface ToolOutcome {
  /** Short human summary for the chat activity log, e.g. "Edited src/app.tsx". */
  summary: string;
  /** Concise result sent back to the model. */
  output: string;
  /** Set when the call partly failed (e.g. one of several files). */
  failed?: boolean;
  /** Project paths the call touched, for the grouped work log. */
  paths?: string[];
}

interface AgentTool {
  description: string;
  inputSchema: z.ZodType;
  run: (input: unknown, ctx: AgentToolContext) => Promise<ToolOutcome>;
  failureSummary: (input: unknown) => string;
  /** Not shown in the work log (e.g. plan updates, which render on their own). */
  silent?: boolean;
}

const MAX_FILE_CHARS = 60_000;
const MAX_PAGE_CHARS = 20_000;

type JsonSchema = Parameters<typeof coerceToSchema>[1];

/** JSON schema of each zod input schema, for `coerceToSchema`. */
const jsonSchemas = new WeakMap<z.ZodType, JsonSchema>();

/**
 * Parses tool input after coercing near-misses from small models (arrays
 * sent as strings, nulls for optional fields; see `tool-repair.ts`).
 */
const parseToolInput = <S extends z.ZodType>(
  schema: S,
  input: unknown,
  toolName = "",
) => {
  const direct = schema.safeParse(input);
  if (direct.success) return direct;
  let json = jsonSchemas.get(schema);
  if (!json) {
    json = z.toJSONSchema(schema, {
      io: "input",
      unrepresentable: "any",
    }) as JsonSchema;
    jsonSchemas.set(schema, json);
  }
  // The coerced input is the closer one, so its errors are the useful ones.
  return schema.safeParse(fixToolInput(toolName, coerceToSchema(input, json)));
};

/**
 * The validation error for the model. Zod v4 also runs length checks on a
 * value of the wrong type ("steps" sent as a string reports "expected string
 * to have <=8 characters"), so size issues on a path that already has a type
 * issue are dropped.
 */
const describeInputError = (toolName: string, error: z.ZodError) => {
  const key = (path: PropertyKey[]) => path.map(String).join(".");
  const mistyped = new Set(
    error.issues
      .filter((issue) => issue.code === "invalid_type")
      .map((issue) => key(issue.path)),
  );
  const issues = error.issues.filter(
    (issue) =>
      !(
        (issue.code === "too_big" || issue.code === "too_small") &&
        mistyped.has(key(issue.path))
      ),
  );
  return correctiveToolError(
    toolName,
    z.prettifyError(new z.ZodError(issues)).replace(/\s*\n\s*/g, " "),
  );
};

/** Types a tool's `run` against its own schema while storing it untyped. */
const defineTool = <S extends z.ZodType>(definition: {
  description: string;
  inputSchema: S;
  run: (input: z.infer<S>, ctx: AgentToolContext) => Promise<ToolOutcome>;
  failureSummary: (input: z.infer<S>) => string;
  silent?: boolean;
}): AgentTool => ({
  description: definition.description,
  inputSchema: definition.inputSchema,
  silent: definition.silent,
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
    paths: done,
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

/** File reads go through the thread's branch when it has one. */
const readArgs = (ctx: AgentToolContext) => ({
  ...keyArgs(ctx),
  branchId: ctx.branchId,
});

/** Writes carry the run so Convex can checkpoint them and reject stale runs. */
const writeArgs = (ctx: AgentToolContext) => ({
  ...readArgs(ctx),
  run: { messageId: ctx.messageId, runId: ctx.runId },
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

/** " Did you mean README.md?" for a missing path, or "". */
const didYouMean = async (ctx: AgentToolContext, missing: string) => {
  const paths = await similarPaths(ctx, missing).catch(() => []);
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
  const matches = await similarPaths(ctx, missing).catch(() => []);
  const name = missing.split("/").pop()?.toLowerCase() ?? "";
  const found = matches[0]?.split("/").pop()?.toLowerCase() ?? "";
  // The same name, or the same name with an extension ("README" → "README.md").
  const same =
    found === name || (!name.includes(".") && found.startsWith(`${name}.`));
  return matches.length === 1 && same ? matches[0] : undefined;
};

const readTools = {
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
      'Read the full contents of one or more text files. "paths" is a list, e.g. ["src/app/page.tsx"]. Read every file before editing it. Images and other binary files come back as a short description.',
    inputSchema: z.object({ paths: z.array(pathSchema).min(1).max(20) }),
    failureSummary: ({ paths }) => summarize("Failed to read", paths),
    run: async ({ paths }, ctx) => {
      const asked = await convex.query(api.system.readFiles, {
        ...readArgs(ctx),
        paths,
      });
      // A wrong folder with an unambiguous name reads the right file.
      const files = await Promise.all(
        asked.map(async (f) => {
          if (!f.error?.includes("does not exist")) return f;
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
        output: (
          await Promise.all(
            files.map(async (f) =>
              f.error?.includes("does not exist")
                ? { ...f, error: f.error + (await didYouMean(ctx, f.path)) }
                : f,
            ),
          )
        )
          .map((f) =>
            f.content !== undefined
              ? `=== ${f.path} ===\n${truncate(f.content, MAX_FILE_CHARS)}`
              : f.binary !== undefined
                ? `=== ${f.path} ===\n${describeBinaryFile(f.path, f.binary)}`
                : `=== ${f.path} ===\nError: ${f.error}`,
          )
          .join("\n\n"),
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

const writeTools = {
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
      const update = (target: string) =>
        convex.mutation(api.system.updateFile, {
          ...writeArgs(ctx),
          path: target,
          edits,
          content,
        });
      let result: Awaited<ReturnType<typeof update>>;
      try {
        result = await update(path);
      } catch (error) {
        // A wrong folder with an unambiguous name edits the right file.
        const meant = describeError(error).includes("does not exist")
          ? await onlyFileNamed(ctx, path)
          : undefined;
        if (!meant) throw error;
        result = await update(meant);
      }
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
      newName: z.string().min(1).describe('New name, e.g. "index.tsx"'),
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
    inputSchema: z.object({ paths: z.array(pathSchema).min(1).max(50) }),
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

/** Work-log row for the rule files a run read; not a tool the model calls. */
export const READ_RULES_ACTIVITY = "readRules";

const updateRulesTool = defineTool({
  description: `Remember something for this project: appends one rule to ${FLINT_RULES_PATH} (created if missing), which you and future runs read before every reply. Call it when the user says "remember…", "from now on…", "always…" or "never…". Send the rule as one short, self-contained sentence.`,
  inputSchema: z.object({
    rule: z
      .string()
      .trim()
      .min(1)
      .max(MAX_REMEMBERED_RULE_CHARS)
      .describe('The rule, e.g. "Use pnpm, never npm."'),
  }),
  failureSummary: () => `Failed to update ${FLINT_RULES_PATH}`,
  run: async ({ rule }, ctx) => {
    const [current] = await convex.query(api.system.readFiles, {
      ...readArgs(ctx),
      paths: [FLINT_RULES_PATH],
    });
    const exists = current?.content !== undefined;
    const content = appendRememberedRule(current?.content ?? null, rule);
    if (exists) {
      await convex.mutation(api.system.updateFile, {
        ...writeArgs(ctx),
        path: FLINT_RULES_PATH,
        content,
      });
    } else {
      const [created] = await convex.mutation(api.system.createFiles, {
        ...writeArgs(ctx),
        files: [{ path: FLINT_RULES_PATH, content }],
      });
      if (created?.error) throw new Error(created.error);
    }
    return {
      summary: `${exists ? "Edited" : "Created"} ${FLINT_RULES_PATH}`,
      output: `Saved to ${FLINT_RULES_PATH}: "${rule}". It applies from the next reply on.`,
      paths: [FLINT_RULES_PATH],
    };
  },
});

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

const MAX_PLAN_STEPS = 8;

const updatePlanTool = defineTool({
  description: `Set the checklist the user sees while you work (at most ${MAX_PLAN_STEPS} short steps). Call it once you know the steps of a multi-step task, then again whenever a step starts or finishes; always send the whole list. Skip it for one-step tasks.`,
  inputSchema: z.object({
    steps: z
      .array(
        z.object({
          title: z.string().min(1).max(120).describe("Short imperative step"),
          status: z.enum(["pending", "in_progress", "done"]),
        }),
      )
      .min(1)
      .max(MAX_PLAN_STEPS),
  }),
  silent: true,
  failureSummary: () => "Failed to update the plan",
  run: async ({ steps }, ctx) => {
    await convex.mutation(api.system.setPlan, {
      internalKey: ctx.internalKey,
      messageId: ctx.messageId,
      runId: ctx.runId,
      plan: steps,
    });
    const done = steps.filter((step) => step.status === "done").length;
    return {
      summary: "Updated the plan",
      output: `Plan saved (${done}/${steps.length} done).`,
    };
  },
});

const MAX_PROPOSAL_STEPS = 12;
const MAX_PROPOSAL_FILES = 30;

const proposePlanTool = defineTool({
  description:
    "Show the user your implementation plan as a card with a Build button. Call it once, after reading the relevant files: a title, the ordered steps, and every file the change will create, edit or delete. The user reviews it and clicks Build to have Agent mode carry it out.",
  inputSchema: z.object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .describe("Short title of the change"),
    summary: z
      .string()
      .trim()
      .max(600)
      .optional()
      .describe("One or two sentences: the approach and why"),
    steps: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(160).describe("Imperative step"),
          detail: z
            .string()
            .trim()
            .max(600)
            .optional()
            .describe("What exactly to do in this step"),
        }),
      )
      .min(1)
      .max(MAX_PROPOSAL_STEPS),
    files: z
      .array(
        z.object({
          path: pathSchema,
          change: z.enum(["create", "edit", "delete"]),
          note: z.string().trim().max(200).optional(),
        }),
      )
      .max(MAX_PROPOSAL_FILES)
      .default([]),
  }),
  silent: true,
  failureSummary: () => "Failed to propose the plan",
  run: async (proposal, ctx) => {
    await convex.mutation(api.system.setProposal, {
      internalKey: ctx.internalKey,
      messageId: ctx.messageId,
      runId: ctx.runId,
      proposal,
    });
    return {
      summary: "Proposed a plan",
      output:
        "The plan is shown to the user with a Build button. Do not call more tools. Reply with one or two sentences that introduce the plan; do not repeat the steps.",
    };
  },
});

export const PROPOSE_PLAN_TOOL = "proposePlan";

/**
 * Tools available in a mode. Ask and Plan modes only get read-only tools, so
 * the restriction is enforced by what the model can call, not by the prompt.
 */
const getAgentTools = (mode: AgentMode): Record<string, AgentTool> => {
  const web: Record<string, AgentTool> = firecrawl
    ? { scrapeUrls: scrapeUrlsTool }
    : {};
  switch (mode) {
    case "ask":
      return { ...readTools, ...web };
    case "plan":
      return { ...readTools, ...web, [PROPOSE_PLAN_TOOL]: proposePlanTool };
    default:
      return {
        ...readTools,
        ...writeTools,
        updateRules: updateRulesTool,
        updatePlan: updatePlanTool,
        ...web,
      };
  }
};

/**
 * The project's file list plus package.json, for a model that can't call
 * listFiles/readFiles itself.
 */
export const describeProject = async (ctx: AgentToolContext) => {
  const files = await listProjectFiles(ctx);
  const listing = files
    .filter((file) => file.type === "file")
    .map((file) => file.path)
    .slice(0, 400)
    .join("\n");
  const [manifest] = files.some((file) => file.path === "package.json")
    ? await convex.query(api.system.readFiles, {
        ...readArgs(ctx),
        paths: ["package.json"],
      })
    : [];
  return [
    `<project_files>\n${listing || "The project is empty."}\n</project_files>`,
    manifest?.content !== undefined &&
      `<file path="package.json">\n${truncate(manifest.content, 8_000)}\n</file>`,
  ]
    .filter(Boolean)
    .join("\n");
};

/* ──────────────────────────────── runCommand ──────────────────────────────── */

/**
 * Runs in the user's browser WebContainer rather than in a step, so the agent
 * loop drives it in three parts: `queueCommand` → wait for the browser →
 * `describeCommandResult`.
 */
export const RUN_COMMAND_TOOL = "runCommand";

const runCommandInput = z.object({
  command: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe('Shell command, e.g. "npm install", "npm test", "npm run build"'),
});

const runCommandTool = tool({
  description: `Run a shell command in the project's browser container (Node.js, npm; jsh shell) and get its exit code and the tail of its output. Use it to install dependencies, build, type-check, lint and run tests. Commands must finish on their own: no dev servers (the preview already runs one) and no watch mode (use e.g. "vitest run"). Stopped after ${COMMAND_TIMEOUT_MS / 60_000} minutes; at most ${MAX_COMMANDS_PER_RUN} per reply.`,
  inputSchema: runCommandInput,
});

/** Dev servers and watchers never exit; the preview already runs the app. */
const LONG_RUNNING_PATTERNS = [
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start|serve|preview|watch)\b/,
  /(?:^|[\s;&|])(?:vite(?!\s+build)|next\s+dev|nodemon|http-server|live-server|webpack-dev-server)(?:\s|$)/,
  /--watch\b/,
];

export type QueuedCommand =
  { commandId: Id<"commands">; command: string } | { output: string };

const recordCommandActivity = (
  ctx: AgentToolContext,
  activity: { summary: string; failed?: boolean; commandId?: Id<"commands"> },
) =>
  convex.mutation(api.system.appendToolActivity, {
    internalKey: ctx.internalKey,
    messageId: ctx.messageId,
    runId: ctx.runId,
    activity: {
      tool: RUN_COMMAND_TOOL,
      summary: activity.summary,
      status: activity.failed ? "error" : "ok",
      ...(activity.commandId && { commandId: activity.commandId }),
    },
  });

/**
 * Queues a runCommand call for the browser, or returns the model's answer
 * right away when it can't run (bad input, dev server, no open preview, over
 * budget). Never throws.
 */
export const queueCommand = async (
  input: unknown,
  ctx: AgentToolContext,
): Promise<QueuedCommand> => {
  const parsed = parseToolInput(runCommandInput, input);
  if (!parsed.success) {
    return {
      output: describeInputError(RUN_COMMAND_TOOL, parsed.error),
    };
  }
  const { command } = parsed.data;
  const refuse = async (output: string) => {
    await recordCommandActivity(ctx, {
      summary: `Couldn't run ${command}`,
      failed: true,
    });
    return { output };
  };

  if (LONG_RUNNING_PATTERNS.some((pattern) => pattern.test(command))) {
    return refuse(
      "Error: this command keeps running (dev server or watch mode). The Preview tab already runs the dev server and reloads on file changes. Run a command that exits, e.g. a build, a type-check or tests in run mode.",
    );
  }

  let queued: FunctionReturnType<typeof api.commands.enqueue>;
  try {
    queued = await convex.mutation(api.commands.enqueue, {
      ...keyArgs(ctx),
      messageId: ctx.messageId,
      runId: ctx.runId,
      command,
    });
  } catch (error) {
    return refuse(`Error: ${describeError(error)}`);
  }

  if (queued.status === "no_runner") {
    return refuse(
      'Error: no browser is running this project. Tell the user: "Open this project in Flint (Editor or Agent layout) in a supported browser, such as Chrome, Edge or Firefox, so I can run commands." Do not retry until they reply.',
    );
  }
  if (queued.status === "limit") {
    return refuse(
      `Error: you already ran ${MAX_COMMANDS_PER_RUN} commands in this reply. Stop running commands and summarise what is left for the user.`,
    );
  }

  await recordCommandActivity(ctx, {
    summary: `Ran ${command}`,
    commandId: queued.commandId,
  });
  return { commandId: queued.commandId, command };
};

/* ───────────────────────────────── askUser ───────────────────────────────── */

/**
 * Pauses the run until the user answers in the chat. Like runCommand it runs
 * outside a step: the loop shows the questions, waits for the answer event,
 * then reports the answers back to the model.
 */
export const ASK_USER_TOOL = "askUser";

export { ASK_USER_TIMEOUT_MS };

export const askUserInput = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(200),
        options: z
          .array(z.string().trim().min(1).max(120))
          .min(2)
          .max(3)
          .describe("2–3 short, distinct answers the user can pick"),
      }),
    )
    .min(1)
    .max(3),
});

const askUserTool = tool({
  description:
    "Ask the user up to 3 multiple-choice questions and wait for the answers. Only use it when a decision genuinely blocks the work and you can't infer it from the project (e.g. two incompatible approaches). The user may skip a question; then use your best judgment.",
  inputSchema: askUserInput,
});

/** Shows the questions, or returns the model's answer when the input is bad. */
export const showQuestions = async (
  input: unknown,
  ctx: AgentToolContext,
): Promise<
  { items: z.infer<typeof askUserInput>["questions"] } | { output: string }
> => {
  const parsed = parseToolInput(askUserInput, input);
  if (!parsed.success) {
    return {
      output: describeInputError(ASK_USER_TOOL, parsed.error),
    };
  }
  const items = parsed.data.questions;
  await convex.mutation(api.system.setQuestions, {
    internalKey: ctx.internalKey,
    messageId: ctx.messageId,
    runId: ctx.runId,
    items,
  });
  await convex.mutation(api.system.appendToolActivity, {
    internalKey: ctx.internalKey,
    messageId: ctx.messageId,
    runId: ctx.runId,
    activity: {
      tool: ASK_USER_TOOL,
      summary:
        items.length === 1
          ? `Asked ${items[0].question}`
          : `Asked ${items.length} questions`,
      status: "ok",
    },
  });
  return { items };
};

/** The model's view of the user's answers. */
export const describeAnswers = (
  items: { question: string }[],
  answers: (string | null)[] | null,
) =>
  answers === null
    ? "The user did not answer in time. Continue with your best judgment and say which assumption you made."
    : items
        .map(
          (item, index) =>
            `Q: ${item.question}\nA: ${answers[index] ?? "(skipped: use your best judgment)"}`,
        )
        .join("\n\n");

/** The model's view of a settled (or abandoned) command. */
export const describeCommandResult = (
  command: string,
  result: Pick<Doc<"commands">, "status" | "exitCode" | "output">,
) => {
  const output = result.output?.trim()
    ? `\nOutput (tail):\n${result.output.trim()}`
    : "\n(no output)";
  switch (result.status) {
    case "completed":
    case "failed":
      return `$ ${command}\nExit code: ${result.exitCode ?? "unknown"}${output}`;
    case "timed_out":
      return `$ ${command}\nThe command did not finish in time and was abandoned. If it is a server or watcher, do not run it.${output}`;
    default:
      return `$ ${command}\nThe command is still ${result.status}.`;
  }
};

/**
 * Tool schemas for the model. They intentionally have no `execute`: the
 * agent loop runs each call in its own durable Inngest step instead.
 */
export const getToolDefinitions = (
  mode: AgentMode,
  { onBranch = false }: { onBranch?: boolean } = {},
): ToolSet => ({
  ...Object.fromEntries(
    Object.entries(getAgentTools(mode)).map(([name, definition]) => [
      name,
      tool({
        description: definition.description,
        inputSchema: definition.inputSchema,
      }),
    ]),
  ),
  // Commands run in the browser against main's files, so not on a branch.
  ...(mode === "agent" && !onBranch && { [RUN_COMMAND_TOOL]: runCommandTool }),
  [ASK_USER_TOOL]: askUserTool,
});

/**
 * Runs one tool call, records a summary in the message's activity log, and
 * returns the text result for the model. Never throws: failures are reported
 * to the model so it can correct itself.
 */
export const executeToolCall = async (
  call: { toolName: string; input: unknown },
  ctx: AgentToolContext,
): Promise<string> => {
  const definition = getAgentTools(ctx.mode)[call.toolName];
  if (!definition && ctx.branchId && call.toolName === RUN_COMMAND_TOOL) {
    return `Error: ${RUN_COMMAND_TOOL} isn't available on a branch: commands run against the main files, not this branch. Finish the change with the file tools; the user runs it after merging.`;
  }
  if (!definition) {
    if (ctx.mode === "ask") {
      return `Error: "${call.toolName}" is not available in Ask mode, which is read-only. Describe the change instead and suggest switching to Agent mode.`;
    }
    if (ctx.mode === "plan") {
      return `Error: "${call.toolName}" is not available in Plan mode, which is read-only. Put the change in your plan with ${PROPOSE_PLAN_TOOL}; the user builds it in Agent mode.`;
    }
    return `Error: unknown tool "${call.toolName}". Tools you can call: ${Object.keys(getAgentTools(ctx.mode)).join(", ")}.\n${TOOL_ERROR_NOTE}`;
  }

  const parsed = parseToolInput(
    definition.inputSchema,
    call.input,
    call.toolName,
  );
  if (!parsed.success) {
    return describeInputError(call.toolName, parsed.error);
  }

  let outcome: ToolOutcome;
  try {
    outcome = await definition.run(parsed.data, ctx);
  } catch (error) {
    const message = describeError(error);
    const path = (parsed.data as { path?: unknown }).path;
    outcome = {
      summary: definition.failureSummary(parsed.data),
      output: `Error: ${message}${
        typeof path === "string" && message.includes("does not exist")
          ? await didYouMean(ctx, path)
          : ""
      }`,
      failed: true,
    };
  }

  if (!definition.silent || outcome.failed) {
    await convex.mutation(api.system.appendToolActivity, {
      internalKey: ctx.internalKey,
      messageId: ctx.messageId,
      runId: ctx.runId,
      activity: {
        tool: call.toolName,
        summary: outcome.summary,
        status: outcome.failed ? "error" : "ok",
        ...(outcome.paths?.length && { paths: outcome.paths.slice(0, 50) }),
      },
    });
  }

  return outcome.output;
};
