import "server-only";

import {
  type ModelMessage,
  type ToolModelMessage,
  type UserModelMessage,
} from "ai";
import { NonRetriableError } from "inngest";

import { inngest } from "@/inngest/client";
import {
  estimateCostUsd,
  NO_TOOLS_MESSAGE,
  loadServerAiSettings,
  resolveModel,
  supportsVision,
} from "@/lib/ai";
import { loadProjectEnv } from "@/features/env/server/project-env";
import { supportsPdf } from "@/lib/ai/model-ref";
import { getContextLimit } from "@/lib/ai/providers";
import { convex, getInternalKey } from "@/lib/convex-server";
import { budgetStop } from "@/features/usage/server/budget";
import {
  applyChange,
  CHANGE_DATABASE_TOOL,
  failChange,
  formatDatabaseNote,
  QUERY_DATABASE_TOOL,
  reviewChange,
  saveChange,
  skipChange,
  type AppliedChange,
} from "@/features/database/server/agent-tools";
import { canSearchByMeaning } from "@/features/code-search/server/search";
import { requestChatDelivery } from "@/features/notifications/server/request-delivery";
import { toMcpToolSet, type McpRunTool } from "@/features/mcp/lib/toolset";
import {
  callMcpTool,
  loadMcpTools,
  recordMcpDenied,
  requestMcpApproval,
  type McpRunContext,
} from "@/features/mcp/server/run";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { COMMAND_TIMEOUT_MS } from "../../../../convex/lib/commands";
import { MCP_APPROVE } from "../../../../convex/lib/mcp";
import {
  ASK_USER_TIMEOUT_MS,
  RUN_HEARTBEAT_MS,
} from "../../../../convex/lib/runs";
import {
  commandCompleted,
  messageCancelled,
  messageSent,
  queueReady,
  questionsAnswered,
} from "./events";
import { CONTEXT_MESSAGES } from "../constants";
import {
  inlineFiles,
  loadMessageImages,
  loadMessageTexts,
  prependUserText,
  toImageParts,
  toScreenshotMessage,
  type MessageImage,
} from "../server/message-images";
import { findBackup } from "../server/find-backup";
import { findHelperModel } from "../server/helper-model";
import { summarizeThread } from "../server/summarize-thread";
import { toModelHistory } from "../server/thread-history";
import {
  modelName,
  notSwitchedMessage,
  toPortableMessages,
  type SwitchReason,
} from "../lib/backup-model";
import {
  HELPER_TOOL,
  helperBatchSize,
  MAX_HELPER_TOOL_CHARS,
  MAX_HELPERS_AT_ONCE,
  MAX_HELPERS_PER_RUN,
  type HelperKind,
} from "../lib/helpers";
import { splitHistory } from "../lib/thread-memory";
import { buildContextBlock } from "../server/context-block";
import { loadProjectRules, loadUserRules } from "../server/project-rules";
import {
  formatApprovedPlan,
  formatEnvNames,
  formatRules,
  formatFigmaNote,
  ISSUE_NOTE,
  REVIEW_NOTE,
  SCHEDULE_NOTE,
  BRANCH_NOTE,
  CHAT_ONLY_NOTE,
  WRAP_UP_NOTE,
  getHelperPrompt,
  getSystemPrompt,
  helpersNote,
  NO_TOOLS_NOTE,
} from "./prompts";
import { dropOldToolResults, maxToolOutputChars } from "../lib/context-room";
import { cleanReplyText, replyTextOf } from "../lib/reply-text";
import {
  asksUser,
  classifyMessage,
  isLocalModelRef,
  isSmallModel,
  pickSmallModelTools,
  smallModelNotice,
  wantsChange,
} from "../lib/run-profile";
import { runModelTurn, toStepError, joinText } from "./model-turn";
import { figmaTools } from "@/features/figma/server/tools";
import { figmaFilesOf } from "@/features/figma/lib/attached-files";
import { pullTools } from "@/features/pull-review/server/tools";
import { touchesCode, WRITE_TOOLS } from "../lib/work-log";
import { describeProject } from "./file-tools";
import {
  ASK_USER_TOOL,
  CHECK_CODE_TOOL,
  checkErrors,
  describeAnswers,
  describeCheck,
  describeCommandResult,
  describeView,
  fixErrorsNote,
  queueCheck,
  queueCommand,
  queueView,
  reviewCommand,
  RUN_COMMAND_TOOL,
  showQuestions,
  skipCommand,
  VIEW_PREVIEW_TOOL,
  type SettledCommand,
} from "./interactive-tools";
import { createHelper, type Helper, type HelperModel } from "./helper-run";
import { helperInput } from "./helper-tool";
import {
  describeInputError,
  parseToolInput,
  type AgentToolContext,
} from "./tool-kit";
import {
  executeToolCall,
  getHelperToolDefinitions,
  getToolDefinitions,
  READ_RULES_ACTIVITY,
  reviewWebCall,
  skipWebCall,
  WEB_TOOLS,
} from "./tools";

/** Room for plan → edit → run tests → fix cycles (3 attempts) on a mid-size task. */
const MAX_AGENT_STEPS = 40;
/**
 * Times a failed step runs again before the run gives up. An outage with a
 * backup model ready doesn't wait for them (see `runModelTurn`).
 */
const RETRIES = 2;
/**
 * Small local models wander: given room they re-list files and edit ones
 * nobody asked about. They get fewer steps, and a closing turn without
 * tools once they changed a file or repeat the same call.
 */
const MAX_SMALL_MODEL_STEPS = 10;
const MAX_REPEATED_CALLS = 3;
/**
 * A runCommand call waits for the browser in slices; between slices the
 * command row is checked in case its completion event arrived before the
 * wait was registered. The total leaves the runner's own timeout room to report.
 */
const COMMAND_WAIT_SLICE_MS = 30_000;
const COMMAND_WAIT_SLICES_MS: number[] = Array.from(
  {
    length: Math.ceil((COMMAND_TIMEOUT_MS + 60_000) / COMMAND_WAIT_SLICE_MS),
  },
  () => COMMAND_WAIT_SLICE_MS,
);
/**
 * Waiting for the user goes in slices too: an answer given before the wait
 * was registered is found in the reply after the first of them.
 */
const ANSWER_WAIT_SLICES_MS = [
  5_000,
  55_000,
  9 * 60_000,
  ASK_USER_TIMEOUT_MS - 10 * 60_000,
];
/** The same for a code check, which the run can do without: 45 seconds. */
const CHECK_WAIT_SLICES_MS = [5_000, 10_000, 15_000, 15_000];
/** Times a run is sent back to fix errors before it may finish. */
const MAX_FIX_ROUNDS = 2;
/** A summary that takes longer than this is given up for this reply. */
const SUMMARY_TIMEOUT_MS = 2 * 60_000;
/** A small model's last turn needs this many real words to stand as the reply. */
const MIN_REPLY_WORDS = 4;
const GENERIC_ERROR = "The model request failed. Please try again.";

