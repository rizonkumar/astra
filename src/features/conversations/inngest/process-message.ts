import "server-only";

import {
  streamText,
  type FilePart,
  type ModelMessage,
  type ToolModelMessage,
  type UserModelMessage,
} from "ai";
import { NonRetriableError } from "inngest";

import { inngest } from "@/inngest/client";
import {
  describeAiError,
  estimateCostUsd,
  NO_TOOLS_MESSAGE,
  resolveModel,
  supportsVision,
  toFriendlyAiMessage,
  type ProviderId,
} from "@/lib/ai";
import { getModelLabel } from "@/lib/ai/model-ref";
import { getContextLimit } from "@/lib/ai/providers";
import { convex, getInternalKey } from "@/lib/convex-server";
import { toMcpToolSet } from "@/features/mcp/lib/toolset";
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
  questionsAnswered,
} from "./events";
import { CONTEXT_MESSAGES } from "../constants";
import type { MessageContext } from "../types";
import {
  loadMessageImages,
  prependUserText,
  type MessageImage,
  toImageParts,
  toUserModelMessage,
} from "../server/message-images";
import { loadProjectRules, loadUserRules } from "../server/project-rules";
import {
  formatApprovedPlan,
  formatRules,
  BRANCH_NOTE,
  CHAT_ONLY_NOTE,
  WRAP_UP_NOTE,
  getSystemPrompt,
  NO_TOOLS_NOTE,
} from "./prompts";
import {
  describeBinaryFile,
  imageTypeOf,
  type BinaryInfo,
} from "../lib/binary-files";
import { cleanReplyText } from "../lib/reply-text";
import {
  classifyMessage,
  findRepetitionLoop,
  isSmallModel,
  pickSmallModelTools,
  smallModelNotice,
  wantsChange,
} from "../lib/run-profile";
import { WRITE_TOOLS } from "../lib/work-log";
import {
  findTextToolCalls,
  repairToolCall,
  rewriteToolErrors,
  stripTextToolCalls,
} from "./tool-repair";
import {
  ASK_USER_TOOL,
  describeAnswers,
  describeCommandResult,
  describeProject,
  executeToolCall,
  getToolDefinitions,
  queueCommand,
  READ_RULES_ACTIVITY,
  RUN_COMMAND_TOOL,
  showQuestions,
  type AgentToolContext,
} from "./tools";

/** Room for plan → edit → run tests → fix cycles (3 attempts) on a mid-size task. */
const MAX_AGENT_STEPS = 40;
/**
 * Small local models wander: given room they re-list files and edit ones
 * nobody asked about. They get fewer steps, and a closing turn without
 * tools once they changed a file or repeat the same call.
 */
const MAX_SMALL_MODEL_STEPS = 10;
const MAX_REPEATED_CALLS = 3;
/**
 * Output cap per call for local models. Ollama has no limit of its own, and a
 * small model stuck in a loop ("```" forever) otherwise runs until the
 * context is full, holding the run open for many minutes.
 */
const LOCAL_MAX_OUTPUT_TOKENS = 8_192;
const SMALL_MAX_OUTPUT_TOKENS = 4_096;
const CONTENT_FLUSH_MS = 300;
/**
 * A runCommand call waits for the browser in slices; between slices the
 * command row is checked in case its completion event arrived before the
 * wait was registered. The total leaves the runner's own timeout room to report.
 */
const COMMAND_WAIT_SLICE_MS = 30_000;
const COMMAND_WAIT_SLICES = Math.ceil(
  (COMMAND_TIMEOUT_MS + 60_000) / COMMAND_WAIT_SLICE_MS,
);
const GENERIC_ERROR = "The model request failed. Please try again.";
/** Attached files are capped per file and in total to protect the context window. */
const MAX_CONTEXT_FILE_CHARS = 30_000;
const MAX_CONTEXT_TOTAL_CHARS = 100_000;

/**
 * Converts a model/config failure into an error whose message is safe to show.
 * Config problems (missing key, unknown model) are not retried; rate limits
 * and provider outages are.
 */
