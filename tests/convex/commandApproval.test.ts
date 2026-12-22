import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { DEFAULT_ALLOWED_COMMANDS } from "../../src/lib/shell-command";
import { seedConversation, seedMessage, seedProject } from "./seed";
import { setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY));
afterEach(() => vi.unstubAllEnvs());

describe("command approval settings", () => {
  it("runs commands automatically until changed", async () => {
    const env = setup();
    expect(await env.asOwner.query(api.settings.get, {})).toMatchObject({
      commandApproval: "auto",
      allowedCommands: DEFAULT_ALLOWED_COMMANDS,
    });
    await env.asOwner.mutation(api.settings.update, {
      commandApproval: "allowlist",
      allowedCommands: [" npm test ", "npm test"],
    });
    expect(await env.asOwner.query(api.settings.get, {})).toMatchObject({
      commandApproval: "allowlist",
      allowedCommands: ["npm test"],
    });
    expect(
      (await env.asStranger.query(api.settings.get, {})).commandApproval,
    ).toBe("auto");
  });

  it("keeps an emptied list empty and rejects entries it can't match", async () => {
    const env = setup();
    await env.asOwner.mutation(api.settings.update, { allowedCommands: [] });
    expect(
      (await env.asOwner.query(api.settings.get, {})).allowedCommands,
    ).toEqual([]);
    await expect(
      env.asOwner.mutation(api.settings.update, {
        allowedCommands: ["npm test | tee"],
      }),
    ).rejects.toThrow(/plain command/);
    await expect(
      env.asOwner.mutation(api.settings.update, {
        allowedCommands: Array.from({ length: 51 }, (_, i) => `cmd${i}`),
      }),
    ).rejects.toThrow(/at most 50/);
  });

  it("adds only the parts of a command that weren't allowed", async () => {
    const env = setup();
    await env.asOwner.mutation(api.settings.update, {
      allowedCommands: ["npm test"],
    });
    const allow = (command: string) =>
      env.asOwner.mutation(api.settings.allowCommand, { command });
    await allow("npm ci && npm test");
    await allow("npm ci");
    expect(
      (await env.asOwner.query(api.settings.get, {})).allowedCommands,
    ).toEqual(["npm test", "npm ci"]);
    await expect(allow("npm test | sh")).rejects.toThrow(/allow list/);
    await expect(
      env.t.mutation(api.settings.allowCommand, { command: "ls" }),
    ).rejects.toThrow();
  });

  it("shows a command on the approval card", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    const messageId = await seedMessage(env, conversationId, projectId, {
      status: "processing",
      runId: "run",
    });
    await env.t.mutation(api.mcp.requestApproval, {
      internalKey: KEY,
      messageId,
      runId: "run",
      kind: "command",
      server: "Flint",
      tool: "runCommand",
      args: "npm ci",
    });
    const message = await env.t.run((ctx) => ctx.db.get(messageId));
    expect(message?.questions).toMatchObject({
      items: [{ question: "Run this command?" }],
      approval: { kind: "command", args: "npm ci" },
    });
  });
});
