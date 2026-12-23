import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getDoc, seedConversation, seedMessage, seedProject } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";
const FROM = "openai:gpt-5.4";
const TO = "google:gemini-3.8-flash";
const USED = { inputTokens: 100, outputTokens: 10, costUsd: 0.5 };

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});

const running = async () => {
  const env = setup();
  const projectId = await seedProject(env);
  const threadId = await seedConversation(env, projectId);
  const messageId = await seedMessage(env, threadId, projectId, {
    status: "processing",
    runId: "run",
    modelId: FROM,
    content: "Half a sente",
    usage: USED,
    contextTokens: 5,
  });
  return { env, projectId, threadId, messageId };
};

const switchModel = (
  env: ReturnType<typeof setup>,
  messageId: Id<"messages">,
  fields: { runId?: string; usage?: typeof USED } = {},
) =>
  env.t.mutation(api.system.switchModel, {
    internalKey: KEY,
    messageId,
    runId: "run",
    to: TO,
    reason: "no_credit",
    content: "",
    reasoning: "",
    contextLimit: 1000,
    ...fields,
  });

const usageByModel = async (env: ReturnType<typeof setup>) => {
  const summary = await env.asOwner.query(api.usage.summary, {});
  return Object.fromEntries(
    summary!.models.map((row) => [row.modelId, [row.inputTokens, row.costUsd]]),
  );
};

describe("switching a run to the backup model", () => {
  it("counts each model's own usage once", async () => {
    const { env, threadId, messageId } = await running();
    expect(await switchModel(env, messageId, { usage: USED })).toBe(true);
    // The step ran again after its answer was lost.
    expect(await switchModel(env, messageId, { usage: USED })).toBe(true);

    const reply = await getDoc(env, messageId);
    expect(reply).toMatchObject({
      modelId: TO,
      modelSwitch: { from: FROM, to: TO, reason: "no_credit", usage: USED },
      content: "",
      contextLimit: 1000,
    });
    expect(reply?.usage).toBeUndefined();
    expect(reply?.contextTokens).toBeUndefined();

    await env.t.mutation(api.system.finishMessage, {
      internalKey: KEY,
      messageId,
      runId: "run",
      status: "completed",
      usage: { inputTokens: 40, outputTokens: 4, costUsd: 0.25 },
    });
    expect(await usageByModel(env)).toEqual({
      [FROM]: [100, 0.5],
      [TO]: [40, 0.25],
    });
    // The status bar adds both up.
    const latest = await env.asOwner.query(api.conversations.latestReply, {
      conversationId: threadId,
    });
    expect(latest?.modelSwitch?.usage).toEqual(USED);
  });

  it("counts the first model's usage for a run stopped later", async () => {
    const { env, threadId, messageId } = await running();
    await switchModel(env, messageId, { usage: USED });
    await env.t.mutation(api.system.cancelProcessingMessages, {
      internalKey: KEY,
      conversationId: threadId,
    });
    expect((await getDoc(env, messageId))?.status).toBe("cancelled");
    expect(await usageByModel(env)).toEqual({ [FROM]: [100, 0.5] });
  });

  it("does nothing for a stopped or superseded run", async () => {
    const { env, messageId } = await running();
    expect(await switchModel(env, messageId, { runId: "other" })).toBe(false);
    expect((await getDoc(env, messageId))?.modelSwitch).toBeUndefined();
  });

  it("starts a retry without the switch", async () => {
    const { env, messageId } = await running();
    await switchModel(env, messageId);
    await env.t.mutation(api.system.finishMessage, {
      internalKey: KEY,
      messageId,
      runId: "run",
      status: "failed",
    });
    const project = await getDoc(
      env,
      (await getDoc(env, messageId))!.projectId,
    );
    await env.t.mutation(api.system.resetMessageForRetry, {
      internalKey: KEY,
      messageId,
      userId: project!.ownerId,
    });
    expect((await getDoc(env, messageId))?.modelSwitch).toBeUndefined();
  });
});

describe("the backup model setting", () => {
  it("is off until picked, and can be turned off again", async () => {
    const { asOwner } = setup();
    const saved = async () =>
      (await asOwner.query(api.settings.get, {})).backupModel;
    expect(await saved()).toBeNull();
    await asOwner.mutation(api.settings.update, { backupModel: TO });
    expect(await saved()).toBe(TO);
    await expect(
      asOwner.mutation(api.settings.update, { backupModel: "nonsense" }),
    ).rejects.toThrow(/Backup model/);
    await asOwner.mutation(api.settings.update, { backupModel: null });
    expect(await saved()).toBeNull();
  });
});

describe("isCompared", () => {
  it("holds until one try is left", async () => {
    const { env, projectId, threadId } = await running();
    const compared = (conversationId: Id<"conversations">) =>
      env.t.query(api.system.isCompared, { internalKey: KEY, conversationId });
    expect(await compared(threadId)).toBe(false);

    const comparisonId = "comparison-1";
    const first = await seedConversation(env, projectId, { comparisonId });
    // The other try is about to be created.
    expect(await compared(first)).toBe(true);
    const second = await seedConversation(env, projectId, { comparisonId });
    expect(await compared(first)).toBe(true);
    await env.t.run((ctx) => ctx.db.patch(second, { deletedAt: Date.now() }));
    expect(await compared(first)).toBe(false);
  });
});
