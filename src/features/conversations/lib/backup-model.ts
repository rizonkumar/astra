/**
 * Going on with the user's backup model when the run's own model is down:
 * whether the backup suits the run, the thread in a form any provider takes,
 * and how the switch reads. Pure, so the agent loop, the chat and the tests
 * share it.
 */
import type { AssistantContent, ModelMessage } from "ai";

import {
  getModelLabel,
  parseModelRef,
  PROVIDER_CATALOG,
  supportsPdf,
  supportsVision,
} from "@/lib/ai/model-ref";

import type { Message } from "../types";
import { dropOldToolResults } from "./context-room";

type ModelSwitch = NonNullable<Message["modelSwitch"]>;
export type SwitchReason = ModelSwitch["reason"];

const CHARS_PER_TOKEN = 4;
/** Rough sizes of what isn't text: an image or PDF, and a tool's schema. */
const TOKENS_PER_FILE = 2_000;
const TOKENS_PER_TOOL = 250;
/** The rest is room for the answer, and for the count being rough. */
const USABLE_SHARE = 0.8;

/** "llama3.2" for "ollama:llama3.2:latest". */
export const modelName = (modelRef: string) =>
  getModelLabel(modelRef).replace(/:latest$/, "");

/** Longest model name shown whole inside a sentence. */
const MAX_SHOWN_NAME = 32;
/** Kept from the end, where a name says its size and format. */
const NAME_TAIL = 11;

/**
 * "Qwen3-Coder-30B-A3B-…GGUF:Q4_K_M" for
 * "hf.co/unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q4_K_M": without where it
 * is from, then without its middle.
 */
export const shortModelName = (name: string) => {
  if (name.length <= MAX_SHOWN_NAME) return name;
  const own = name.slice(name.lastIndexOf("/") + 1) || name;
  if (own.length <= MAX_SHOWN_NAME) return own;
  const head = own.slice(0, MAX_SHOWN_NAME - NAME_TAIL - 1);
  return `${head.trimEnd()}…${own.slice(-NAME_TAIL).trimStart()}`;
};

const providerName = (modelRef: string) => {
  const provider = parseModelRef(modelRef)?.provider;
  return provider ? PROVIDER_CATALOG[provider].label : "The provider";
};

const REASON_TEXT: Record<SwitchReason, string> = {
  unavailable: "wasn't responding",
  overloaded: "was overloaded",
  rate_limit: "reached its rate limit",
  no_credit: "had no credit left",
};

/** "Gemini was overloaded". */
export const describeSwitchReason = ({
  from,
  reason,
}: Pick<ModelSwitch, "from" | "reason">) =>
  `${providerName(from)} ${REASON_TEXT[reason]}`;

/** The error of a run that couldn't go on with its backup, and why not. */
export const notSwitchedMessage = (
  error: string,
  backupRef: string,
  why: string,
) =>
  `${error} Flint didn't switch to your backup model, ${modelName(backupRef)}: ${why}.`;

const plainInput = (input: unknown) =>
  input && typeof input === "object" && !Array.isArray(input) ? input : {};

/**
 * The run so far for another provider. What only its own provider can read is
 * left out: reasoning and its signatures, stored item ids and cache marks (all
 * in `providerOptions`). Tool calls get ids every provider accepts, the same
 * ones on their results.
 */
