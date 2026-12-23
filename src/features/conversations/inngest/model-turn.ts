import "server-only";

import { streamText, type ModelMessage, type ToolSet } from "ai";
import { NonRetriableError } from "inngest";

import {
  describeAiError,
  estimateCostUsd,
  isRetryableCall,
  outageReasonOf,
  retryAfterMsOf,
  toFriendlyAiMessage,
  type resolveModel,
  type OutageReason,
  type ProviderId,
} from "@/lib/ai";
import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { RUN_HEARTBEAT_MS } from "../../../../convex/lib/runs";
import { retryWait } from "../lib/model-retry";
import { isLocalModelRef } from "../lib/run-profile";
import { replyTextOf } from "../lib/reply-text";
import { findRepetitionLoop } from "../lib/run-profile";
import {
  findTextToolCalls,
  repairToolCall,
  rewriteToolErrors,
  stripTextToolCalls,
} from "./tool-repair";
import { wait } from "./wait";

/**
 * Output cap per call for local models. Ollama has no limit of its own, and a
 * small model stuck in a loop ("```" forever) otherwise runs until the
 * context is full, holding the run open for many minutes.
 */
const LOCAL_MAX_OUTPUT_TOKENS = 8_192;
const SMALL_MAX_OUTPUT_TOKENS = 4_096;
const CONTENT_FLUSH_MS = 300;

/**
 * Converts a model/config failure into an error whose message is safe to show.
 * Config problems (missing key, unknown model) are not retried; rate limits
 * and provider outages are.
 */
