import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  seedCheckpoint,
  seedConversation,
  seedMessage,
  seedProject,
  writeFile,
} from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

type Env = ReturnType<typeof setup>;

const KEY = "internal-key";
const server = vi.hoisted(() => ({ t: null as unknown }));

vi.mock("server-only", () => ({}));
// The Next.js server's calls go to the test backend.
vi.mock("@/lib/convex-server", () => ({
  convex: {
    query: (...args: unknown[]) =>
      (server.t as { query: (...a: unknown[]) => unknown }).query(...args),
    mutation: (...args: unknown[]) =>
      (server.t as { mutation: (...a: unknown[]) => unknown }).mutation(
        ...args,
      ),
  },
  getInternalKey: () => "internal-key",
}));

const publish = async (
  conversationId: Id<"conversations">,
  userId: string = OWNER,
) => {
  const { publishThread } =
    await import("@/features/sharing/server/publish-thread");
  return publishThread(userId, conversationId);
};

const encrypt = async (value: unknown) => {
  const { encryptSecret } = await import("@/lib/crypto");
  return encryptSecret(
    typeof value === "string" ? value : JSON.stringify(value),
  );
};

/** Everything a visitor can get with the link, as one text. */
const readPublic = async ({ t }: Env, token: string) => {
  const shared = await t.query(api.threadSharing.getShared, { token });
  if (!shared) return null;
  const { version } = shared;
  const { page: turns } = await t.query(api.threadSharing.listTurns, {
    token,
    version,
    paginationOpts: { numItems: 100, cursor: null },
  });
  const diffs = [];
  for (const { order, turn } of turns) {
    if (turn.role !== "assistant") continue;
    for (const { path } of turn.files) {
      diffs.push(
        await t.query(api.threadSharing.getDiff, {
          token,
          version,
          order,
          path,
        }),
      );
    }
  }
  return { shared, turns, diffs, text: JSON.stringify([shared, turns, diffs]) };
};

const seedThread = async (env: Env) => {
  const projectId = await seedProject(env, { "src/a.ts": "one\ntwo" });
  const threadId = await seedConversation(env, projectId, { title: "Add a" });
  await seedMessage(env, threadId, projectId, {
    role: "user",
    content: "Please add a",
    status: undefined,
  });
  const replyId = await seedMessage(env, threadId, projectId, {
    content: "I added a",
  });
  // Rows get times a little apart; the snapshot starts after them.
  vi.advanceTimersByTime(100);
  return { projectId, threadId, replyId };
};

const rows = ({ t }: Env) =>
  t.run(async (ctx) => {
    const counts = [];
    for (const table of [
      "threadShares",
      "sharedTurns",
      "sharedDiffs",
    ] as const) {
      counts.push((await ctx.db.query(table).collect()).length);
    }
    return counts;
  });

let env: Env;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
  vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  env = setup();
  server.t = env.t;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const settle = () => env.t.finishAllScheduledFunctions(vi.runAllTimers);

