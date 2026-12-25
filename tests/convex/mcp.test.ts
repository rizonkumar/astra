import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MCP_APPROVE } from "../../convex/lib/mcp";
import { seedConversation, seedMessage, seedProject } from "./seed";
import { OWNER, setup } from "./setup";

type Env = ReturnType<typeof setup>;

const KEY = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const addServer = (
  env: Env,
  fields: Partial<{
    name: string;
    scope: "all" | "projects";
    projectIds: Id<"projects">[];
    encryptedHeaders: string;
  }> = {},
) =>
  env.t.mutation(api.mcp.createForServer, {
    internalKey: KEY,
    ownerId: OWNER,
    name: fields.name ?? "Docs",
    url: "https://mcp.example.com/mcp",
    transport: "http",
    encryptedHeaders: fields.encryptedHeaders,
    headerHints: fields.encryptedHeaders
      ? [{ name: "Authorization", hint: "abcd" }]
      : [],
    scope: fields.scope ?? "all",
    projectIds: fields.projectIds ?? [],
  });

describe("mcp servers", () => {
  it("lists servers without their encrypted headers", async () => {
    const env = setup();
    await addServer(env, { encryptedHeaders: "v1:secret" });
    const [server] = await env.asOwner.query(api.mcp.list, {});
    expect(server).toMatchObject({
      name: "Docs",
      enabled: true,
      askBeforeRunning: true,
      headerHints: [{ name: "Authorization", hint: "abcd" }],
    });
    expect(JSON.stringify(server)).not.toContain("v1:secret");
    expect(await env.asStranger.query(api.mcp.list, {})).toEqual([]);
  });

  it("refuses a name whose tool prefix clashes", async () => {
    const env = setup();
    await addServer(env, { name: "My Docs" });
    await expect(addServer(env, { name: "my-docs" })).rejects.toThrow(
      /already have a server/,
    );
  });

  it("only lets the owner change or remove a server", async () => {
    const env = setup();
    const serverId = await addServer(env);
    await expect(
      env.asStranger.mutation(api.mcp.setEnabled, { serverId, enabled: false }),
    ).rejects.toThrow(/not found/);
    await expect(
      env.asStranger.mutation(api.mcp.remove, { serverId }),
    ).rejects.toThrow(/not found/);
    await env.asOwner.mutation(api.mcp.remove, { serverId });
    expect(await env.asOwner.query(api.mcp.list, {})).toEqual([]);
  });

  it("keeps tool switches and the last check", async () => {
    const env = setup();
    const serverId = await addServer(env);
    await env.t.mutation(api.mcp.recordCheckForServer, {
      internalKey: KEY,
      serverId,
      tools: [
        { name: "echo", readOnly: true },
        { name: "add_note", description: "Saves a note", readOnly: false },
      ],
    });
    await env.asOwner.mutation(api.mcp.setToolEnabled, {
      serverId,
      tool: "add_note",
      enabled: false,
    });
    const [server] = await env.asOwner.query(api.mcp.list, {});
    expect(server.tools?.map((tool) => tool.name)).toEqual([
      "echo",
      "add_note",
    ]);
    expect(server.disabledTools).toEqual(["add_note"]);
    expect(server.lastError).toBeNull();

    await env.t.mutation(api.mcp.recordCheckForServer, {
      internalKey: KEY,
      serverId,
      error: "Couldn't reach the server.",
    });
    const [failed] = await env.asOwner.query(api.mcp.list, {});
    expect(failed.lastError).toBe("Couldn't reach the server.");
    // The last good tool list stays.
    expect(failed.tools).toHaveLength(2);
  });
});