export const toPortableMessages = (
  messages: ModelMessage[],
): ModelMessage[] => {
  const ids = new Map<string, string>();
  const idFor = (toolCallId: string) => {
    const known = ids.get(toolCallId);
    if (known) return known;
    const id = `earlier_${ids.size + 1}`;
    ids.set(toolCallId, id);
    return id;
  };

  return messages.flatMap((message): ModelMessage[] => {
    if (message.role === "system") {
      return [{ role: "system", content: message.content }];
    }
    if (typeof message.content === "string") {
      return [{ role: message.role, content: message.content } as ModelMessage];
    }
    if (message.role === "user") {
      const content = message.content.map((part) => {
        const portable = { ...part };
        delete portable.providerOptions;
        return portable;
      });
      return [{ role: "user", content }];
    }
    if (message.role === "tool") {
      const content = message.content.flatMap((part) =>
        part.type === "tool-result"
          ? [
              {
                type: "tool-result" as const,
                toolCallId: idFor(part.toolCallId),
                toolName: part.toolName,
                output: part.output,
              },
            ]
          : [],
      );
      return content.length > 0 ? [{ role: "tool", content }] : [];
    }
    const content: Exclude<AssistantContent, string> = [];
    for (const part of message.content) {
      if (part.type === "text" && part.text) {
        content.push({ type: "text", text: part.text });
      } else if (part.type === "tool-call") {
        content.push({
          type: "tool-call",
          toolCallId: idFor(part.toolCallId),
          toolName: part.toolName,
          input: plainInput(part.input),
        });
      }
    }
    return content.length > 0 ? [{ role: "assistant", content }] : [];
  });
};

/** The kinds of files a run shows its model. */
const filesIn = (messages: ModelMessage[]) => {
  const types = messages.flatMap((message) =>
    message.role === "user" && typeof message.content !== "string"
      ? message.content.flatMap((part) =>
          part.type === "file" ? [part.mediaType] : [],
        )
      : [],
  );
  return {
    count: types.length,
    pdfs: types.includes("application/pdf"),
    images: types.some((type) => type.startsWith("image")),
  };
};

const estimateTokens = (instructions: string, messages: ModelMessage[]) =>
  (instructions.length +
    JSON.stringify(messages, (key, value: unknown) =>
      key === "image" || key === "data" ? undefined : value,
    ).length) /
  CHARS_PER_TOKEN;

/** What is known of a model that may take over. */
export interface BackupCandidate {
  modelRef: string;
  supportsTools: boolean;
  /** A small local model (see `isSmallModel`). */
  small: boolean;
  contextLimit: number | undefined;
}

/** What the run has and needs, at the point where its model failed. */
export interface RunState {
  modelRef: string;
  reason: SwitchReason;
  /** The run's own model is a small local one too. */
  small: boolean;
  /** How many tools the run works with; 0 for one that only answers. */
  toolCount: number;
  instructions: string;
  /** From `toPortableMessages`; old tool results may be dropped to fit. */
  messages: ModelMessage[];
}

/** Why `backup` can't go on with the run, or null when it can. */
export const backupProblem = (backup: BackupCandidate, run: RunState) => {
  const provider = parseModelRef(backup.modelRef)?.provider;
  const sameProvider = provider === parseModelRef(run.modelRef)?.provider;
  if (backup.modelRef === run.modelRef) return "it is the model that failed";
  // Another model of the same provider can still have room under its own rate
  // limit, but not without credit, nor on an Ollama that isn't running.
  if (
    sameProvider &&
    (run.reason === "no_credit" ||
      (provider === "ollama" && run.reason === "unavailable"))
  ) {
    return `it runs on ${providerName(backup.modelRef)} too`;
  }
  if (run.toolCount > 0 && !backup.supportsTools) return "it can't use tools";
  if (run.toolCount > 0 && backup.small && !run.small) {
    return "it is too small to take over a larger model's work";
  }
  const files = filesIn(run.messages);
  if (files.images && !supportsVision(backup.modelRef)) {
    return "it can't see the images in this thread";
  }
  if (files.pdfs && !supportsPdf(backup.modelRef)) {
    return "it can't read the PDFs in this thread";
  }
  // An unknown window is no reason to hold a model back.
  if (backup.contextLimit !== undefined) {
    dropOldToolResults(run.messages, backup.contextLimit);
    const tokens =
      estimateTokens(run.instructions, run.messages) +
      files.count * TOKENS_PER_FILE +
      run.toolCount * TOKENS_PER_TOOL;
    if (tokens > backup.contextLimit * USABLE_SHARE) {
      return "this thread is too long for it";
    }
  }
  return null;
};
