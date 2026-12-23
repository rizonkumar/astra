import "server-only";

import type { ModelMessage, ToolModelMessage, ToolSet } from "ai";
import type { GetStepTools } from "inngest";

import type { inngest } from "@/inngest/client";
import { budgetStop } from "@/features/usage/server/budget";
import type { resolveModel } from "@/lib/ai";
import { supportsPdf, supportsVision } from "@/lib/ai/model-ref";
import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { toPortableMessages, type SwitchReason } from "../lib/backup-model";
import { dropOldToolResults } from "../lib/context-room";
import {
  describeHelperFailure,
  describeHelperReport,
  MAX_HELPER_CALLS,
  MAX_HELPER_STEPS,
} from "../lib/helpers";
import { replyTextOf } from "../lib/reply-text";
import { isLocalModelRef } from "../lib/run-profile";
import { WRITE_TOOLS, writePaths } from "../lib/work-log";
import {
  inlineFiles,
  toScreenshotMessage,
  type MessageImage,
} from "../server/message-images";
import { runModelTurn, type TurnProgress } from "./model-turn";
import { HELPER_WRAP_UP_NOTE } from "./prompts";

/** Turns in a row whose calls were all unreadable before a helper gives up. */
const MAX_BROKEN_TURNS = 3;
/** While its model writes, a helper looks this often whether the run goes on. */
const REPORT_MS = 2_000;

/** The model helpers work with. */
export interface HelperModel {
  modelRef: string;
  contextLimit: number | undefined;
}

export interface HelperTools {
  tools: ToolSet;
  toolNames: string[];
}

/** The provider of a helper's model is down; the run decides what now. */
export interface HelperOutage {
  reason: SwitchReason;
  message: string;
}

interface HelperOptions {
  /** Unique in the run, and the same on every replay: it names the steps. */
  id: string;
  title: string;
  task: string;
  instructions: string;
  step: GetStepTools<typeof inngest>;
  run: {
    internalKey: string;
    messageId: Id<"messages">;
    runId: string;
  };
  userId: string;
  model: HelperModel;
  tools: HelperTools;
  resolve: (modelRef: string) => ReturnType<typeof resolveModel>;
  /** Runs a call as this helper, with the same checks as the agent's own. */
  callTool: (
    stepId: string,
    call: { toolName: string; input: unknown },
  ) => Promise<string>;
  /** Screenshots its calls took since the last time this was asked. */
  takeScreenshots: () => MessageImage[];
  /** No retry of the current step follows (see `runModelTurn`). */
  lastAttempt: boolean;
  /** Whether another model can take over from an outage right now. */
  canSwitch: (reason: SwitchReason) => Promise<boolean>;
}

const errorText = (error: unknown) =>
  error instanceof Error && error.message
    ? error.message
    : "The model request failed.";

/** The messages without files `modelRef` can't read. */
const readableBy = (messages: ModelMessage[], modelRef: string) =>
  messages.map((message): ModelMessage => {
    if (message.role !== "user" || typeof message.content === "string") {
      return message;
    }
    const content = message.content.filter((part) => {
      if (part.type !== "file") return true;
      return part.mediaType === "application/pdf"
        ? supportsPdf(modelRef)
        : supportsVision(modelRef);
    });
    return { role: "user", content };
  });

/**
 * One helper of a run: a model loop with a context of its own. Every model
 * call and every tool call is a durable step of the run's function, so a
 * retry repeats neither, and stopping the run stops the helper. Nothing here
 * throws for a helper that fails: the agent hears about it and goes on.
 */
