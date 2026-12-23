import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { FLINT_RULES_PATH } from "../../convex/lib/rules";
import {
  getDoc,
  readFile,
  seedConversation,
  seedMessage,
  seedProject,
} from "./seed";
import { OWNER, setup } from "./setup";

const KEY = "test-internal-key";
const RULE = "Use the Button component, never a plain <button>.";

beforeEach(() => vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY));
afterEach(() => vi.unstubAllEnvs());

const offered = async (files: Record<string, string> = {}) => {
  const env = setup();
  const projectId = await seedProject(env, files);
  const conversationId = await seedConversation(env, projectId);
  const messageId = await seedMessage(env, conversationId, projectId, {
    status: "processing",
    runId: "run_1",
    userId: OWNER,
  });
  await env.t.mutation(api.system.setRuleOffer, {
    internalKey: KEY,
    messageId,
    runId: "run_1",
    rule: RULE,
  });
  return { env, projectId, messageId };
};

describe("suggested rules", () => {
  it("saves nothing until the user says yes", async () => {
    const { env, projectId, messageId } = await offered();
    expect((await getDoc(env, messageId))?.ruleOffer).toEqual({
      rule: RULE,
      status: "open",
    });
    expect(await readFile(env, projectId, FLINT_RULES_PATH)).toBeNull();

    await env.asOwner.mutation(api.conversations.answerRuleOffer, {
      messageId,
      save: true,
    });
    expect(await readFile(env, projectId, FLINT_RULES_PATH)).toContain(
      `- ${RULE}`,
    );
    expect((await getDoc(env, messageId))?.ruleOffer?.status).toBe("saved");
    // A second click, or another tab.
    expect(
      await env.asOwner.mutation(api.conversations.answerRuleOffer, {
        messageId,
        save: true,
      }),
    ).toBeNull();
  });

  it("dismisses without a trace in the project", async () => {
    const { env, projectId, messageId } = await offered();
    await env.asOwner.mutation(api.conversations.answerRuleOffer, {
      messageId,
      save: false,
    });
    expect(await readFile(env, projectId, FLINT_RULES_PATH)).toBeNull();
    expect((await getDoc(env, messageId))?.ruleOffer?.status).toBe("dismissed");
  });

  it("keeps the rules there are, and doesn't repeat one", async () => {
    const existing = `# Project rules\n\n- Use pnpm.\n* ${RULE.toLowerCase()}\n`;
    const { env, projectId, messageId } = await offered({
      [FLINT_RULES_PATH]: existing,
    });
    await env.asOwner.mutation(api.conversations.answerRuleOffer, {
      messageId,
      save: true,
    });
    expect(await readFile(env, projectId, FLINT_RULES_PATH)).toBe(existing);
  });

  it("isn't for people outside the project", async () => {
    const { env, messageId } = await offered();
    await expect(
      env.asStranger.mutation(api.conversations.answerRuleOffer, {
        messageId,
        save: true,
      }),
    ).rejects.toThrow();
  });
});