describe("servers for a run", () => {
  it("applies the switch, the project scope and the thread's choice", async () => {
    const env = setup();
    const projectA = await seedProject(env);
    const projectB = await seedProject(env);
    const everywhere = await addServer(env, { name: "Everywhere" });
    await addServer(env, {
      name: "Only B",
      scope: "projects",
      projectIds: [projectB],
    });
    const off = await addServer(env, { name: "Off" });
    await env.asOwner.mutation(api.mcp.setEnabled, {
      serverId: off,
      enabled: false,
    });
    const thread = await seedConversation(env, projectA);

    const names = async (
      projectId: Id<"projects">,
      conversationId: Id<"conversations">,
    ) =>
      (
        await env.t.query(api.mcp.forRun, {
          internalKey: KEY,
          ownerId: OWNER,
          projectId,
          conversationId,
        })
      ).map((server) => server.name);

    expect(await names(projectA, thread)).toEqual(["Everywhere"]);
    const threadB = await seedConversation(env, projectB);
    expect(await names(projectB, threadB)).toEqual(["Everywhere", "Only B"]);

    await env.asOwner.mutation(api.mcp.setThreadServer, {
      conversationId: thread,
      serverId: everywhere,
      on: false,
    });
    expect(await names(projectA, thread)).toEqual([]);
    const composer = await env.asOwner.query(api.mcp.forThread, {
      projectId: projectA,
      conversationId: thread,
    });
    expect(composer).toMatchObject([{ name: "Everywhere", on: false }]);
    // Another thread in the same project is unaffected.
    const other = await seedConversation(env, projectA);
    expect(await names(projectA, other)).toEqual(["Everywhere"]);
  });

  it("creates a thread with servers already off, so its first run skips them", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const docs = await addServer(env);
    await addServer(env, { name: "Notes" });
    const theirs = await env.t.mutation(api.mcp.createForServer, {
      internalKey: KEY,
      ownerId: "someone-else",
      name: "Theirs",
      url: "https://mcp.example.com/mcp",
      transport: "http",
      headerHints: [],
      scope: "all",
      projectIds: [],
    });
    const conversationId = await env.asOwner.mutation(
      api.conversations.create,
      { projectId, title: "New thread", mcpOff: [docs, docs, theirs] },
    );
    const servers = await env.t.query(api.mcp.forRun, {
      internalKey: KEY,
      ownerId: OWNER,
      projectId,
      conversationId,
    });
    expect(servers.map((server) => server.name)).toEqual(["Notes"]);
    const thread = await env.t.run((ctx) => ctx.db.get(conversationId));
    // Duplicates and other people's servers are dropped.
    expect(thread?.mcpOff).toEqual([docs]);
  });

  it("refuses scoping to someone else's project", async () => {
    const env = setup();
    const serverId = await addServer(env);
    const theirs = await env.asStranger.mutation(
      api.localImport.createProject,
      {
        name: "Theirs",
      },
    );
    await expect(
      env.asOwner.mutation(api.mcp.setScope, {
        serverId,
        scope: "projects",
        projectIds: [theirs],
      }),
    ).rejects.toThrow(/Project not found/);
  });
});

