import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seedConversation, seedMessage, seedProject } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

type Env = ReturnType<typeof setup>;
type ThreadId = Id<"conversations">;

const EDITOR = "user_editor";
const server = vi.hoisted(() => ({ t: null as unknown }));

vi.mock("server-only", () => ({}));
// The Next.js server's calls go to the test backend.
vi.mock("@/lib/convex-server", () => ({
  convex: {
    query: (...args: unknown[]) =>
      (server.t as { query: (...a: unknown[]) => unknown }).query(...args),
  },
  getInternalKey: () => "internal-key",
}));

const copy = async (id: ThreadId, userId = OWNER) => {
  const { copyThread } = await import("@/features/sharing/server/copy-thread");
  return copyThread(userId, id);
};

let env: Env;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", "internal-key");
  vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  env = setup();
  server.t = env.t;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const seed = async (files: Record<string, string> = {}) => {
  const projectId = await seedProject(env, files);
  const threadId = await seedConversation(env, projectId, { title: "Login" });
  const say = (fields: Parameters<typeof seedMessage>[3]) => {
    vi.advanceTimersByTime(10);
    return seedMessage(env, threadId, projectId, fields);
  };
  const ask = (content: string, userId = OWNER) =>
    say({ role: "user", content, userId, status: undefined });
  return { projectId, threadId, say, ask };
};

const join = async (projectId: Id<"projects">) => {
  const token = await env.asOwner.mutation(api.members.createInvite, {
    projectId,
    role: "viewer",
  });
  const client = env.t.withIdentity({ subject: EDITOR, name: "Ada Lovelace" });
  await client.mutation(api.members.accept, { token });
  return client;
};

describe("copying a thread", () => {
  it("has every prompt and reply in order, over several pages", async () => {
    const { threadId, say, ask } = await seed();
    for (let n = 0; n < 55; n++) {
      await ask(`ask ${n}`);
      await say({ content: `answer ${n}`, modelId: "openai:gpt-5.5" });
    }
    const { title, turns } = await copy(threadId);
    expect(title).toBe("Login");
    expect(turns).toHaveLength(110);
    expect(turns.map(({ text }) => text).slice(-3)).toEqual([
      "answer 53",
      "ask 54",
      "answer 54",
    ]);
    expect(turns[0].at).toBeLessThan(turns[1].at);
  });

  it("leaves out what tools did, and says how a reply ended", async () => {
    const { threadId, say, ask } = await seed();
    await ask("Go");
    await say({
      content: "",
      toolActivity: [
        {
          tool: "runCommand",
          summary: "Ran printenv",
          status: "ok",
        },
      ],
    });
    await say({ content: "Half", status: "cancelled" });
    await say({ content: "", status: "failed", error: "No credit" });
    await say({ content: "", status: "processing" });
    const { turns } = await copy(threadId);
    expect(JSON.stringify(turns)).not.toContain("printenv");
    expect(turns.map(({ outcome }) => outcome)).toEqual([
      "completed",
      "stopped",
      "failed",
      "running",
    ]);
    expect(turns[2].error).toBe("No credit");
  });

  it("names the others, and is for people in the project only", async () => {
    const { projectId, threadId, ask } = await seed();
    const asOther = await join(projectId);
    await ask("Mine");
    await ask("Hers", EDITOR);
    await ask("Old", "user_gone");
    const authors = async (userId: string) =>
      (await copy(threadId, userId)).turns.map(({ author }) => author);
    expect(await authors(OWNER)).toEqual([
      null,
      "Ada Lovelace",
      "Someone who left",
    ]);
    expect(await authors(EDITOR)).toEqual(["Owner", null, "Someone who left"]);
    expect(await asOther.query(api.members.myName, {})).toBe("Ada Lovelace");

    await expect(copy(threadId, STRANGER)).rejects.toThrow("Thread not found");
    await env.asOwner.mutation(api.conversations.remove, { id: threadId });
    await expect(copy(threadId)).rejects.toThrow("Thread not found");
  });

  it("refuses calls without the server's key", async () => {
    const { threadId } = await seed();
    const args = {
      internalKey: "wrong",
      userId: OWNER,
      conversationId: threadId,
    };
    await expect(
      env.t.query(api.threadSharing.readable, args),
    ).rejects.toThrow();
    await expect(
      env.t.query(api.threadSharing.readableMessages, { ...args, after: 0 }),
    ).rejects.toThrow();
  });

  it("takes secrets out, the project's own for its owner only", async () => {
    // A value with no telling shape or name, known only from `.env`.
    const known = `zebra${randomBytes(6).toString("hex")}`;
    const shaped = `ghp_${randomBytes(18).toString("hex")}`;
    const { projectId, threadId, say, ask } = await seed({
      ".env": `PLACE=${known}\n`,
    });
    await join(projectId);
    await ask(`Use ${known} here`);
    await say({ content: `I used ${shaped}`, modelId: "openai:gpt-5.5" });

    const owners = JSON.stringify(await copy(threadId));
    expect(owners).not.toContain(known);
    expect(owners).not.toContain(shaped);
    expect(owners).toContain("Use [redacted] here");
    // Telling them which text is a secret would let them guess it.
    const others = JSON.stringify(await copy(threadId, EDITOR));
    expect(others).toContain(known);
    expect(others).not.toContain(shaped);
  });
});