const toStepError = (error: unknown, provider?: ProviderId): Error => {
  const described = describeAiError(error, provider);
  if (!described) {
    console.error("[process-message] model call failed", error);
    return new Error(toFriendlyAiMessage(error, provider));
  }
  const retriable = described.status === 429 || described.status >= 500;
  return retriable
    ? new Error(described.message)
    : new NonRetriableError(described.message);
};

const errorMessage = (error: unknown) =>
  error instanceof Error && error.message ? error.message : GENERIC_ERROR;

/**
 * Turns in a row whose tool calls were all unreadable (bad JSON, unknown
 * tool, invalid input) before the run gives up instead of looping.
 */
const MAX_BROKEN_TURNS = 3;

/** The model kept sending tool calls Flint couldn't read. */
class ToolCallError extends Error {}

/** A tool result that reports the call itself was unreadable. */
const isBrokenCallOutput = (output: string) =>
  /^Error: (?:invalid input for|unknown tool)/.test(output);

/** "llama3.2" for "ollama:llama3.2:latest". */
const modelName = (modelRef: string) =>
  getModelLabel(modelRef).replace(/:latest$/, "");

/** The error card's kind, which decides the actions it offers. */
const errorCodeOf = (error: unknown) =>
  error instanceof ToolCallError
    ? ("tool_call" as const)
    : errorMessage(error) === NO_TOOLS_MESSAGE
      ? ("no_tools" as const)
      : undefined;

/** Previous messages as model input, starting with a user turn. */
const toModelHistory = (
  messages: Doc<"messages">[],
  imageParts: Record<string, FilePart[]>,
): ModelMessage[] => {
  const usable = messages.filter((m) =>
    m.role === "user"
      ? m.content.trim() || m.attachments?.length
      : m.content.trim() && m.status === "completed",
  );
  const firstUser = usable.findIndex((m) => m.role === "user");
  if (firstUser === -1) return [];

  return usable
    .slice(firstUser)
    .map((m) =>
      m.role === "user"
        ? toUserModelMessage(m, imageParts[m._id])
        : { role: "assistant", content: m.content },
    );
};

const fence = (path: string, code: string, range?: string) =>
  `<file path="${path}"${range ? ` lines="${range}"` : ""}>\n${code}\n</file>`;

/**
 * Reads the files and snippets attached to the user's message into a block
 * that is prepended to it, so the model starts with what the user pointed at.
 * Binary files are never sent as text: an image goes to a vision model as an
 * image (`images`), and anything else becomes a one-line note.
 */
const buildContextBlock = async (
  internalKey: string,
  projectId: Id<"projects">,
  context: MessageContext | undefined,
  { branchId, vision }: { branchId?: Id<"branches">; vision: boolean },
): Promise<{ text: string; images: MessageImage[] }> => {
  if (!context || (!context.paths.length && !context.snippets.length)) {
    return { text: "", images: [] };
  }

  const files = context.paths.length
    ? await convex.query(api.system.readFiles, {
        internalKey,
        projectId,
        branchId,
        paths: context.paths,
      })
    : [];

  let budget = MAX_CONTEXT_TOTAL_CHARS;
  const take = (text: string) => {
    const limit = Math.min(MAX_CONTEXT_FILE_CHARS, Math.max(budget, 0));
    const clipped =
      text.length > limit
        ? `${text.slice(0, limit)}\n… [truncated ${text.length - limit} characters]`
        : text;
    budget -= clipped.length;
    return clipped;
  };

  const images: MessageImage[] = [];
  const describeBinary = (
    path: string,
    binary: BinaryInfo & { url?: string },
  ) => {
    const mimeType = imageTypeOf(path, binary);
    if (vision && mimeType && binary.url) {
      images.push({ url: binary.url, mimeType, name: path });
      return `<file path="${path}">The user attached this image; it is included below as an image.</file>`;
    }
    return `<file path="${path}">${describeBinaryFile(path, binary)} If the request is about code, read the project's source files instead.</file>`;
  };

  const blocks = [
    ...files.map((file) =>
      file.content !== undefined
        ? fence(file.path, take(file.content))
        : file.binary !== undefined
          ? describeBinary(file.path, file.binary)
          : `<file path="${file.path}">This file couldn't be read: ${file.error}</file>`,
    ),
    ...context.snippets.map((snippet) =>
      fence(
        snippet.path,
        take(snippet.code),
        snippet.fromLine === snippet.toLine
          ? `${snippet.fromLine}`
          : `${snippet.fromLine}-${snippet.toLine}`,
      ),
    ),
  ];

  return {
    text: `<attached_context>\nThe user attached these files and selections to their message.\n${blocks.join("\n")}\n</attached_context>\n\n`,
    images,
  };
};