export const toStepError = (error: unknown, provider?: ProviderId): Error => {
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

/** About four characters a token. */
const roughTokens = (text: string) => Math.ceil(text.length / 4);

/** The messages as JSON, without the images' data. */
const textOf = (messages: ModelMessage[]) =>
  JSON.stringify(messages, (key, value: unknown) =>
    key === "image" || key === "data" ? undefined : value,
  );

export const joinText = (parts: string[]) =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n\n");

export interface ModelTurnParams {
  resolve: () => ReturnType<typeof resolveModel>;
  internalKey: string;
  messageId: Id<"messages">;
  runId: string;
  modelRef: string;
  small: boolean;
  instructions: string;
  messages: ModelMessage[];
  /** Undefined for a tool-free turn (conversation, or the closing reply). */
  tools: ToolSet | undefined;
  /** The tools stay listed, as earlier calls need, but none may be called. */
  noCalls?: boolean;
  toolNames: string[];
  /** Whether tool calls a model writes as JSON text are run as real calls. */
  allowTextCalls: boolean;
  turn: number;
  /** The reply so far of the model this one took over from, already clean. */
  settledText: string;
  /** Text and reasoning of earlier turns, shown together with this one's. */
  textParts: string[];
  reasoningParts: string[];
  /** What the run's earlier calls used, saved together with this one's. */
  spent: { inputTokens: number; outputTokens: number };
  /** No retry follows: an outage is returned (`failed`) instead of thrown. */
  lastAttempt: boolean;
  /**
   * Whether another model can take over from an outage right now. If so the
   * outage is returned after a few quick tries, without the step's retries.
   */
  canSwitch: (reason: OutageReason) => Promise<boolean>;
  /**
   * Where the turn's progress goes, for a helper; unset writes it to the
   * reply. False means the run was stopped.
   */
  report?: (progress: TurnProgress) => Promise<boolean>;
}

/** What a turn has so far; nothing at all is a heartbeat. */
export interface TurnProgress {
  content?: string;
  reasoning?: string;
  contextTokens?: number;
  /** The model that isn't answering, while its call is made again. */
  retrying?: string;
  usage?: { inputTokens: number; outputTokens: number; costUsd?: number };
}

/**
 * One streamed model call: writes partial text into the message as it
 * arrives and returns what the model said and which tools it called. Runs
 * inside one durable step, so a retry never repeats earlier calls. A call that
 * fails is first made again within the step; only the one that worked counts
 * towards the usage.
 */
export const runModelTurn = async ({
  resolve,
  internalKey,
  messageId,
  runId,
  modelRef,
  small,
  instructions,
  messages,
  tools,
  noCalls = false,
  toolNames,
  allowTextCalls,
  turn,
  settledText,
  textParts,
  reasoningParts,
  spent,
  lastAttempt,
  canSwitch,
  report = (progress) =>
    convex.mutation(api.system.updateMessage, {
      internalKey,
      messageId,
      runId,
      ...progress,
    }),
}: ModelTurnParams) => {
  const { model, provider, providerOptions } = await resolve();
  let abort = new AbortController();
  let text = "";
  let reasoning = "";
  let lastFlush = 0;
  let cancelled = false;
  // Until the stream has ended, what goes wrong is the provider's doing.
  let streaming = true;

  // Streams partial text into the message; stops if it was cancelled.
  // Tool calls the model writes as text never reach the page.
  const flush = async (unfinished = true) => {
    lastFlush = Date.now();
    const running = await report({
      content: joinText([
        settledText,
        replyTextOf(joinText([...textParts, text]), modelRef, unfinished),
      ]),
      ...(reasoning && {
        reasoning: joinText([...reasoningParts, reasoning]),
      }),
    });
    if (!running) {
      cancelled = true;
      abort.abort();
    }
  };

  // A failed streaming flush only delays the text; the final flush
  // still throws, so a real outage fails the turn there.
  const flushQuietly = () =>
    flush().catch((error) => {
      console.warn("[model-turn] streaming flush failed", error);
    });

  // A slow model can think for minutes before its first token; the
  // heartbeat tells the stale-run sweep (convex/runs.ts) we're alive.
  const heartbeat = setInterval(() => {
    report({})
      .then((running) => {
        if (!running) {
          cancelled = true;
          abort.abort();
        }
      })
      .catch((error) => {
        console.warn("[model-turn] heartbeat failed", error);
      });
  }, RUN_HEARTBEAT_MS);

  /** One call from start to end; throws when the provider fails. */
  const callOnce = async () => {
    const stream = streamText({
      model,
      instructions,
      messages,
      // A conversational message gets one tool-free answer.
      tools,
      ...(noCalls && tools && { toolChoice: "none" as const }),
      ...(isLocalModelRef(modelRef) && {
        maxOutputTokens: small
          ? SMALL_MAX_OUTPUT_TOKENS
          : LOCAL_MAX_OUTPUT_TOKENS,
      }),
      providerOptions,
      repairToolCall,
      // Retried below, where the thread can say so.
      maxRetries: 0,
      abortSignal: abort.signal,
    });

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
      if (Date.now() - lastFlush > CONTENT_FLUSH_MS) await flushQuietly();
    }
    streaming = false;
    if (looped) {
      abort.abort();
      if (!cancelled) await flush(false);
      if (cancelled) return { cancelled: true as const };
      return {
        cancelled: false as const,
        text,
        reasoning,
        // The provider reports usage only at the end, which never came.
        usage: {
          inputTokens: roughTokens(instructions + textOf(messages)),
          outputTokens: roughTokens(text + reasoning),
        },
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
    // Recorded after every call with the run's usage so far, so a run
    // stopped later keeps both.
    const contextTokens = usageTotals.inputTokens + usageTotals.outputTokens;
    if (contextTokens > 0) {
      const total = {
        inputTokens: spent.inputTokens + usageTotals.inputTokens,
        outputTokens: spent.outputTokens + usageTotals.outputTokens,
      };
      await report({
        contextTokens,
        usage: { ...total, costUsd: estimateCostUsd(modelRef, total) },
      });
    }

    // Small local models sometimes write the call as JSON text
    // instead of calling the tool; run those as real calls. Calls to
    // tools that don't exist run too, so the model hears back.
    const textCalls =
      toolCalls.length === 0 && allowTextCalls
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
  };

  /** Tells the thread; false once the run was stopped. */
  const reportRetry = async (progress: TurnProgress) => {
    const running = await report(progress).catch((error) => {
      console.warn("[model-turn] couldn't report a retry", error);
      return true;
    });
    if (!running) cancelled = true;
    return running;
  };

  let failures = 0;
  let failingSince = 0;
  try {
    for (;;) {
      try {
        return await callOnce();
      } catch (error) {
        if (cancelled) return { cancelled: true as const };
        // Keep what was streamed since the last flush, should this be the end.
        if (text) await flushQuietly();
        const stepError = toStepError(error, provider);
        const final = stepError instanceof NonRetriableError;
        const outage = streaming ? outageReasonOf(error) : null;

        let switchNow = final;
        if (streaming && !final) {
          failures += 1;
          failingSince ||= Date.now();
          // Stays up until the model writes, also between the step's retries.
          if (!(await reportRetry({ retrying: modelRef }))) {
            return { cancelled: true as const };
          }
        }
        if (streaming && !final && isRetryableCall(error)) {
          const hasBackup = outage !== null && (await canSwitch(outage));
          const waitMs = retryWait({
            failures,
            failingForMs: Date.now() - failingSince,
            askedMs: retryAfterMsOf(error),
            hasBackup,
          });
          // An answer that broke off was paid for: without a backup, making
          // it again is left to the step's few retries.
          if (waitMs !== null && (hasBackup || !(text || reasoning))) {
            await wait(waitMs);
            if (!(await reportRetry({}))) return { cancelled: true as const };
            text = "";
            reasoning = "";
            abort = new AbortController();
            continue;
          }
          switchNow = hasBackup;
        }

        // Handed back rather than thrown: an error loses its reason on the way
        // out of a step, and the run may go on with the backup model.
        if (outage && (lastAttempt || switchNow)) {
          console.warn(
            "[model-turn] provider outage",
            outage,
            stepError.message,
          );
          return {
            cancelled: false as const,
            failed: { reason: outage, message: stepError.message },
          };
        }
        throw stepError;
      }
    }
  } finally {
    clearInterval(heartbeat);
  }
};