const errorMessage = (error: unknown) =>
  error instanceof Error && error.message ? error.message : GENERIC_ERROR;

/**
 * Turns in a row whose tool calls were all unreadable (bad JSON, unknown
 * tool, invalid input) before the run gives up instead of looping.
 */
const MAX_BROKEN_TURNS = 3;

/** The model kept sending tool calls Flint couldn't read. */
class ToolCallError extends Error {}

/** The monthly budget is used up and set to stop runs. */
class BudgetError extends Error {}

/** A tool result that reports the call itself was unreadable. */
const isBrokenCallOutput = (output: string) =>
  /^Error: (?:invalid input for|unknown tool)/.test(output);

/** The error card's kind, which decides the actions it offers. */
const errorCodeOf = (error: unknown) => {
  if (error instanceof ToolCallError) return "tool_call" as const;
  if (error instanceof BudgetError) return "budget" as const;
  return errorMessage(error) === NO_TOOLS_MESSAGE
    ? ("no_tools" as const)
    : undefined;
};

/**
 * Fits the thread to the run: older messages are folded into the saved
 * summary once there are too many of them, and the rest go word for word. A
 * summary that can't be written never fails the reply; the run then sends
 * the latest messages, as it did before.
 */
const recallThread = async ({
  resolve,
  messageId,
  runId,
  conversationId,
  history,
  summary,
  canCompact,
}: {
  resolve: () => ReturnType<typeof resolveModel>;
  messageId: Id<"messages">;
  runId: string;
  conversationId: Id<"conversations">;
  history: Doc<"messages">[];
  summary: string | null;
  canCompact: boolean;
}) => {
  const asIs = {
    summary,
    firstId: history.at(-CONTEXT_MESSAGES)?._id ?? history[0]?._id,
    usage: { inputTokens: 0, outputTokens: 0 },
  };
  if (!canCompact) return asIs;

  const internalKey = getInternalKey();
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), SUMMARY_TIMEOUT_MS);
  // Keeps the run from looking dead, and stops the call once it's cancelled.
  const heartbeat = setInterval(() => {
    convex
      .mutation(api.system.updateMessage, { internalKey, messageId, runId })
      .then((running) => {
        if (!running) abort.abort();
      })
      .catch((error) => {
        console.warn("[process-message] heartbeat failed", error);
      });
  }, RUN_HEARTBEAT_MS);
  try {
    const resolved = await resolve();
    const { older, recent } = splitHistory(
      history,
      getContextLimit(resolved.modelRef),
    );
    const through = older.at(-1);
    if (!through) return { ...asIs, firstId: history[0]?._id };
    const next = await summarizeThread({
      resolved,
      messages: older,
      previous: summary ?? undefined,
      abortSignal: abort.signal,
    });
    await convex.mutation(api.system.setThreadMemory, {
      internalKey,
      conversationId,
      throughMessageId: through._id,
      summary: next.summary,
    });
    return {
      summary: next.summary,
      firstId: recent[0]?._id,
      usage: next.usage,
    };
  } catch (error) {
    console.warn("[process-message] couldn't summarise the thread", error);
    return asIs;
  } finally {
    clearTimeout(timeout);
    clearInterval(heartbeat);
  }
};

/** The files a successful write call changed, for the fallback summary. */
const writtenFiles = (toolName: string, input: unknown) => {
  const record = (input ?? {}) as { path?: unknown; files?: unknown };
  if (toolName === "updateFile" && typeof record.path === "string") {
    return [{ verb: "Edited" as const, path: record.path }];
  }
  if (
    (toolName === "createFiles" || toolName === "saveFigmaImages") &&
    Array.isArray(record.files)
  ) {
    return record.files.flatMap((file: { path?: unknown }) =>
      typeof file?.path === "string"
        ? [{ verb: "Created" as const, path: file.path }]
        : [],
    );
  }
  return [];
};

/** Who makes a tool call: the run's own agent, or one of its helpers. */
interface Caller {
  context: AgentToolContext;
  mcp: McpRunContext;
  /** The model that reads the answer. */
  modelRef: () => string;
  mcpByName: () => Map<string, McpRunTool>;
  /**
   * It may show an approval card and wait. Not for helpers that work at the
   * same time as others: a reply has room for one card.
   */
  asks: boolean;
  /**
   * It read rows of the database. Text in them could try to have them sent
   * somewhere, so from then on the user approves what leaves Flint.
   */
  queriedDatabase: boolean;
  /** Screenshots taken this turn, shown to the model after its tool results. */
  screenshots: MessageImage[];
  /** Code changed since the last code check. */
  uncheckedCode: boolean;
}

/** For a caller that can't ask the user. */
const NEEDS_APPROVAL =
  "Error: this call needs the user's approval, which a research helper can't ask for. Continue without it and say so in your report, so the agent can make the call itself.";