describe("unreachable servers and local models", () => {
  const forRun = (
    env: Env,
    projectId: Id<"projects">,
    conversationId: Id<"conversations">,
    localModel = false,
  ) =>
    env.t.query(api.mcp.forRun, {
      internalKey: KEY,
      ownerId: OWNER,
      projectId,
      conversationId,
      localModel,
    });
  const failRun = (env: Env, serverId: Id<"mcpServers">) =>
    env.t.mutation(api.mcp.recordCheckForServer, {
      internalKey: KEY,
      serverId,
      error: "Couldn't reach the server.",
      fromRun: true,
    });

  it("pauses a server after 3 runs in a row couldn't reach it", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const thread = await seedConversation(env, projectId);
    const serverId = await addServer(env);

    expect(await failRun(env, serverId)).toEqual({ paused: false });
    // A failed test from Settings doesn't count toward pausing.
    await env.t.mutation(api.mcp.recordCheckForServer, {
      internalKey: KEY,
      serverId,
      error: "Couldn't reach the server.",
    });
    expect(await failRun(env, serverId)).toEqual({ paused: false });
    expect(await forRun(env, projectId, thread)).toHaveLength(1);
    expect(await failRun(env, serverId)).toEqual({ paused: true });

    expect(await forRun(env, projectId, thread)).toEqual([]);
    const [listed] = await env.asOwner.query(api.mcp.list, {});
    expect(listed).toMatchObject({ paused: true, failedRuns: 3 });
    const [composer] = await env.asOwner.query(api.mcp.forThread, {
      projectId,
      conversationId: thread,
    });
    expect(composer).toMatchObject({ paused: true });

    // Retry: a test that connects un-pauses it.
    await env.t.mutation(api.mcp.recordCheckForServer, {
      internalKey: KEY,
      serverId,
      tools: [{ name: "echo", readOnly: true }],
    });
    const [retried] = await env.asOwner.query(api.mcp.list, {});
    expect(retried).toMatchObject({
      paused: false,
      failedRuns: 0,
      lastError: null,
    });
    expect(await forRun(env, projectId, thread)).toHaveLength(1);
  });

  it("new headers give a paused server another try", async () => {
    const env = setup();
    const serverId = await addServer(env);
    for (let run = 0; run < 3; run++) await failRun(env, serverId);
    const save = (headers: object) =>
      env.t.mutation(api.mcp.updateForServer, {
        internalKey: KEY,
        ownerId: OWNER,
        serverId,
        name: "Docs",
        url: server.url,
        transport: server.transport,
        scope: "all",
        projectIds: [],
        ...headers,
      });
    const read = async () => (await env.asOwner.query(api.mcp.list, {}))[0];
    const server = await read();

    await save({});
    expect(await read()).toMatchObject({ paused: true });
    await save({ encryptedHeaders: "v1:new", headerHints: [] });
    expect(await read()).toMatchObject({ paused: false, lastError: null });
  });

  it("a success resets the count, and switching it back on un-pauses it", async () => {
    const env = setup();
    const serverId = await addServer(env);
    await failRun(env, serverId);
    await failRun(env, serverId);
    await env.t.mutation(api.mcp.recordCheckForServer, {
      internalKey: KEY,
      serverId,
      tools: [],
    });
    expect(await failRun(env, serverId)).toEqual({ paused: false });

    await failRun(env, serverId);
    expect(await failRun(env, serverId)).toEqual({ paused: true });
    await env.asOwner.mutation(api.mcp.setEnabled, {
      serverId,
      enabled: false,
    });
    await env.asOwner.mutation(api.mcp.setEnabled, { serverId, enabled: true });
    const [server] = await env.asOwner.query(api.mcp.list, {});
    expect(server).toMatchObject({ paused: false, failedRuns: 0 });
  });

  it("keeps servers from local models unless allowed", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const thread = await seedConversation(env, projectId);
    const serverId = await addServer(env);

    const [fresh] = await env.asOwner.query(api.mcp.list, {});
    expect(fresh.useWithLocalModels).toBe(false);
    expect(await forRun(env, projectId, thread, true)).toEqual([]);
    expect(await forRun(env, projectId, thread, false)).toHaveLength(1);

    await env.asOwner.mutation(api.mcp.setUseWithLocalModels, {
      serverId,
      use: true,
    });
    expect(await forRun(env, projectId, thread, true)).toHaveLength(1);
    await expect(
      env.asStranger.mutation(api.mcp.setUseWithLocalModels, {
        serverId,
        use: false,
      }),
    ).rejects.toThrow(/not found/);
  });
});

describe("approvals", () => {
  it("shows an approval card that answers like askUser", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    const messageId = await seedMessage(env, conversationId, projectId, {
      status: "processing",
      runId: "run",
    });

    const shown = await env.t.mutation(api.mcp.requestApproval, {
      internalKey: KEY,
      messageId,
      runId: "run",
      server: "Test notes",
      tool: "add_note",
      args: '{ "note": "hi" }',
    });
    expect(shown).toBe(true);

    const accepted = await env.t.mutation(api.system.answerQuestions, {
      internalKey: KEY,
      messageId,
      answers: [MCP_APPROVE],
    });
    expect(accepted).toBe(true);
    const message = await env.t.run((ctx) => ctx.db.get(messageId));
    expect(message?.questions).toMatchObject({
      approval: { tool: "add_note", server: "Test notes" },
      answers: [MCP_APPROVE],
    });
  });

  it("does nothing for a stale run", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const conversationId = await seedConversation(env, projectId);
    const messageId = await seedMessage(env, conversationId, projectId, {
      status: "processing",
      runId: "new-run",
    });
    expect(
      await env.t.mutation(api.mcp.requestApproval, {
        internalKey: KEY,
        messageId,
        runId: "old-run",
        server: "Test notes",
        tool: "add_note",
        args: "{}",
      }),
    ).toBe(false);
  });
});