export const createHelper = (options: HelperOptions) => {
  const { id, title, step, run, userId } = options;
  let { model, tools } = options;
  /** How often it went on with another model; part of the step names. */
  let moves = 0;
  let turn = 0;
  let calls = 0;
  let brokenTurns = 0;
  let output = "";
  const files = new Set<string>();
  const messages: ModelMessage[] = [{ role: "user", content: options.task }];
  /** Per model, so what one used is saved whole each time. */
  const spent = new Map<
    string,
    { inputTokens: number; outputTokens: number }
  >();

  const update = (
    fields: Partial<
      Pick<
        (typeof api.system.updateHelper)["_args"],
        | "modelId"
        | "steps"
        | "usage"
        | "answered"
        | "status"
        | "result"
        | "error"
      >
    >,
  ) =>
    convex.mutation(api.system.updateHelper, {
      ...run,
      helperId: id,
      ...fields,
    });

  /** Settles the helper; "stopped" when the run ended meanwhile. */
  const finish = async (
    status: "completed" | "failed",
    text: string,
  ): Promise<"done" | "stopped"> => {
    const running = await step.run(`${id}-finish`, () =>
      update(
        status === "completed"
          ? { status, result: text }
          : { status, error: text },
      ),
    );
    if (!running) return "stopped";
    output = (
      status === "completed" ? describeHelperReport : describeHelperFailure
    )(title, text, [...files]);
    return "done";
  };
  const fail = (error: string) => finish("failed", error);

  const callModel = (wrapUp: boolean) => {
    dropOldToolResults(messages, model.contextLimit);
    const { modelRef } = model;
    const used = spent.get(modelRef) ?? { inputTokens: 0, outputTokens: 0 };
    const local = isLocalModelRef(modelRef);
    return step.run(
      `${id}-turn-${turn}${moves > 0 ? `-model-${moves + 1}` : ""}`,
      async () => {
        const refused = await budgetStop(userId, modelRef);
        if (refused) return { cancelled: false as const, refused };
        if (!(await update({ modelId: modelRef, steps: turn + 1 }))) {
          return { cancelled: true as const };
        }
        let reportedAt = Date.now();
        // Its text isn't shown while it is written; only what it used is kept.
        const report = async ({ usage, content, retrying }: TurnProgress) => {
          // The reply says it, whichever of its helpers is held up.
          if (retrying) {
            return convex.mutation(api.system.updateMessage, {
              ...run,
              retrying,
            });
          }
          if (content !== undefined && Date.now() - reportedAt < REPORT_MS) {
            return true;
          }
          reportedAt = Date.now();
          if (usage) return update({ usage: { modelId: modelRef, ...usage } });
          return update(content === undefined ? {} : { answered: true });
        };
        return runModelTurn({
          ...run,
          resolve: () => options.resolve(modelRef),
          modelRef,
          small: false,
          instructions:
            options.instructions + (wrapUp ? HELPER_WRAP_UP_NOTE : ""),
          messages,
          ...tools,
          noCalls: wrapUp,
          allowTextCalls: local && !wrapUp,
          turn,
          settledText: "",
          textParts: [],
          reasoningParts: [],
          spent: used,
          lastAttempt: options.lastAttempt,
          canSwitch: options.canSwitch,
          report,
        });
      },
    );
  };

  /** Runs one call, if it is one of the helper's tools and there is room. */
  const runCall = async (call: {
    toolCallId: string;
    toolName: string;
    input: unknown;
  }) => {
    if (!tools.toolNames.includes(call.toolName)) {
      return `Error: unknown tool "${call.toolName}". Tools you can call: ${tools.toolNames.join(", ")}.`;
    }
    if (calls >= MAX_HELPER_CALLS) {
      return "Error: you are out of tool calls. Write your report.";
    }
    calls += 1;
    const result = await options.callTool(
      `${id}-tool-${turn}-${call.toolCallId}`,
      call,
    );
    if (WRITE_TOOLS.has(call.toolName) && !result.startsWith("Error")) {
      for (const path of writePaths(call.input)) files.add(path);
    }
    return result;
  };

  /**
   * Works until it is done or the run was stopped, or hands back an outage of
   * its model. After an outage, `moveTo` another model and call it again: only
   * the model call that failed is made once more.
   */
  const advance = async (): Promise<"done" | "stopped" | HelperOutage> => {
    for (; turn < MAX_HELPER_STEPS; turn++) {
      const wrapUp = turn === MAX_HELPER_STEPS - 1 || calls >= MAX_HELPER_CALLS;
      let result: Awaited<ReturnType<typeof callModel>>;
      try {
        result = await callModel(wrapUp);
      } catch (error) {
        return fail(errorText(error));
      }
      if (result.cancelled) return "stopped";
      if ("refused" in result) return fail(result.refused);
      if ("failed" in result) return result.failed;

      const used = spent.get(model.modelRef);
      spent.set(model.modelRef, {
        inputTokens: (used?.inputTokens ?? 0) + result.usage.inputTokens,
        outputTokens: (used?.outputTokens ?? 0) + result.usage.outputTokens,
      });
      messages.push(...(result.responseMessages as ModelMessage[]));

      if (!result.madeToolCalls || wrapUp) {
        const report = replyTextOf(result.text, model.modelRef);
        return report
          ? finish("completed", report)
          : fail("It ended without a report.");
      }

      const toolMessage: ToolModelMessage = { role: "tool", content: [] };
      let broken = result.brokenCalls;
      for (const call of result.toolCalls) {
        const value = await runCall(call);
        if (/^Error: (?:invalid input for|unknown tool)/.test(value)) {
          broken += 1;
        }
        toolMessage.content.push({
          type: "tool-result",
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          output: { type: "text", value },
        });
      }
      if (toolMessage.content.length > 0) messages.push(toolMessage);
      const taken = options.takeScreenshots();
      if (taken.length > 0) {
        messages.push(
          await toScreenshotMessage(taken, isLocalModelRef(model.modelRef)),
        );
      }

      const total = result.brokenCalls + result.toolCalls.length;
      brokenTurns = broken === total ? brokenTurns + 1 : 0;
      if (brokenTurns >= MAX_BROKEN_TURNS) {
        return fail("Its model sent tool calls Flint couldn't read.");
      }
    }
    return fail("It ended without a report.");
  };

  const moveTo = async (next: HelperModel, nextTools: HelperTools) => {
    const readable = readableBy(toPortableMessages(messages), next.modelRef);
    const taken = isLocalModelRef(next.modelRef)
      ? await inlineFiles(readable)
      : readable;
    messages.splice(0, messages.length, ...taken);
    model = next;
    tools = nextTools;
    moves += 1;
  };

  return {
    advance,
    moveTo,
    fail,
    /** What the agent reads, once it is done. */
    output: () => output,
  };
};

export type Helper = ReturnType<typeof createHelper>;