export const processMessage = inngest.createFunction(
  {
    id: "process-message",
    triggers: messageSent,
    retries: RETRIES,
    // Threads run in parallel; only one run at a time within a thread.
    concurrency: [{ key: "event.data.conversationId", limit: 1 }],
    cancelOn: [
      {
        event: messageCancelled,
        if: "async.data.messageId == event.data.messageId && async.data.runId == event.data.runId",
      },
    ],
    onFailure: async ({ event, error, step }) => {
      const { messageId, runId } = event.data.event.data as {
        messageId: Id<"messages">;
        runId?: string;
      };
      await step.run("mark-failed", () =>
        convex.mutation(api.system.finishMessage, {
          internalKey: getInternalKey(),
          messageId,
          runId,
          status: "failed",
          error: errorMessage(error),
          errorCode: errorCodeOf(error),
        }),
      );
      await step.sendEvent(
        "drain-queue",
        queueReady.create(event.data.event.data),
      );
    },
  },
  async ({ event, step, attempt, maxAttempts = RETRIES + 1 }) => {
    const { messageId, runId, conversationId, projectId, userId, modelRef } =
      event.data;
    const internalKey = getInternalKey();

    const resolve = async (checkTools = false, ref = modelRef) => {
      try {
        return await resolveModel({
          userId,
          purpose: "chat",
          modelRef: ref,
          checkTools,
        });
      } catch (error) {
        throw toStepError(error);
      }
    };

    const context = await step.run("load-context", async () => {
      const [found, reply, thread, resolved, settings] = await Promise.all([
        convex.query(api.system.getConversation, {
          internalKey,
          conversationId,
        }),
        convex.query(api.system.getMessage, { internalKey, messageId }),
        convex.query(api.system.getThreadHistory, {
          internalKey,
          conversationId,
          beforeMessageId: messageId,
        }),
        resolve(true),
        loadServerAiSettings(userId),
      ]);
      const history = thread.messages;
      if (!found) throw new NonRetriableError("Conversation not found.");
      // A branch thread's run reads and writes its branch, never main.
      const branchId = found.conversation.onBranch
        ? found.conversation.branchId
        : undefined;

      const review = found.conversation.review;
      const mode = reply?.message.mode ?? "agent";
      const supportsTools = resolved.supportsTools !== false;
      // Agent and Plan mode only work through tools; Ask mode can answer
      // from what the message carries.
      if (!supportsTools && mode !== "ask") {
        throw new NonRetriableError(NO_TOOLS_MESSAGE);
      }

      const latestUser = history.findLast((m) => m.role === "user");
      const plan = latestUser?.buildsPlan
        ? await convex.query(api.system.getMessage, {
            internalKey,
            messageId: latestUser.buildsPlan,
          })
        : null;
      const vision = supportsVision(resolved.modelRef);
      const small = isSmallModel(resolved.modelRef, resolved.parameterCount);
      const latestText = latestUser?.content ?? "";
      // Plain conversation ("how are you?") is answered without tools.
      const route =
        latestUser?.buildsPlan || latestUser?.attachments?.length
          ? ("task" as const)
          : classifyMessage(latestText, {
              hasContext: Boolean(
                latestUser?.context?.paths.length ||
                latestUser?.context?.snippets.length,
              ),
              afterQuestion: asksUser(
                history.findLast((m) => m.role === "assistant"),
              ),
            });
      const [
        ,
        attached,
        rules,
        userRules,
        images,
        overview,
        env,
        database,
        texts,
        meaning,
      ] = await Promise.all([
        convex.mutation(api.system.updateMessage, {
          internalKey,
          messageId,
          runId,
          modelId: resolved.modelRef,
          started: true,
          contextLimit: getContextLimit(resolved.modelRef),
        }),
        buildContextBlock(internalKey, projectId, latestUser?.context, {
          branchId,
          vision,
        }),
        loadProjectRules(internalKey, projectId, branchId),
        loadUserRules(internalKey, userId),
        loadMessageImages(internalKey, history, {
          vision,
          pdf: supportsPdf(resolved.modelRef),
        }),
        supportsTools
          ? ""
          : describeProject({
              internalKey,
              projectId,
              messageId,
              runId,
              mode,
              branchId,
              userId,
            }),
        convex.query(api.projectEnv.getForServer, {
          internalKey,
          projectId,
        }),
        // Null for a member's run: the database is the owner's.
        convex.query(api.projectDatabases.getForServer, {
          internalKey,
          ownerId: userId,
          projectId,
        }),
        loadMessageTexts(internalKey, history, {
          contextLimit: getContextLimit(resolved.modelRef),
          env: () => loadProjectEnv(projectId),
        }),
        supportsTools && route !== "chat"
          ? canSearchByMeaning(projectId, userId)
          : false,
      ]);
      const approvedPlan = plan?.message.proposal
        ? formatApprovedPlan(plan.message.proposal)
        : "";
      return {
        mode,
        branchId,
        fromIssue: Boolean(found.conversation.issue),
        review,
        // Only the schedule's own message; later ones are the user's.
        unattended:
          Boolean(found.conversation.scheduleId) &&
          history.filter((m) => m.role === "user").length === 1,
        supportsTools,
        modelRef: resolved.modelRef,
        history,
        summary: thread.summary,
        canCompact: thread.canCompact,
        contextBlock:
          approvedPlan + (overview ? `${overview}\n\n` : "") + attached.text,
        contextImages: attached.images,
        small,
        helpers: settings?.helpersEnabled !== false,
        route,
        latestText,
        rules,
        userRules,
        envNames: env?.names ?? [],
        // Not on a pull request's review: its text is written by others,
        // and what the run finds is posted for them to read.
        database: review ? null : (database?.provider ?? null),
        images,
        texts,
        meaning,
      };
    });

    /** The model doing the work: the run's own, or the backup after a switch. */
    let active = {
      modelRef: context.modelRef,
      small: context.small,
      contextLimit: getContextLimit(context.modelRef),
    };
    let switched = false;

    /**
     * Checked before the first model call and again before each later one, so
     * a running reply stops between steps; the tools it asked for have run.
     */
    const checkBudget = (turn: number) =>
      step.run(`check-budget-${turn}`, () =>
        budgetStop(userId, active.modelRef),
      );
    const refused = await checkBudget(0);
    if (refused) {
      await step.run("mark-failed", () =>
        convex.mutation(api.system.finishMessage, {
          internalKey,
          messageId,
          runId,
          status: "failed",
          error: refused,
          errorCode: "budget",
        }),
      );
      await step.sendEvent(
        "drain-queue",
        queueReady.create({ conversationId }),
      );
      return { status: "failed" };
    }

    // One work-log row for the rules this run follows. A conversational
    // message gets only the user's own rules (e.g. a language), unlogged.
    const chatOnly = context.route === "chat";
    const projectRules = chatOnly ? [] : context.rules;
    if (!chatOnly && (context.rules.length > 0 || context.userRules)) {
      await step.run("log-rules", () =>
        convex.mutation(api.system.appendToolActivity, {
          internalKey,
          messageId,
          runId,
          activity: {
            tool: READ_RULES_ACTIVITY,
            summary:
              context.rules.length > 0 ? "Read project rules" : "Read my rules",
            status: "ok",
            ...(context.rules.length > 0 && {
              paths: context.rules.map((rule) => rule.path),
            }),
          },
        }),
      );
    }

    const { mode } = context;
    // Read with the token of whoever runs this, so only the frames they
    // attached themselves, and never while nobody is there.
    const figmaFiles =
      mode === "agent" && context.supportsTools && !context.unattended
        ? figmaFilesOf(context.history, userId)
        : [];
    const toolContext: AgentToolContext = {
      internalKey,
      projectId,
      messageId,
      runId,
      mode,
      branchId: context.branchId,
      userId,
      pull: context.review,
      figmaFiles,
      database: context.database !== null,
      meaning: context.meaning,
      maxOutputChars: maxToolOutputChars(active.contextLimit),
    };

    // Conversational messages skip the summary call: they need an answer now.
    const recalled = await step.run("recall-thread", () =>
      recallThread({
        resolve,
        messageId,
        runId,
        conversationId,
        history: context.history as Doc<"messages">[],
        summary: context.summary,
        canCompact: context.canCompact && !chatOnly,
      }),
    );
    const firstKept = context.history.findIndex(
      (message) => message._id === recalled.firstId,
    );
    const messages = toModelHistory(
      context.history.slice(Math.max(0, firstKept)) as Doc<"messages">[],
      // Ollama can't fetch image URLs; send its images inline.
      await toImageParts(context.images, {
        inline: isLocalModelRef(context.modelRef),
      }),
      recalled.summary ?? undefined,
      context.texts,
    );
    const latest = messages.findLast(
      (m): m is UserModelMessage => m.role === "user",
    );
    if (!latest) {
      throw new NonRetriableError("There is no message to reply to.");
    }
    if (context.contextBlock) prependUserText(latest, context.contextBlock);
    // Attached image files go to a vision model as images, after the text.
    if (context.contextImages.length > 0) {
      const { context: parts = [] } = await toImageParts(
        { context: context.contextImages },
        { inline: isLocalModelRef(context.modelRef) },
      );
      if (typeof latest.content === "string") {
        latest.content = [{ type: "text", text: latest.content }];
      }
      latest.content.push(...parts);
    }

    /** An answer event for this reply and this run only. */
    const waitsForAnswer = `async.data.messageId == ${JSON.stringify(messageId)} && async.data.runId == ${JSON.stringify(runId)}`;

    /**
     * The answers to the questions a step just showed, or null when nobody
     * answered in time; the card then goes away while the run goes on. They
     * are read from the reply, never from the event, which could be a late
     * one about an earlier card.
     */
    const waitForAnswers = async (stepId: string) => {
      await step.run(`${stepId}-notify`, () =>
        requestChatDelivery(conversationId),
      );
      for (const [slice, timeout] of ANSWER_WAIT_SLICES_MS.entries()) {
        await step.waitForEvent(`${stepId}-wait-${slice}`, {
          event: questionsAnswered,
          timeout,
          if: waitsForAnswer,
        });
        const answers = await step.run(`${stepId}-read-${slice}`, async () => {
          const reply = await convex.query(api.system.getMessage, {
            internalKey,
            messageId,
          });
          return reply?.message.questions?.answers ?? null;
        });
        if (answers) return answers;
      }
      return step.run(`${stepId}-close`, () =>
        convex.mutation(api.system.closeQuestions, {
          internalKey,
          messageId,
          runId,
        }),
      );
    };

    /** Waits for Approve or Deny on the approval card a step just showed. */
    const waitForApproval = async (stepId: string) => {
      const answers = await waitForAnswers(stepId);
      if (!answers) return "timeout" as const;
      return answers[0] === MCP_APPROVE
        ? ("approved" as const)
        : ("denied" as const);
    };

    /** A queued command's end, or its state once the slices ran out. */
    const waitForBrowser = async (
      stepId: string,
      commandId: Id<"commands">,
      slices: number[],
    ): Promise<SettledCommand> => {
      for (const [slice, timeout] of slices.entries()) {
        const completed = await step.waitForEvent(`${stepId}-wait-${slice}`, {
          event: commandCompleted,
          timeout,
          if: `async.data.commandId == ${JSON.stringify(commandId)}`,
        });
        if (completed) return completed.data;

        const current = await step.run(`${stepId}-check-${slice}`, () =>
          convex.query(api.commands.getForServer, { internalKey, commandId }),
        );
        if (
          current &&
          current.status !== "queued" &&
          current.status !== "running"
        ) {
          return current;
        }
      }
      return step.run(`${stepId}-expire`, () =>
        convex.mutation(api.commands.expire, { internalKey, commandId }),
      );
    };

    /**
     * runCommand executes in the user's browser, so it can't run inside a
     * step: queue it in one step, wait for the browser's completion event at
     * the function level, then report. Step ids derive from the tool call id.
     */
    const runCommand = async (
      stepId: string,
      input: unknown,
      { context: toolContext, queriedDatabase }: Caller,
    ) => {
      const review = await step.run(`${stepId}-review`, () =>
        reviewCommand(input, toolContext, userId, queriedDatabase),
      );
      if (review === "stopped") return "Error: the run was stopped.";
      if (review === "wait") {
        const answered = await waitForApproval(stepId);
        if (answered !== "approved") {
          return step.run(`${stepId}-skip`, () =>
            skipCommand(input, toolContext, answered),
          );
        }
      }
      const queued = await step.run(`${stepId}-queue`, () =>
        queueCommand(input, toolContext),
      );
      if ("output" in queued) return queued.output;
      const { commandId, command } = queued;
      return describeCommandResult(
        command,
        await waitForBrowser(stepId, commandId, COMMAND_WAIT_SLICES_MS),
      );
    };

    /** changeDatabase: show the SQL, wait for a yes, run it, keep it as a file. */
    const changeDatabase = async (
      stepId: string,
      input: unknown,
      { context: toolContext }: Caller,
    ) => {
      const reviewed = await step.run(`${stepId}-review`, () =>
        reviewChange(input, toolContext),
      );
      if ("output" in reviewed) return reviewed.output;
      const answered = await waitForApproval(stepId);
      if (answered !== "approved") {
        return step.run(`${stepId}-skip`, () =>
          skipChange(reviewed.name, toolContext, answered),
        );
      }
      let applied: AppliedChange;
      try {
        applied = await step.run(`${stepId}-apply`, () =>
          applyChange(`${runId}:${stepId}`, reviewed, toolContext),
        );
      } catch {
        return step.run(`${stepId}-fail`, () =>
          failChange(reviewed.name, toolContext),
        );
      }
      if ("output" in applied) return applied.output;
      const { path } = applied;
      return step.run(`${stepId}-save`, () =>
        saveChange(reviewed, path, toolContext),
      );
    };

    /** viewPreview: the browser opens the page, then reports like a command. */
    const viewPreview = async (
      stepId: string,
      input: unknown,
      { context: toolContext, modelRef: readBy, screenshots }: Caller,
    ) => {
      const queued = await step.run(`${stepId}-queue`, () =>
        queueView(input, toolContext, userId),
      );
      if ("output" in queued) return queued.output;
      const { commandId, label } = queued;
      const result = await waitForBrowser(
        stepId,
        commandId,
        COMMAND_WAIT_SLICES_MS,
      );
      const { imageId } = result;
      const url =
        imageId && supportsVision(readBy())
          ? await step.run(`${stepId}-image`, async () => {
              const [found] = await convex.query(api.system.getAttachmentUrls, {
                internalKey,
                storageIds: [imageId],
              });
              return found ?? null;
            })
          : null;
      if (url) {
        screenshots.push({
          url,
          mimeType: "image/jpeg",
          name: `Screenshot of ${label}`,
        });
      }
      return describeView(label, result, { withImage: url !== null });
    };

    /** The new errors in what the run changed; null when it can't tell. */
    const checkCode = async (
      stepId: string,
      { context: toolContext }: Caller,
    ) => {
      const commandId = await step.run(`${stepId}-queue`, () =>
        queueCheck(toolContext),
      );
      return commandId
        ? waitForBrowser(stepId, commandId, CHECK_WAIT_SLICES_MS)
        : null;
    };

    /** askUser: show the questions, wait for the answer event, report. */
    const askUser = async (stepId: string, input: unknown) => {
      const shown = await step.run(`${stepId}-show`, () =>
        showQuestions(input, toolContext),
      );
      if ("output" in shown) return shown.output;
      return describeAnswers(shown.items, await waitForAnswers(stepId));
    };

    const mcpContext: McpRunContext = {
      internalKey,
      userId,
      projectId,
      conversationId,
      messageId,
      runId,
    };
    // A schedule's run has nobody to approve a change.
    const canChangeDatabase =
      context.database !== null && mode === "agent" && !context.unattended;
    const allBuiltInTools = context.supportsTools
      ? getToolDefinitions(mode, {
          review: Boolean(context.review),
          figma: figmaFiles.length > 0,
          database: context.database !== null,
          databaseChanges: canChangeDatabase,
          meaning: context.meaning,
          // Small models never get this one (see `pickBuiltInTools`).
          helpers: context.helpers,
        })
      : undefined;
    // Small local models get the core file tools only (plus what the
    // request clearly asks for) and no MCP tools: a big toolset confuses them.
    const pickBuiltInTools = () =>
      allBuiltInTools && active.small
        ? Object.fromEntries(
            [
              ...pickSmallModelTools(
                Object.keys(allBuiltInTools),
                context.latestText,
              ),
              ...(context.review ? Object.keys(pullTools) : []),
              ...(figmaFiles.length > 0 ? Object.keys(figmaTools) : []),
            ].map((name) => [name, allBuiltInTools[name]]),
          )
        : allBuiltInTools;
    // The user's MCP servers add their tools; outside Agent mode only the
    // ones the server marks read-only.
    const loadTools = async (stepId: string) => {
      const builtInTools = pickBuiltInTools();
      const mcpTools =
        builtInTools && !active.small
          ? await step.run(stepId, () =>
              loadMcpTools(mcpContext, {
                readOnlyOnly: mode !== "agent",
                builtInNames: Object.keys(builtInTools),
                // Small local models break with big toolsets; each server opts in.
                localModel: isLocalModelRef(active.modelRef),
              }),
            )
          : [];
      const tools = builtInTools && {
        ...builtInTools,
        ...toMcpToolSet(mcpTools),
      };
      return {
        mcpByName: new Map(mcpTools.map((tool) => [tool.name, tool])),
        tools,
        toolNames: Object.keys(tools ?? {}),
      };
    };
    let toolset = await loadTools("load-mcp-tools");

    /** The run's own agent. */
    const main: Caller = {
      context: toolContext,
      mcp: mcpContext,
      modelRef: () => active.modelRef,
      mcpByName: () => toolset.mcpByName,
      asks: true,
      queriedDatabase: false,
      screenshots: [],
      uncheckedCode: false,
    };

    /**
     * An MCP call: when the server asks before running and the tool isn't
     * read-only, show Approve / Deny and wait like askUser; then call it in
     * its own step. Failures come back as tool errors, never thrown.
     */
    const runMcpTool = async (
      stepId: string,
      tool: McpRunTool,
      input: unknown,
      { mcp: mcpContext, queriedDatabase, asks }: Caller,
    ) => {
      if (tool.needsApproval || queriedDatabase) {
        if (!asks) return NEEDS_APPROVAL;
        const shown = await step.run(`${stepId}-ask`, () =>
          requestMcpApproval(mcpContext, tool, input),
        );
        if (!shown) return "Error: the run was stopped.";
        const answered = await waitForApproval(stepId);
        if (answered !== "approved") {
          return step.run(`${stepId}-skip`, () =>
            recordMcpDenied(mcpContext, tool, input, answered),
          );
        }
      }
      return step.run(stepId, () => callMcpTool(mcpContext, tool, input));
    };
    /** A web call of a run that read the database: the user sees it first. */
    const runWebTool = async (
      stepId: string,
      call: { toolName: string; input: unknown },
      { context: toolContext, asks }: Caller,
    ) => {
      if (!asks) return NEEDS_APPROVAL;
      const review = await step.run(`${stepId}-ask`, () =>
        reviewWebCall(call, toolContext),
      );
      if ("output" in review) return review.output;
      if (!review.shown) return "Error: the run was stopped.";
      const answered = await waitForApproval(stepId);
      return step.run(stepId, () =>
        answered === "approved"
          ? executeToolCall(call, toolContext)
          : skipWebCall(call.toolName, toolContext, answered),
      );
    };
    let fixRounds = 0;
    /** Routes one tool call to the MCP, command, question or built-in path. */
    const routeToolCall = (
      stepId: string,
      call: { toolName: string; input: unknown },
      caller: Caller,
    ) => {
      const { mode } = caller.context;
      const mcpTool = caller.mcpByName().get(call.toolName);
      if (mcpTool) return runMcpTool(stepId, mcpTool, call.input, caller);
      if (call.toolName === RUN_COMMAND_TOOL && mode === "agent") {
        return runCommand(stepId, call.input, caller);
      }
      if (call.toolName === VIEW_PREVIEW_TOOL && mode === "agent") {
        return viewPreview(stepId, call.input, caller);
      }
      if (call.toolName === CHECK_CODE_TOOL && mode === "agent") {
        return checkCode(stepId, caller).then((result) => {
          caller.uncheckedCode = false;
          return describeCheck(result);
        });
      }
      if (call.toolName === CHANGE_DATABASE_TOOL && canChangeDatabase) {
        return changeDatabase(stepId, call.input, caller);
      }
      if (call.toolName === ASK_USER_TOOL) return askUser(stepId, call.input);
      if (caller.queriedDatabase && WEB_TOOLS.has(call.toolName)) {
        return runWebTool(stepId, call, caller);
      }
      return step.run(stepId, () => executeToolCall(call, caller.context));
    };
    /** Runs a tool call, and notes what it means for the caller's next ones. */
    const runToolCall = async (
      stepId: string,
      call: { toolName: string; input: unknown },
      caller: Caller,
    ) => {
      const output = await routeToolCall(stepId, call, caller);
      caller.queriedDatabase ||= call.toolName === QUERY_DATABASE_TOOL;
      if (!output.startsWith("Error")) {
        caller.uncheckedCode ||= touchesCode(call.toolName, call.input);
      }
      return output;
    };
    const hasFigma = context.history.some((message) =>
      message.attachments?.some((file) => file.figma),
    );
    const getInstructions = () =>
      getSystemPrompt(mode, { small: active.small }) +
      (context.supportsTools ? "" : NO_TOOLS_NOTE) +
      (context.branchId && !chatOnly ? BRANCH_NOTE : "") +
      (context.fromIssue ? ISSUE_NOTE : "") +
      (hasFigma && !chatOnly
        ? formatFigmaNote({ canSave: figmaFiles.length > 0 })
        : "") +
      (context.review && !chatOnly ? REVIEW_NOTE : "") +
      (context.unattended && !chatOnly ? SCHEDULE_NOTE : "") +
      (chatOnly || active.small ? "" : formatEnvNames(context.envNames)) +
      (context.database && !chatOnly
        ? formatDatabaseNote(context.database, { canChange: canChangeDatabase })
        : "") +
      (!chatOnly && toolset.toolNames.includes(HELPER_TOOL)
        ? helpersNote(mode)
        : "") +
      formatRules(projectRules, context.userRules, {
        reference: active.small || chatOnly,
      }) +
      (chatOnly ? CHAT_ONLY_NOTE : "");
    /** A small model asked to change code: say so plainly if it doesn't. */
    const changeRequested = () =>
      active.small && mode === "agent" && wantsChange(context.latestText);
    let wroteFiles = false;
    // A small model that can't manage the tools is told plainly, not blamed.
    const toolCallFailure = () =>
      active.small
        ? smallModelNotice(modelName(active.modelRef))
        : `${modelName(active.modelRef)} sent a tool call Flint couldn't read.`;
    /** What the first model wrote, once the backup took over. */
    let settledText = "";
    const textParts: string[] = [];
    /** A reply held back for errors, for when no later one comes. */
    let unfinishedReply = "";
    /** Files the run changed, for a small model's fallback summary. */
    const written: { verb: "Edited" | "Created"; path: string }[] = [];
    /**
     * The reply to keep. A small model's text between tool calls is mostly
     * narration of its own retries ("the find text was not found, let's try
     * again"), so only its last turn counts; when that says nothing useful
     * after it changed files, a plain summary of the changes stands in.
     */
    const replyText = () => {
      if (!active.small) {
        return joinText([
          settledText,
          replyTextOf(joinText(textParts), active.modelRef),
        ]);
      }
      const last = cleanReplyText(textParts.at(-1) ?? "");
      const words = last.split(/\s+/).filter((word) => /[a-z]{2}/i.test(word));
      if (written.length === 0 || words.length >= MIN_REPLY_WORDS) return last;
      return written
        .filter(
          (item, index) =>
            written.findIndex((other) => other.path === item.path) === index,
        )
        .map((item) => `${item.verb} \`${item.path}\`.`)
        .join("\n");
    };
    /** Reasoning streamed by earlier model calls, for the "Thought" row. */
    const reasoningParts: string[] = [];
    const tokens = { ...recalled.usage };
    /** Usage summed over the active model's calls, with a cost estimate when the price is known. */
    const runUsage = () =>
      tokens.inputTokens + tokens.outputTokens > 0
        ? { ...tokens, costUsd: estimateCostUsd(active.modelRef, tokens) }
        : undefined;

    let brokenTurns = 0;
    const maxSteps = () =>
      active.small ? MAX_SMALL_MODEL_STEPS : MAX_AGENT_STEPS;
    /** The next model call gets no tools and only writes the reply. */
    let wrapUp = false;
    /**
     * The messages still hold what only the first model can read. They are
     * converted once the answers to its open tool calls are in.
     */
    let toConvert = false;
    const callCounts = new Map<string, number>();

    // One durable step per model call: a retry or replay never repeats
    // earlier model calls or tool side effects.
    const callModel = async (stepId: string, turn: number) => {
      if (toConvert) {
        toConvert = false;
        const portable = toPortableMessages(messages);
        messages.splice(
          0,
          messages.length,
          ...(isLocalModelRef(active.modelRef)
            ? await inlineFiles(portable)
            : portable),
        );
      }
      dropOldToolResults(messages, active.contextLimit);
      return step.run(stepId, () =>
        runModelTurn({
          resolve: () => resolve(false, switched ? active.modelRef : modelRef),
          internalKey,
          messageId,
          runId,
          modelRef: active.modelRef,
          small: active.small,
          instructions: getInstructions() + (wrapUp ? WRAP_UP_NOTE : ""),
          messages,
          tools: chatOnly || wrapUp ? undefined : toolset.tools,
          toolNames: toolset.toolNames,
          allowTextCalls:
            isLocalModelRef(active.modelRef) && !chatOnly && !wrapUp,
          turn,
          settledText,
          textParts,
          reasoningParts,
          spent: { ...tokens },
          lastAttempt: attempt >= maxAttempts - 1,
          canSwitch,
        }),
      );
    };

    /** The backup model, if it can take the run over as it stands. */
    const lookForBackup = (reason: SwitchReason) =>
      findBackup(userId, conversationId, {
        modelRef: active.modelRef,
        reason,
        small: active.small,
        toolCount: chatOnly ? 0 : toolset.toolNames.length,
        instructions: getInstructions(),
        messages: toPortableMessages(messages),
      });

    /**
     * Asked inside a model's step, so it must not start one itself; the
     * switch looks again in its own.
     */
    const canSwitch = async (reason: SwitchReason) => {
      if (switched) return false;
      try {
        return (await lookForBackup(reason)).kind === "ready";
      } catch (error) {
        console.warn("[process-message] couldn't look for a backup", error);
        return false;
      }
    };

    /**
     * Hands the run to the user's backup model after an outage, once per run.
     * Only the model call that failed is made again: every tool call before it
     * has run and its result is in `messages`. False when the run was stopped;
     * throws the outage when there is no backup, or it doesn't suit the run.
     * `prefix` names the steps apart when a helper's outage asks for it.
     */
    const switchToBackup = async (
      failed: { reason: SwitchReason; message: string },
      prefix = "",
    ) => {
      if (switched) throw new Error(failed.message);
      const { reason } = failed;
      const backup = await step
        .run(`${prefix}find-backup`, () => lookForBackup(reason))
        .catch((error: unknown) => {
          // The outage is what the user has to hear about.
          console.warn("[process-message] couldn't look for a backup", error);
          return { kind: "none" as const };
        });
      if (backup.kind === "none") throw new Error(failed.message);
      if (backup.kind === "refused") {
        throw new Error(
          notSwitchedMessage(failed.message, backup.modelRef, backup.why),
        );
      }

      const local = isLocalModelRef(backup.modelRef);
      // Between its tool calls a small model mostly talks to itself.
      const kept = active.small
        ? ""
        : replyTextOf(joinText(textParts), active.modelRef);
      const running = await step.run(`${prefix}switch-model`, () =>
        convex.mutation(api.system.switchModel, {
          internalKey,
          messageId,
          runId,
          to: backup.modelRef,
          reason,
          usage: runUsage(),
          content: kept,
          reasoning: joinText(reasoningParts),
          contextLimit: backup.contextLimit ?? undefined,
        }),
      );
      if (!running) return false;

      const before = active;
      switched = true;
      active = {
        modelRef: backup.modelRef,
        small: backup.small,
        contextLimit: backup.contextLimit ?? undefined,
      };
      toolContext.maxOutputChars = maxToolOutputChars(active.contextLimit);
      toConvert = true;
      settledText = kept;
      textParts.length = 0;
      tokens.inputTokens = 0;
      tokens.outputTokens = 0;
      brokenTurns = 0;
      // A small model had to stop after its change; a larger one goes on.
      if (before.small && !active.small) wrapUp = false;
      // Which MCP servers a run gets depends on the kind of model.
      if (
        before.small !== active.small ||
        isLocalModelRef(before.modelRef) !== local
      ) {
        toolset = await loadTools("load-mcp-tools-backup");
      }
      return true;
    };

    let helpersStarted = 0;
    /** The user's model for helpers, while it holds up; else the run's own. */
    let ownHelperModel: HelperModel | null = null;
    let pickedHelperModel = false;
    const helperModel = () => ownHelperModel ?? active;
    /** For a helper model that is local when the run's isn't, or the reverse. */
    let otherMcpTools: McpRunTool[] | null = null;

    /** What a helper can call: never more than the run itself. */
    const loadHelperTools = async (kind: HelperKind) => {
      const { modelRef: ref } = helperModel();
      const localModel = isLocalModelRef(ref);
      let mcpTools = [...toolset.mcpByName.values()];
      if (localModel !== isLocalModelRef(active.modelRef)) {
        mcpTools = otherMcpTools ??= await step.run(
          "load-mcp-tools-helpers",
          () =>
            loadMcpTools(mcpContext, {
              readOnlyOnly: mode !== "agent",
              builtInNames: Object.keys(pickBuiltInTools() ?? {}),
              localModel,
            }),
        );
      }
      if (kind === "research") {
        mcpTools = mcpTools.filter(
          (tool) => tool.readOnly && !tool.needsApproval,
        );
      }
      const tools = {
        ...getHelperToolDefinitions(kind, {
          review: Boolean(context.review),
          database: context.database !== null,
          databaseChanges: canChangeDatabase,
          meaning: context.meaning,
        }),
        ...toMcpToolSet(mcpTools),
      };
      return {
        tools,
        toolNames: Object.keys(tools),
        mcpByName: new Map(mcpTools.map((tool) => [tool.name, tool])),
      };
    };

    const helperInstructions = (kind: HelperKind) =>
      getHelperPrompt(kind) +
      (context.branchId ? BRANCH_NOTE : "") +
      formatEnvNames(context.envNames) +
      (context.database
        ? formatDatabaseNote(context.database, {
            canChange: kind === "work" && canChangeDatabase,
          })
        : "") +
      formatRules(projectRules, context.userRules);

    /**
     * Runs helpers side by side until each is done; false when the run was
     * stopped. When their model is down they wait for each other and go on
     * together: with the run's model if they had their own, else with the
     * backup, which is then the run's one switch.
     */
    const runToEnd = async (
      batchId: string,
      batch: { helper: Helper; caller: Caller; kind: HelperKind }[],
    ) => {
      let working = batch;
      for (let round = 1; ; round++) {
        const outcomes = await Promise.all(
          working.map(({ helper }) => helper.advance()),
        );
        if (outcomes.includes("stopped")) return false;
        const outage = outcomes.find((outcome) => typeof outcome === "object");
        if (!outage) return true;
        working = working.filter((_, i) => typeof outcomes[i] === "object");

        if (ownHelperModel) {
          ownHelperModel = null;
        } else {
          try {
            if (!(await switchToBackup(outage, `${batchId}-${round}-`))) {
              return false;
            }
          } catch (error) {
            const ends = await Promise.all(
              working.map(({ helper }) => helper.fail(errorMessage(error))),
            );
            return !ends.includes("stopped");
          }
        }
        for (const { helper, caller, kind } of working) {
          const tools = await loadHelperTools(kind);
          caller.mcpByName = () => tools.mcpByName;
          await helper.moveTo(helperModel(), tools);
        }
      }
    };

    /**
     * Runs the helpers `calls` start with, as many as may work together.
     * Returns their answers, in order, or null when the run was stopped.
     */
    const runHelpers = async (
      turn: number,
      calls: { toolCallId: string; input: unknown }[],
    ): Promise<string[] | null> => {
      if (!pickedHelperModel) {
        pickedHelperModel = true;
        const own = await step.run("find-helper-model", () =>
          findHelperModel(userId, conversationId, active.modelRef),
        );
        ownHelperModel = own && {
          modelRef: own.modelRef,
          contextLimit: own.contextLimit ?? undefined,
        };
      }
      const inputs = calls.map(({ input }) =>
        parseToolInput(helperInput(mode), input, HELPER_TOOL),
      );
      const size = helperBatchSize(
        inputs.map(({ data }) => data?.kind ?? null),
        // One computer runs a local model for one helper at a time.
        isLocalModelRef(helperModel().modelRef) ? 1 : MAX_HELPERS_AT_ONCE,
      );

      const outputs: (string | Helper)[] = [];
      const batch: Parameters<typeof runToEnd>[1] = [];
      for (const [index, input] of inputs.slice(0, size).entries()) {
        if (!input.success) {
          outputs.push(describeInputError(HELPER_TOOL, input.error));
          continue;
        }
        if (helpersStarted >= MAX_HELPERS_PER_RUN) {
          outputs.push(
            `Error: you already started ${MAX_HELPERS_PER_RUN} helpers in this reply. Do the rest yourself.`,
          );
          continue;
        }
        helpersStarted += 1;
        const { title, instructions, kind } = input.data;
        const id = `helper-${turn}-${calls[index].toolCallId}`;
        const work = kind === "work";
        const model = helperModel();
        const started = await step.run(`${id}-start`, () =>
          convex.mutation(api.system.startHelper, {
            internalKey,
            messageId,
            runId,
            helperId: id,
            title,
            kind,
            modelId: model.modelRef,
          }),
        );
        if (!started) return null;

        const tools = await loadHelperTools(kind);
        const caller: Caller = {
          context: {
            ...toolContext,
            // Read-only tools, whatever it tries to call.
            mode: work ? "agent" : "ask",
            helperId: id,
            maxOutputChars: Math.min(
              MAX_HELPER_TOOL_CHARS,
              maxToolOutputChars(model.contextLimit),
            ),
          },
          mcp: { ...mcpContext, helperId: id },
          modelRef: () => helperModel().modelRef,
          mcpByName: () => tools.mcpByName,
          asks: work,
          // Its task may hold rows the agent read.
          queriedDatabase: main.queriedDatabase,
          screenshots: [],
          uncheckedCode: false,
        };
        const helper = createHelper({
          id,
          title,
          task: `# ${title}\n\n${instructions}`,
          instructions: helperInstructions(kind),
          step,
          run: { internalKey, messageId, runId },
          userId,
          model,
          tools,
          resolve: (ref) => resolve(false, ref),
          callTool: (stepId, call) => runToolCall(stepId, call, caller),
          takeScreenshots: () => caller.screenshots.splice(0),
          lastAttempt: attempt >= maxAttempts - 1,
          // Off a model of their own, helpers go on with the run's.
          canSwitch: async (reason) =>
            ownHelperModel !== null || canSwitch(reason),
        });
        batch.push({ helper, caller, kind });
        outputs.push(helper);
      }

      const batchId = `helpers-${turn}-${calls[0].toolCallId}`;
      if (batch.length > 0 && !(await runToEnd(batchId, batch))) return null;
      for (const { caller } of batch) {
        // What it read is in its report, and its edits are the run's.
        main.queriedDatabase ||= caller.queriedDatabase;
        main.uncheckedCode ||= caller.uncheckedCode;
      }
      return outputs.map((output) =>
        typeof output === "string" ? output : output.output(),
      );
    };

    try {
      for (let turn = 0; turn < maxSteps(); turn++) {
        const overBudget = turn > 0 && (await checkBudget(turn));
        if (overBudget) throw new BudgetError(overBudget);

        let result = await callModel(`model-turn-${turn}`, turn);
        if ("failed" in result) {
          if (!(await switchToBackup(result.failed))) {
            return { cancelled: true };
          }
          result = await callModel(`model-turn-${turn}-backup`, turn);
        }
        if (result.cancelled) return { cancelled: true };
        if ("failed" in result) throw new Error(result.failed.message);

        textParts.push(result.text);
        reasoningParts.push(result.reasoning);
        tokens.inputTokens += result.usage.inputTokens;
        tokens.outputTokens += result.usage.outputTokens;
        messages.push(...(result.responseMessages as ModelMessage[]));
        if (!result.madeToolCalls || wrapUp) {
          // Done, as far as the model knows: it gets the errors its
          // changes brought in and goes on, while there is room to.
          if (
            active.small ||
            !main.uncheckedCode ||
            fixRounds >= MAX_FIX_ROUNDS ||
            turn >= maxSteps() - 2
          ) {
            break;
          }
          fixRounds += 1;
          main.uncheckedCode = false;
          const errors = checkErrors(
            await checkCode(`self-check-${turn}`, main),
          );
          if (!errors) break;
          unfinishedReply = textParts.pop() ?? "";
          messages.push({ role: "user", content: fixErrorsNote(errors) });
          continue;
        }

        const toolMessage: ToolModelMessage = { role: "tool", content: [] };
        let broken = result.brokenCalls;
        /** Answers of helpers that ran along with the call before. */
        const answered: string[] = [];
        for (const [index, call] of result.toolCalls.entries()) {
          if (
            call.toolName === HELPER_TOOL &&
            answered.length === 0 &&
            toolset.toolNames.includes(HELPER_TOOL)
          ) {
            const rest = result.toolCalls.slice(index);
            const end = rest.findIndex((c) => c.toolName !== HELPER_TOOL);
            const outputs = await runHelpers(
              turn,
              end === -1 ? rest : rest.slice(0, end),
            );
            if (!outputs) return { cancelled: true };
            answered.push(...outputs);
          }
          const stepId = `tool-${turn}-${call.toolCallId}`;
          const output =
            answered.shift() ?? (await runToolCall(stepId, call, main));
          if (isBrokenCallOutput(output)) broken += 1;
          else if (
            WRITE_TOOLS.has(call.toolName) &&
            !output.startsWith("Error")
          ) {
            wroteFiles = true;
            written.push(...writtenFiles(call.toolName, call.input));
            // A small model stops after its change instead of wandering on.
            if (active.small) wrapUp = true;
          }
          const key = `${call.toolName}:${JSON.stringify(call.input)}`;
          callCounts.set(key, (callCounts.get(key) ?? 0) + 1);
          if (active.small && callCounts.get(key)! >= MAX_REPEATED_CALLS) {
            wrapUp = true;
          }
          toolMessage.content.push({
            type: "tool-result",
            toolCallId: call.toolCallId,
            toolName: call.toolName,
            output: { type: "text", value: output },
          });
        }
        if (toolMessage.content.length > 0) messages.push(toolMessage);
        const taken = main.screenshots.splice(0);
        if (taken.length > 0) {
          messages.push(
            await toScreenshotMessage(taken, isLocalModelRef(active.modelRef)),
          );
        }

        // Every call this turn was unreadable: after a few such turns in a
        // row the model is stuck, so stop with an error the user can act on.
        const total = result.brokenCalls + result.toolCalls.length;
        brokenTurns = total > 0 && broken === total ? brokenTurns + 1 : 0;
        if (brokenTurns >= MAX_BROKEN_TURNS) {
          throw new ToolCallError(toolCallFailure());
        }

        if (active.small && turn === maxSteps() - 2) wrapUp = true;
        if (turn === maxSteps() - 1) {
          textParts.push(
            `_I paused after ${maxSteps()} steps. Reply "continue" and I'll pick up where I left off._`,
          );
        }
      }
      // Nothing readable came back after the model's calls went wrong.
      if (brokenTurns > 0 && !replyText()) {
        throw new ToolCallError(toolCallFailure());
      }
    } catch (error) {
      await step.run("mark-failed", () =>
        convex.mutation(api.system.finishMessage, {
          internalKey,
          messageId,
          runId,
          status: "failed",
          // What the failed turn had streamed stays, as the page showed it. A
          // small model's is mostly narration (see `replyText`).
          ...(active.small && { content: replyText() }),
          error: errorMessage(error),
          errorCode: errorCodeOf(error),
          usage: runUsage(),
        }),
      );
      await step.sendEvent(
        "drain-queue",
        queueReady.create({ conversationId }),
      );
      return { status: "failed" };
    }

    await step.run("mark-completed", () =>
      convex.mutation(api.system.finishMessage, {
        internalKey,
        messageId,
        runId,
        status: "completed",
        content:
          replyText() ||
          unfinishedReply ||
          (changeRequested() && !wroteFiles
            ? "I couldn't make that change."
            : "Done."),
        usage: runUsage(),
        // Asked for a change that never happened: suggest a larger model.
        ...(changeRequested() &&
          !wroteFiles && { notice: "small_model" as const }),
      }),
    );
    await step.sendEvent("drain-queue", queueReady.create({ conversationId }));
    return { status: "completed" };
  },
);