describe("a thread's public link", () => {
  it("is off until the owner makes it, and shows the thread", async () => {
    const { threadId } = await seedThread(env);
    const status = () =>
      env.asOwner.query(api.threadSharing.getStatus, {
        conversationId: threadId,
      });
    expect(await status()).toEqual({ link: null });

    const token = await publish(threadId);
    expect(token).toMatch(/^[\w-]{24}$/);
    expect((await status())?.link).toMatchObject({ token, outdated: false });
    const page = await readPublic(env, token);
    expect(page?.shared.title).toBe("Add a");
    expect(page?.turns.map(({ turn }) => turn.text)).toEqual([
      "Please add a",
      "I added a",
    ]);
  });

  it("is only for the project's owner", async () => {
    const { projectId, threadId } = await seedThread(env);
    await env.t.run((ctx) =>
      ctx.db.insert("projectMembers", {
        projectId,
        userId: STRANGER,
        name: "Sam Stranger",
        role: "editor",
      }),
    );
    const token = await publish(threadId);
    await expect(publish(threadId, STRANGER)).rejects.toThrow();
    expect(
      await env.asStranger.query(api.threadSharing.getStatus, {
        conversationId: threadId,
      }),
    ).toBeNull();
    await expect(
      env.asStranger.mutation(api.threadSharing.disable, {
        conversationId: threadId,
      }),
    ).rejects.toThrow();
    expect(await readPublic(env, token)).not.toBeNull();
  });

  it("stays a snapshot until it is updated, on the same link", async () => {
    const { projectId, threadId } = await seedThread(env);
    const token = await publish(threadId);
    vi.advanceTimersByTime(1000);
    await seedMessage(env, threadId, projectId, {
      role: "user",
      content: "Said later",
    });
    vi.advanceTimersByTime(100);
    await env.t.run((ctx) => ctx.db.patch(threadId, { updatedAt: Date.now() }));
    expect((await readPublic(env, token))?.text).not.toContain("Said later");
    expect(
      await env.asOwner.query(api.threadSharing.getStatus, {
        conversationId: threadId,
      }),
    ).toMatchObject({ link: { outdated: true } });

    const before = await env.t.query(api.threadSharing.getShared, { token });
    expect(await publish(threadId)).toBe(token);
    expect((await readPublic(env, token))?.text).toContain("Said later");
    // The pages of the old snapshot end, and its rows go.
    const old = await env.t.query(api.threadSharing.listTurns, {
      token,
      version: before!.version,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(old.page).toEqual([]);
    await settle();
    expect(await rows(env)).toEqual([1, 3, 0]);
  });

  it("leaves out a reply that is still being written", async () => {
    const { projectId, threadId } = await seedThread(env);
    await seedMessage(env, threadId, projectId, {
      content: "half a rep",
      status: "processing",
    });
    const token = await publish(threadId);
    expect((await readPublic(env, token))?.turns).toHaveLength(2);
  });

  it("makes no link for an empty thread", async () => {
    const projectId = await seedProject(env);
    const threadId = await seedConversation(env, projectId);
    await expect(publish(threadId)).rejects.toThrow("nothing to share");
    expect(
      await env.asOwner.query(api.threadSharing.getStatus, {
        conversationId: threadId,
      }),
    ).toEqual({ link: null });
    await settle();
    expect(await rows(env)).toEqual([0, 0, 0]);
  });

  it("ends at once when it is turned off; the next one is new", async () => {
    const { threadId } = await seedThread(env);
    const token = await publish(threadId);
    await env.asOwner.mutation(api.threadSharing.disable, {
      conversationId: threadId,
    });
    expect(await readPublic(env, token)).toBeNull();
    const next = await publish(threadId);
    expect(next).not.toBe(token);
    expect(await readPublic(env, token)).toBeNull();
    await settle();
    expect(await rows(env)).toEqual([1, 2, 0]);
  });

  it("isn't brought back by a snapshot that was under way", async () => {
    const { threadId } = await seedThread(env);
    await publish(threadId);
    const args = { internalKey: KEY, userId: OWNER, conversationId: threadId };
    const { shareId, version } = await env.t.mutation(
      api.threadSharing.begin,
      args,
    );
    await env.asOwner.mutation(api.threadSharing.disable, {
      conversationId: threadId,
    });
    await expect(
      env.t.mutation(api.threadSharing.finish, {
        ...args,
        shareId,
        version,
        title: "x",
        publishedAt: 1,
        truncated: false,
      }),
    ).rejects.toThrow("turned off");
  });
});

describe("a deleted thread or project", () => {
  it("isn't served, and comes back only with a link that was on", async () => {
    const { threadId } = await seedThread(env);
    const token = await publish(threadId);
    await env.asOwner.mutation(api.conversations.remove, { id: threadId });
    expect(await readPublic(env, token)).toBeNull();
    await env.asOwner.mutation(api.trash.restoreThread, { id: threadId });
    expect(await readPublic(env, token)).not.toBeNull();

    await env.asOwner.mutation(api.threadSharing.disable, {
      conversationId: threadId,
    });
    await env.asOwner.mutation(api.conversations.remove, { id: threadId });
    await env.asOwner.mutation(api.trash.restoreThread, { id: threadId });
    expect(await readPublic(env, token)).toBeNull();
    expect(
      await env.asOwner.query(api.threadSharing.getStatus, {
        conversationId: threadId,
      }),
    ).toEqual({ link: null });
  });

  it("leaves nothing behind when it is deleted for good", async () => {
    const { projectId, threadId } = await seedThread(env);
    const token = await publish(threadId);
    await env.asOwner.mutation(api.projects.remove, { id: projectId });
    expect(await readPublic(env, token)).toBeNull();
    await env.asOwner.mutation(api.trash.deleteProject, { id: projectId });
    await settle();
    expect(await rows(env)).toEqual([0, 0, 0]);

    const other = await seedThread(env);
    await publish(other.threadId);
    await env.asOwner.mutation(api.conversations.remove, {
      id: other.threadId,
    });
    await env.asOwner.mutation(api.trash.deleteThreadForever, {
      id: other.threadId,
    });
    await settle();
    expect(await rows(env)).toEqual([0, 0, 0]);
  });

  it("goes with the account", async () => {
    const { threadId } = await seedThread(env);
    const token = await publish(threadId);
    await env.t.mutation(api.account.eraseForServer, {
      internalKey: KEY,
      userId: OWNER,
    });
    await settle();
    expect(await readPublic(env, token)).toBeNull();
    expect(await rows(env)).toEqual([0, 0, 0]);
  });
});

describe("what is saved for visitors", () => {
  it("can't have a field that isn't on the list", async () => {
    const { threadId } = await seedThread(env);
    const args = { internalKey: KEY, userId: OWNER, conversationId: threadId };
    const { shareId, version } = await env.t.mutation(
      api.threadSharing.begin,
      args,
    );
    const turn = { role: "user" as const, text: "a", attachments: 0 };
    const add = (extra: object) =>
      env.t.mutation(api.threadSharing.addPart, {
        ...args,
        shareId,
        version,
        turns: [{ order: 0, turn: { ...turn, ...extra } }],
        diffs: [],
      });
    await add({});
    await expect(add({ userId: "u1" })).rejects.toThrow();
  });

  it("has none of the thread's secrets or private details", async () => {
    const { projectId, threadId, replyId } = await seedThread(env);
    const storageId = await env.t.run((ctx) =>
      ctx.storage.store(new Blob(["x"])),
    );
    await env.t.run(async (ctx) => {
      await ctx.db.insert("projectMembers", {
        projectId,
        userId: STRANGER,
        name: "Sam Stranger",
        role: "editor",
      });
      await ctx.db.insert("projectEnv", {
        projectId,
        names: ["PLAIN_LOOKING"],
        encrypted: await encrypt({ PLAIN_LOOKING: "correct-horse-battery" }),
        updatedAt: 1,
      });
    });
    await writeFile(env, projectId, ".env", "OTHER=value-only-in-the-file");
    await seedMessage(env, threadId, projectId, {
      role: "user",
      userId: STRANGER,
      content:
        "Sam Stranger (sam@corp.io) says: use correct-horse-battery and value-only-in-the-file",
      context: {
        paths: ["CANARY_CONTEXT.ts"],
        snippets: [],
      },
      attachments: [
        {
          storageId,
          name: "CANARY_attachment.png",
          mimeType: "image/png",
          size: 1,
        },
      ],
    } as never);
    await env.t.run(async (ctx) => {
      await ctx.db.patch(replyId, {
        content: "Set it to correct-horse-battery ![pic](https://x.io/p.png)",
        reasoning: "CANARY_reasoning",
        modelId: "openai:CANARY_model",
        runId: "CANARY_run",
        toolActivity: [
          {
            tool: "runCommand",
            summary: "Ran echo correct-horse-battery",
            status: "ok",
          },
          {
            tool: "call",
            summary: "CANARY_summary",
            status: "ok",
            mcp: {
              server: "CANARY_server",
              tool: "list_things",
              args: "CANARY_args",
              result: "CANARY_result",
            },
          },
          {
            tool: "readFiles",
            summary: "Read .env.CANARY",
            status: "ok",
            paths: [".env.CANARY"],
          },
          {
            tool: "someNewTool",
            summary: "CANARY_new_tool",
            status: "ok",
          },
          {
            tool: "readFiles",
            summary: "Read CANARY_helper.ts",
            status: "ok",
            paths: ["CANARY_helper.ts"],
            helperId: "CANARY_id",
          },
        ],
        helpers: [
          {
            id: "CANARY_id",
            title: "Look for correct-horse-battery",
            kind: "research",
            status: "completed",
            modelId: "openai:CANARY_helper_model",
            steps: 7,
            usage: [],
            result: "CANARY_report",
            startedAt: 1,
          },
        ],
      });
    });
    const reply = await env.t.run(async (ctx) => (await ctx.db.get(replyId))!);
    await seedCheckpoint(env, reply, "src/a.ts", {
      before: "one",
      finalContent: 'one\nconst key = "correct-horse-battery";\nthree',
    });
    await seedCheckpoint(env, reply, ".env", {
      before: "OLD=an-older-secret-value",
      finalContent: "OTHER=value-only-in-the-file",
    });

    vi.advanceTimersByTime(100);
    const token = await publish(threadId);
    const page = (await readPublic(env, token))!;
    for (const secret of [
      "correct-horse",
      "value-only",
      "an-older",
      "CANARY",
      "Sam",
      "sam@corp",
      "x.io",
      ".env",
      OWNER,
      STRANGER,
      projectId,
      threadId,
      replyId,
      storageId,
    ]) {
      expect(page.text).not.toContain(secret);
    }
    // Not because the page is empty.
    expect(page.turns).toHaveLength(3);
    expect(page.turns[1].turn).toMatchObject({
      work: [
        { kind: "helper", label: "Helper", detail: "Look for [redacted]" },
        { kind: "command", label: "Ran", detail: "echo [redacted]" },
        { kind: "tool", label: "Used", detail: "list_things" },
      ],
      files: [{ path: "src/a.ts", kind: "modified", added: 2, removed: 0 }],
    });
    expect(page.turns[2].turn).toMatchObject({ attachments: 1 });
    expect(page.diffs[0]?.hunks[0].lines).toEqual([
      " one",
      '+const key = "[redacted]";',
      "+three",
    ]);
  });

  it("reads many secret files with long histories within Convex's limits", async () => {
    env = setup({ limits: true });
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    const names = Array.from({ length: 80 }, (_, i) => `.env.${i}`);
    for (const name of names) {
      await env.t.run(async (ctx) => {
        const row = { projectId, content: name.padEnd(25_000, "x") };
        const fileId = await ctx.db.insert("files", {
          ...row,
          name,
          type: "file",
          updatedAt: 0,
        });
        for (let at = 0; at < 12; at++) {
          await ctx.db.insert("fileVersions", {
            ...row,
            fileId,
            source: "user",
            createdAt: at,
          });
        }
      });
    }

    const found: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { secrets: { name: string }[]; next: string | null } =
        await env.t.query(api.threadSharing.sourceSecrets, {
          internalKey: KEY,
          userId: OWNER,
          conversationId,
          of: "files",
          cursor,
        });
      found.push(...page.secrets.map(({ name }) => name));
      cursor = page.next;
    } while (cursor !== null);
    expect(found).toEqual(names);
  });

  it("leaves out a secret file that was renamed, also when it changes later", async () => {
    const { projectId, threadId, replyId } = await seedThread(env);
    const old = "MODE=verbose-mode\nPORT=81";
    const later = "MODE=verbose-mode\nPORT=82";
    const first = await env.t.run(async (ctx) => (await ctx.db.get(replyId))!);
    await seedCheckpoint(env, first, "app/.env", {
      before: old,
      finalContent: null,
    });
    await seedCheckpoint(env, first, "app/settings.txt", {
      existedBefore: false,
      before: undefined,
      finalContent: old,
    });
    const nextId = await seedMessage(env, threadId, projectId, {
      content: "Changed the port",
    });
    const next = await env.t.run(async (ctx) => (await ctx.db.get(nextId))!);
    await seedCheckpoint(env, next, "app/settings.txt", {
      before: old,
      finalContent: later,
    });
    vi.advanceTimersByTime(100);
    const page = (await readPublic(env, await publish(threadId)))!;
    expect(page.diffs).toEqual([]);
    expect(page.text).not.toContain("settings.txt");
    expect(page.text).not.toContain("PORT");
  });

  it("knows keys that are part of a tool server's address", async () => {
    const { threadId, replyId } = await seedThread(env);
    const { urlSecrets } =
      await import("@/features/sharing/server/publish-thread");
    expect(urlSecrets("https://x.io/100%/k3y-in-the-path/mcp")).toContain(
      "k3y-in-the-path",
    );
    await env.t.run(async (ctx) => {
      await ctx.db.insert("mcpServers", {
        ownerId: OWNER,
        name: "Zap",
        url: "https://mcp.zap.dev/s/k3y-in-the-path/mcp",
        transport: "http",
        headerHints: [],
        enabled: true,
        scope: "all",
        projectIds: [],
        askBeforeRunning: true,
        disabledTools: [],
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.patch(replyId, {
        content: "I called https://mcp.zap.dev/s/k3y-in-the-path/mcp",
      });
    });
    const page = await readPublic(env, await publish(threadId));
    expect(page?.text).toContain("I called [redacted]");
    expect(page?.text).not.toContain("k3y-in");
  });

  it("isn't made when the environment variables can't be read", async () => {
    const { projectId, threadId } = await seedThread(env);
    await env.t.run((ctx) =>
      ctx.db.insert("projectEnv", {
        projectId,
        names: ["A"],
        encrypted: "v1:broken",
        updatedAt: 1,
      }),
    );
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    await expect(publish(threadId)).rejects.toThrow("can't read");
    expect(
      await env.asOwner.query(api.threadSharing.getStatus, {
        conversationId: threadId,
      }),
    ).toEqual({ link: null });
  });

  it("drops a snapshot that was never finished", async () => {
    const { threadId } = await seedThread(env);
    const args = { internalKey: KEY, userId: OWNER, conversationId: threadId };
    const { shareId, version } = await env.t.mutation(
      api.threadSharing.begin,
      args,
    );
    await env.t.mutation(internal.threadSharing.dropAbandoned, {
      shareId,
      version,
    });
    await settle();
    expect(await rows(env)).toEqual([0, 0, 0]);
  });
});