/** The files a successful write call changed, for the fallback summary. */
const writtenFiles = (toolName: string, input: unknown) => {
  const record = (input ?? {}) as { path?: unknown; files?: unknown };
  if (toolName === "updateFile" && typeof record.path === "string") {
    return [{ verb: "Edited" as const, path: record.path }];
  }
  if (toolName === "createFiles" && Array.isArray(record.files)) {
    return record.files.flatMap((file: { path?: unknown }) =>
      typeof file?.path === "string"
        ? [{ verb: "Created" as const, path: file.path }]
        : [],
    );
  }
  return [];
};

const joinText = (parts: string[]) =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n\n");

export const processMessage = inngest.createFunction(
  {
    id: "process-message",
    triggers: messageSent,
    retries: 2,
    // Threads run in parallel; only one run at a time within a thread.
    concurrency: [{ key: "event.data.conversationId", limit: 1 }],
    cancelOn: [
      {
        event: messageCancelled,
        if: "async.data.messageId == event.data.messageId",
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
    },
  },
  async ({ event, step }) => {
    const { messageId, runId, conversationId, projectId, userId, modelRef } =
      event.data;
    const internalKey = getInternalKey();

    const resolve = async (checkTools = false) => {
      try {
        return await resolveModel({
          userId,
          purpose: "chat",
          modelRef,
          checkTools,
        });
      } catch (error) {
        throw toStepError(error);
      }
    };

    const context = await step.run("load-context", async () => {
      const [found, reply, history, resolved] = await Promise.all([
        convex.query(api.system.getConversation, {
          internalKey,
          conversationId,
        }),
        convex.query(api.system.getMessage, { internalKey, messageId }),
        convex.query(api.system.getRecentMessages, {
          internalKey,
          conversationId,
          beforeMessageId: messageId,
          limit: CONTEXT_MESSAGES,
        }),
        resolve(true),
      ]);
      if (!found) throw new NonRetriableError("Conversation not found.");
      // A branch thread's run reads and writes its branch, never main.
      const branchId = found.conversation.onBranch
        ? found.conversation.branchId
        : undefined;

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
            });
      const [, attached, rules, userRules, images, overview] =
        await Promise.all([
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
          vision ? loadMessageImages(internalKey, history) : {},
          supportsTools
            ? ""
            : describeProject({
                internalKey,
                projectId,
                messageId,
                runId,
                mode,
                branchId,
              }),
        ]);
      const approvedPlan = plan?.message.proposal
        ? formatApprovedPlan(plan.message.proposal)
        : "";
      return {
        mode,
        branchId,
        supportsTools,
        modelRef: resolved.modelRef,
        history,
        contextBlock:
          approvedPlan + (overview ? `${overview}\n\n` : "") + attached.text,
        contextImages: attached.images,
        small,
        route,
        latestText,
        rules,
        userRules,
        images,
      };
    });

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
    const toolContext: AgentToolContext = {
      internalKey,
      projectId,
      messageId,
      runId,
      mode,
      branchId: context.branchId,
    };

    const messages = toModelHistory(
      context.history,
      // Ollama can't fetch image URLs; send its images inline.
      await toImageParts(context.images, {
        inline: context.modelRef.startsWith("ollama:"),
      }),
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
        { inline: context.modelRef.startsWith("ollama:") },
      );
      if (typeof latest.content === "string") {
        latest.content = [{ type: "text", text: latest.content }];
      }
      latest.content.push(...parts);
    }

    /**
     * runCommand executes in the user's browser, so it can't run inside a
     * step: queue it in one step, wait for the browser's completion event at
     * the function level, then report. Step ids derive from the tool call id.
     */
    const runCommand = async (stepId: string, input: unknown) => {
      const queued = await step.run(`${stepId}-queue`, () =>
        queueCommand(input, toolContext),
      );
      if ("output" in queued) return queued.output;
      const { commandId, command } = queued;

      for (let slice = 0; slice < COMMAND_WAIT_SLICES; slice++) {
        const completed = await step.waitForEvent(`${stepId}-wait-${slice}`, {
          event: commandCompleted,
          timeout: COMMAND_WAIT_SLICE_MS,
          if: `async.data.commandId == ${JSON.stringify(commandId)}`,
        });
        if (completed) return describeCommandResult(command, completed.data);

        const current = await step.run(`${stepId}-check-${slice}`, () =>
          convex.query(api.commands.getForServer, { internalKey, commandId }),
        );
        if (
          current &&
          current.status !== "queued" &&
          current.status !== "running"
        ) {
          return describeCommandResult(command, current);
        }
      }

      const expired = await step.run(`${stepId}-expire`, () =>
        convex.mutation(api.commands.expire, { internalKey, commandId }),
      );
      return describeCommandResult(command, expired);
    };

    /** askUser: show the questions, wait for the answer event, report. */
    const askUser = async (stepId: string, input: unknown) => {
      const shown = await step.run(`${stepId}-show`, () =>
        showQuestions(input, toolContext),
      );
      if ("output" in shown) return shown.output;
      const answered = await step.waitForEvent(`${stepId}-wait`, {
        event: questionsAnswered,
        timeout: ASK_USER_TIMEOUT_MS,
        if: `async.data.messageId == ${JSON.stringify(messageId)}`,
      });
      return describeAnswers(shown.items, answered?.data.answers ?? null);
    };

    const mcpContext: McpRunContext = {
      internalKey,
      userId,
      projectId,
      conversationId,
      messageId,
      runId,
    };
    const allBuiltInTools = context.supportsTools
      ? getToolDefinitions(mode, { onBranch: Boolean(context.branchId) })
      : undefined;
    // Small local models get the core file tools only (plus what the
    // request clearly asks for) and no MCP tools: a big toolset confuses them.
    const builtInTools =
      allBuiltInTools && context.small
        ? Object.fromEntries(
            pickSmallModelTools(
              Object.keys(allBuiltInTools),
              context.latestText,
            ).map((name) => [name, allBuiltInTools[name]]),
          )
        : allBuiltInTools;
    // The user's MCP servers add their tools; outside Agent mode only the
    // ones the server marks read-only.
    const mcpTools =
      builtInTools && !context.small
        ? await step.run("load-mcp-tools", () =>
            loadMcpTools(mcpContext, {
              readOnlyOnly: mode !== "agent",
              builtInNames: Object.keys(builtInTools),
              // Small local models break with big toolsets; each server opts in.
              localModel: context.modelRef.startsWith("ollama:"),
            }),
          )
        : [];
    const mcpByName = new Map(mcpTools.map((tool) => [tool.name, tool]));
    const tools = builtInTools && {
      ...builtInTools,
      ...toMcpToolSet(mcpTools),
    };
    const toolNames = Object.keys(tools ?? {});

    /**
     * An MCP call: when the server asks before running and the tool isn't
     * read-only, show Approve / Deny and wait like askUser; then call it in
     * its own step. Failures come back as tool errors, never thrown.
     */
    const runMcpTool = async (
      stepId: string,
      tool: NonNullable<ReturnType<typeof mcpByName.get>>,
      input: unknown,
    ) => {
      if (tool.needsApproval) {
        const shown = await step.run(`${stepId}-ask`, () =>
          requestMcpApproval(mcpContext, tool, input),
        );
        if (shown) {
          const answered = await step.waitForEvent(`${stepId}-wait`, {
            event: questionsAnswered,
            timeout: ASK_USER_TIMEOUT_MS,
            if: `async.data.messageId == ${JSON.stringify(messageId)}`,
          });
          if (answered?.data.answers[0] !== MCP_APPROVE) {
            return step.run(`${stepId}-skip`, () =>
              recordMcpDenied(
                mcpContext,
                tool,
                input,
                answered ? "denied" : "timeout",
              ),
            );
          }
        }
      }
      return step.run(stepId, () => callMcpTool(mcpContext, tool, input));
    };
    const instructions =
      getSystemPrompt(mode, { small: context.small }) +
      (context.supportsTools ? "" : NO_TOOLS_NOTE) +
      (context.branchId && !chatOnly ? BRANCH_NOTE : "") +
      formatRules(projectRules, context.userRules, {
        reference: context.small || chatOnly,
      }) +
      (chatOnly ? CHAT_ONLY_NOTE : "");
    /** A small model asked to change code: say so plainly if it doesn't. */
    const changeRequested =
      context.small && mode === "agent" && wantsChange(context.latestText);
    let wroteFiles = false;
    // A small model that can't manage the tools is told plainly, not blamed.
    const toolCallFailure = context.small
      ? smallModelNotice(modelName(context.modelRef))
      : `${modelName(context.modelRef)} sent a tool call Flint couldn't read.`;
    const textParts: string[] = [];
    /** Files the run changed, for a small model's fallback summary. */
    const written: { verb: "Edited" | "Created"; path: string }[] = [];
    /**
     * The reply to keep. A small model's text between tool calls is mostly
     * narration of its own retries ("the find text was not found, let's try
     * again"), so only its last turn counts; when that says nothing useful
     * after it changed files, a plain summary of the changes stands in.
     */
    const replyText = () => {
      if (!context.small) return cleanReplyText(joinText(textParts));
      const last = cleanReplyText(textParts.at(-1) ?? "");
      const words = last.split(/\s+/).filter((word) => /[a-z]{2}/i.test(word));
      if (written.length === 0 || words.length >= 4) return last;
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
    const tokens = { inputTokens: 0, outputTokens: 0 };
    /** Usage summed over the run's model calls, with a cost estimate when the price is known. */
    const runUsage = () =>
      tokens.inputTokens + tokens.outputTokens > 0
        ? { ...tokens, costUsd: estimateCostUsd(context.modelRef, tokens) }
        : undefined;

    let brokenTurns = 0;
    const maxSteps = context.small ? MAX_SMALL_MODEL_STEPS : MAX_AGENT_STEPS;
    /** The next model call gets no tools and only writes the reply. */
    let wrapUp = false;
    const callCounts = new Map<string, number>();
    try {
      for (let turn = 0; turn < maxSteps; turn++) {
        // One durable step per model call: a retry or replay never repeats
        // earlier model calls or tool side effects.
        const result = await step.run(`model-turn-${turn}`, async () => {
          const { model, provider, providerOptions } = await resolve();
          const abort = new AbortController();
          const stream = streamText({
            model,
            instructions: wrapUp ? instructions + WRAP_UP_NOTE : instructions,
            messages,
            // A conversational message gets one tool-free answer.
            tools: chatOnly || wrapUp ? undefined : tools,
            ...(context.modelRef.startsWith("ollama:") && {
              maxOutputTokens: context.small
                ? SMALL_MAX_OUTPUT_TOKENS
                : LOCAL_MAX_OUTPUT_TOKENS,
            }),
            providerOptions,
            repairToolCall,
            abortSignal: abort.signal,
          });

          let text = "";
          let reasoning = "";
          let lastFlush = 0;
          let cancelled = false;

          // Streams partial text into the message; stops if it was cancelled.
          // Tool calls the model writes as text never reach the page.
          const flush = async (streaming = true) => {
            lastFlush = Date.now();
            const running = await convex.mutation(api.system.updateMessage, {
              internalKey,
              messageId,
              runId,
              content: cleanReplyText(
                joinText([...textParts, text]),
                streaming,
              ),
              ...(reasoning && {
                reasoning: joinText([...reasoningParts, reasoning]),
              }),
            });
            if (!running) {
              cancelled = true;
              abort.abort();
            }
          };

          // A slow model can think for minutes before its first token; the
          // heartbeat tells the stale-run sweep (convex/runs.ts) we're alive.
          const heartbeat = setInterval(() => {
            convex
              .mutation(api.system.updateMessage, {
                internalKey,
                messageId,
                runId,
              })
              .then((running) => {
                if (!running) {
                  cancelled = true;
                  abort.abort();
                }
              })
              .catch(() => {});
          }, RUN_HEARTBEAT_MS);

          try {
            let looped = false;
            for await (const part of stream.stream) {
              if (part.type === "error") throw part.error;
              if (part.type === "reasoning-delta") reasoning += part.text;
              else if (part.type === "text-delta") text += part.text;
              else continue;
              // A model repeating itself ("```" over and over) won't stop.
              const loopAt = findRepetitionLoop(text);
              if (loopAt !== -1) {
                text = text.slice(0, loopAt);
                looped = true;
                break;
              }
              if (Date.now() - lastFlush > CONTENT_FLUSH_MS) await flush();
            }
            if (looped) {
              abort.abort();
              if (!cancelled) await flush(false);
              if (cancelled) return { cancelled: true as const };
              return {
                cancelled: false as const,
                text,
                reasoning,
                usage: { inputTokens: 0, outputTokens: 0 },
                responseMessages: text
                  ? [{ role: "assistant" as const, content: text }]
                  : [],
                madeToolCalls: false,
                brokenCalls: 0,
                toolCalls: [],
              };
            }
            if (!cancelled) await flush(false);
            if (cancelled) return { cancelled: true as const };

            // Invalid calls (unknown tool, bad JSON) already carry an error
            // result in `responseMessages`, so only valid ones run; the turn
            // still continues so the model sees those errors.
            const [toolCalls, usage] = await Promise.all([
              stream.toolCalls,
              stream.usage,
            ]);
            const usageTotals = {
              inputTokens: usage.inputTokens ?? 0,
              outputTokens: usage.outputTokens ?? 0,
            };
            // How full the window is now: this call's prompt plus its answer.
            // Recorded after every call, so a run stopped later keeps it.
            const contextTokens =
              usageTotals.inputTokens + usageTotals.outputTokens;
            if (contextTokens > 0) {
              await convex.mutation(api.system.updateMessage, {
                internalKey,
                messageId,
                runId,
                contextTokens,
              });
            }

            // Small local models sometimes write the call as JSON text
            // instead of calling the tool; run those as real calls. Calls to
            // tools that don't exist run too, so the model hears back.
            const textCalls =
              toolCalls.length === 0 && !chatOnly && !wrapUp
                ? findTextToolCalls(text, toolNames, true)
                : [];
            if (textCalls.length > 0) {
              const kept = stripTextToolCalls(text, textCalls);
              text = kept;
              await flush(false);
              const calls = textCalls.map((call, index) => ({
                toolCallId: `text-${turn}-${index}`,
                toolName: call.toolName,
                input: call.input,
              }));
              return {
                cancelled: false as const,
                text,
                reasoning,
                usage: usageTotals,
                responseMessages: [
                  {
                    role: "assistant" as const,
                    content: [
                      ...(kept ? [{ type: "text" as const, text: kept }] : []),
                      ...calls.map((call) => ({
                        type: "tool-call" as const,
                        ...call,
                      })),
                    ],
                  },
                ],
                madeToolCalls: true,
                brokenCalls: 0,
                toolCalls: calls,
              };
            }

            return {
              cancelled: false as const,
              text,
              reasoning,
              usage: usageTotals,
              // The SDK's validation errors become short corrective ones.
              responseMessages: rewriteToolErrors(
                await stream.responseMessages,
                toolNames,
              ),
              madeToolCalls: toolCalls.length > 0,
              brokenCalls: toolCalls.filter((call) => call.invalid).length,
              toolCalls: toolCalls
                .filter((call) => !call.invalid)
                .map(({ toolCallId, toolName, input }) => ({
                  toolCallId,
                  toolName,
                  input: input as unknown,
                })),
            };
          } catch (error) {
            if (cancelled) return { cancelled: true as const };
            throw toStepError(error, provider);
          } finally {
            clearInterval(heartbeat);
          }
        });

        if (result.cancelled) return { cancelled: true };

        textParts.push(result.text);
        reasoningParts.push(result.reasoning);
        tokens.inputTokens += result.usage.inputTokens;
        tokens.outputTokens += result.usage.outputTokens;
        messages.push(...(result.responseMessages as ModelMessage[]));
        if (!result.madeToolCalls || wrapUp) break;

        const toolMessage: ToolModelMessage = { role: "tool", content: [] };
        let broken = result.brokenCalls;
        for (const call of result.toolCalls) {
          const stepId = `tool-${turn}-${call.toolCallId}`;
          const mcpTool = mcpByName.get(call.toolName);
          const output = mcpTool
            ? await runMcpTool(stepId, mcpTool, call.input)
            : call.toolName === RUN_COMMAND_TOOL &&
                mode === "agent" &&
                !context.branchId
              ? await runCommand(stepId, call.input)
              : call.toolName === ASK_USER_TOOL
                ? await askUser(stepId, call.input)
                : await step.run(stepId, () =>
                    executeToolCall(call, toolContext),
                  );
          if (isBrokenCallOutput(output)) broken += 1;
          else if (
            WRITE_TOOLS.has(call.toolName) &&
            !output.startsWith("Error")
          ) {
            wroteFiles = true;
            written.push(...writtenFiles(call.toolName, call.input));
            // A small model stops after its change instead of wandering on.
            if (context.small) wrapUp = true;
          }
          const key = `${call.toolName}:${JSON.stringify(call.input)}`;
          callCounts.set(key, (callCounts.get(key) ?? 0) + 1);
          if (context.small && callCounts.get(key)! >= MAX_REPEATED_CALLS) {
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

        // Every call this turn was unreadable: after a few such turns in a
        // row the model is stuck, so stop with an error the user can act on.
        const total = result.brokenCalls + result.toolCalls.length;
        brokenTurns = total > 0 && broken === total ? brokenTurns + 1 : 0;
        if (brokenTurns >= MAX_BROKEN_TURNS) {
          throw new ToolCallError(toolCallFailure);
        }

        if (context.small && turn === maxSteps - 2) wrapUp = true;
        if (turn === maxSteps - 1) {
          textParts.push(
            `_I paused after ${maxSteps} steps. Reply "continue" and I'll pick up where I left off._`,
          );
        }
      }
      // Nothing readable came back after the model's calls went wrong.
      if (brokenTurns > 0 && !replyText()) {
        throw new ToolCallError(toolCallFailure);
      }
    } catch (error) {
      await step.run("mark-failed", () =>
        convex.mutation(api.system.finishMessage, {
          internalKey,
          messageId,
          runId,
          status: "failed",
          content: replyText(),
          error: errorMessage(error),
          errorCode: errorCodeOf(error),
          usage: runUsage(),
        }),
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
          (changeRequested && !wroteFiles
            ? "I couldn't make that change."
            : "Done."),
        usage: runUsage(),
        // Asked for a change that never happened: suggest a larger model.
        ...(changeRequested &&
          !wroteFiles && { notice: "small_model" as const }),
      }),
    );
    return { status: "completed" };
  },
);
