/**
 * Runs the agent's Inngest function against fake models. Step replay is
 * imitated (each pass runs one new step, finished ones come from memory), so
 * a tool that ran twice or a step that changed on replay shows.
 */
import { APICallError } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

export const MAX_ATTEMPTS = 3;
/** Times a model is asked within one attempt (see `model-retry.ts`). */
export const TRIES = 3;

export const apiError = (statusCode: number, message = "failed") =>
  new APICallError({
    message,
    statusCode,
    url: "https://api.test",
    requestBodyValues: {},
    isRetryable: false,
  });

interface Call {
  name: string;
  input: unknown;
}

export type Turn =
  | { text: string }
  /** Deletes this file, with parts only the first model can read. */
  | { edit: string }
  | { calls: Call[] }
  | Error;

const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};

const signed = { anthropic: { signature: "SIGNATURE" } };

const chunksOf = (turn: Exclude<Turn, Error>) => {
  if ("text" in turn) {
    return [
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: turn.text },
      { type: "text-end", id: "t" },
    ];
  }
  if ("calls" in turn) {
    return turn.calls.map(({ name, input }, index) => ({
      type: "tool-call",
      toolCallId: `call-${index}`,
      toolName: name,
      input: JSON.stringify(input),
    }));
  }
  return [
    { type: "reasoning-start", id: "r" },
    { type: "reasoning-delta", id: "r", delta: "hidden thought" },
    { type: "reasoning-end", id: "r", providerMetadata: signed },
    {
      type: "tool-call",
      toolCallId: `toolu:${turn.edit}`,
      toolName: "deleteFiles",
      input: JSON.stringify({ paths: [turn.edit] }),
      providerMetadata: signed,
    },
  ];
};

type Prompt = MockLanguageModelV4["doStreamCalls"][number]["prompt"];

/** A model that answers with what `next` picks for the prompt it gets. */
const answering = (next: (prompt: Prompt) => Turn) =>
  new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const turn = next(prompt);
      if (turn instanceof Error) throw turn;
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            ...chunksOf(turn),
            {
              type: "finish",
              usage,
              finishReason: {
                unified: "text" in turn ? "stop" : "tool-calls",
                raw: undefined,
              },
            },
          ] as never[],
        }),
      };
    },
  });

/** A model that takes `turns` in order; its last one repeats. */
export const model = (...turns: Turn[]) => {
  let call = 0;
  return answering(() => turns[Math.min(call++, turns.length - 1)]);
};

/**
 * A model that agents share: `scripts` has the turns of each helper under its
 * title, and those of the agent itself under "main".
 */
export const sharedModel = (scripts: Record<string, Turn[]>) =>
  answering((prompt) => {
    const task = JSON.stringify(prompt.find(({ role }) => role === "user"));
    const title = Object.keys(scripts).find((name) =>
      task.includes(`# ${name}\\n`),
    );
    const turns = scripts[title ?? "main"];
    const done = prompt.filter(({ role }) => role === "assistant").length;
    return turns[Math.min(done, turns.length - 1)];
  });

type Handler = (ctx: unknown) => Promise<unknown>;

/** Runs the function as Inngest does: one new step per pass, with retries. */
export const runAgent = async (agent: unknown, modelRef: string) => {
  const handler = (agent as { fn: Handler }).fn;
  /** The steps a pass found it could run at once. */
  const together: string[][] = [];
  const memory = new Map<string, { value?: unknown; error?: Error }>();
  let attempt = 0;
  /** Failures that Inngest would wait after, a while longer each time. */
  let retried = 0;
  for (let pass = 0; pass < 1000; pass++) {
    let resume!: () => void;
    const stepped = new Promise<"stepped">((resolve) => {
      resume = () => resolve("stepped");
    });
    let ranOne = false;
    const ready: string[] = [];
    together.push(ready);
    const step = {
      run: async (id: string, fn: () => unknown) => {
        const known = memory.get(id);
        if (known?.error) throw known.error;
        if (known) return known.value;
        ready.push(id);
        if (ranOne) return new Promise(() => {});
        ranOne = true;
        try {
          const value = await fn();
          memory.set(id, { value: JSON.parse(JSON.stringify(value ?? null)) });
          attempt = 0;
        } catch (error) {
          const final =
            (error as Error).name === "NonRetriableError" ||
            ++attempt >= MAX_ATTEMPTS;
          if (final) {
            // Only the message survives the trip through Inngest.
            memory.set(id, { error: new Error((error as Error).message) });
            attempt = 0;
          } else retried += 1;
        }
        resume();
        return new Promise(() => {});
      },
      sendEvent: async () => undefined,
      waitForEvent: async () => null,
    };
    const ended = await Promise.race([
      stepped,
      handler({
        event: {
          data: {
            messageId: "m",
            runId: "r",
            conversationId: "c",
            projectId: "p",
            userId: "u",
            modelRef,
          },
        },
        step,
        attempt,
        maxAttempts: MAX_ATTEMPTS,
      }),
    ]);
    if (ended !== "stepped") {
      return { ended, steps: [...memory.keys()], together, retried };
    }
  }
  throw new Error("The run never ended");
};
