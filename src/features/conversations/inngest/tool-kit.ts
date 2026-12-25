import "server-only";

import { ConvexError } from "convex/values";
import { z } from "zod";

import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { cutText } from "../../../../convex/lib/text";
import type { AgentMode } from "../types";
import {
  coerceToSchema,
  correctiveToolError,
  cuttableFields,
  fixToolInput,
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
  /** Whose run it is: GitHub is read with their account. */
  userId: string;
  /** Set on threads that review a pull request. */
  pull?: { owner: string; repo: string; number: number };
  /** Figma files whose frames this person attached here; unset when unattended. */
  figmaFiles?: string[];
  /** The project has a database and this is its owner's run. */
  database?: boolean;
  /** The project's index is ready and the user has a key for its model. */
  meaning?: boolean;
  /** The most text one answer may take of the model's context window. */
  maxOutputChars?: number;
  /** Set when a helper makes the call; its work-log rows go under it. */
  helperId?: string;
}

export interface ToolOutcome {
  /** Short human summary for the chat activity log, e.g. "Edited src/app.tsx". */
  summary: string;
  /** Concise result sent back to the model. */
  output: string;
  /** Set when the call partly failed (e.g. one of several files). */
  failed?: boolean;
  /** Project paths the call touched, for the grouped work log. */
  paths?: string[];
}

export interface AgentTool {
  description: string;
  inputSchema: z.ZodType;
  /** Both functions take input already validated against `inputSchema`. */
  run: (input: unknown, ctx: AgentToolContext) => Promise<ToolOutcome>;
  failureSummary: (input: unknown) => string;
  /** Not shown in the work log (e.g. plan updates, which render on their own). */
  silent?: boolean;
}

type JsonSchema = Parameters<typeof coerceToSchema>[1];

/** JSON schema of each zod input schema, for `coerceToSchema`. */
const jsonSchemas = new WeakMap<z.ZodType, JsonSchema>();

/**
 * Parses tool input after coercing near-misses from small models (arrays
 * sent as strings, nulls for optional fields; see `tool-repair.ts`).
 */
export const parseToolInput = <S extends z.ZodType>(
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
  return schema.safeParse(
    fixToolInput(
      toolName,
      coerceToSchema(input, json, cuttableFields(toolName)),
    ),
  );
};

/**
 * The validation error for the model. Zod v4 also runs length checks on a
 * value of the wrong type ("steps" sent as a string reports "expected string
 * to have <=8 characters"), so size issues on a path that already has a type
 * issue are dropped.
 */
export const describeInputError = (toolName: string, error: z.ZodError) => {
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
export const defineTool = <S extends z.ZodType>(definition: {
  description: string;
  inputSchema: S;
  run: (input: z.infer<S>, ctx: AgentToolContext) => Promise<ToolOutcome>;
  failureSummary: (input: z.infer<S>) => string;
  silent?: boolean;
}): AgentTool => ({
  description: definition.description,
  inputSchema: definition.inputSchema,
  silent: definition.silent,
  // `executeToolCall` validates (and repairs) the input once before either
  // function runs, so the cast does not skip a check.
  run: (input, ctx) => definition.run(input as z.infer<S>, ctx),
  failureSummary: (input) => definition.failureSummary(input as z.infer<S>),
});

/**
 * Adds a row to the reply's work log. Never throws: what it reports has
 * happened by then, and a failed step would do it a second time.
 */
export const recordActivity = async (
  ctx: Pick<
    AgentToolContext,
    "internalKey" | "messageId" | "runId" | "helperId"
  >,
  activity: NonNullable<Doc<"messages">["toolActivity"]>[number],
) => {
  try {
    await convex.mutation(api.system.appendToolActivity, {
      internalKey: ctx.internalKey,
      messageId: ctx.messageId,
      runId: ctx.runId,
      activity: ctx.helperId
        ? { ...activity, helperId: ctx.helperId }
        : activity,
    });
  } catch (error) {
    console.warn("[tools] couldn't log a tool call", error);
  }
};

export const describeError = (error: unknown) => {
  if (error instanceof ConvexError) return String(error.data);
  if (error instanceof Error) return error.message;
  return "Unknown error";
};

/** The one place that knows how Convex words a missing-path failure. */
export const isMissingPathMessage = (message: string | undefined) =>
  message?.includes("does not exist") ?? false;

/** "Read src/a.ts" for one path, "Read 3 files" for many. */
export const summarize = (verb: string, items: string[], noun = "files") =>
  items.length === 1
    ? `${verb} ${items[0]}`
    : `${verb} ${items.length} ${noun}`;

export const truncate = (text: string, max: number) =>
  text.length > max
    ? `${cutText(text, 0, max)}\n… [truncated ${text.length - max} characters]`
    : text;

/** Tool paths are project-relative: no leading slash and no `..` segment. */
const isProjectRelativePath = (path: string) =>
  !path.startsWith("/") && !path.split("/").includes("..");

export const pathSchema = z
  .string()
  .min(1)
  .refine(isProjectRelativePath, {
    message:
      'must be relative to the project root, without a leading "/" or ".."',
  })
  .describe('Path relative to the project root, e.g. "src/app/page.tsx"');

export const keyArgs = ({ internalKey, projectId }: AgentToolContext) => ({
  internalKey,
  projectId,
});

/** File reads go through the thread's branch when it has one. */
export const readArgs = (ctx: AgentToolContext) => ({
  ...keyArgs(ctx),
  branchId: ctx.branchId,
});

/** Writes carry the run so Convex can checkpoint them and reject stale runs. */
export const writeArgs = (ctx: AgentToolContext) => ({
  ...readArgs(ctx),
  run: { messageId: ctx.messageId, runId: ctx.runId },
});
