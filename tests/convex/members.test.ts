import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getDoc, seedCheckpoint, seedProject } from "./seed";
import { OWNER, setup } from "./setup";

const internalKey = "test-internal-key";
const EDITOR = "user_editor";
const VIEWER = "user_viewer";
const paginationOpts = { numItems: 50, cursor: null };

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", internalKey);
});

type Env = ReturnType<typeof setup>;
type Client = Env["asOwner"];

const invite = async (
  env: Env,
  projectId: Id<"projects">,
  role: "editor" | "viewer",
  subject: string,
) => {
  const token = await env.asOwner.mutation(api.members.createInvite, {
    projectId,
    role,
  });
  const client = env.t.withIdentity({ subject, name: subject });
  await client.mutation(api.members.accept, { token });
  return client;
};

/** A project of OWNER's with an editor, a viewer, and a thread the owner ran. */
const seed = async () => {
  const env = setup();
  const { asOwner, t } = env;
  const projectId = await seedProject(env, { "a.ts": "1", "b.ts": "2" });
  const asEditor = await invite(env, projectId, "editor", EDITOR);
  const asViewer = await invite(env, projectId, "viewer", VIEWER);
  const threadId = await asOwner.mutation(api.conversations.create, {
    projectId,
    title: "Owner's thread",
    onBranch: true,
  });
  const run = (userId: string, conversationId = threadId) =>
    t.mutation(api.system.startExchange, {
      internalKey,
      conversationId,
      userId,
      content: "Do it",
      mode: "agent",
    });
  const files = await asOwner.query(api.files.getFiles, { projectId });
  const fileId = files.find(({ name }) => name === "a.ts")!._id;
  return {
    env,
    t,
    asOwner,
    asEditor,
    asViewer,
    asStranger: env.asStranger,
    projectId,
    threadId,
    fileId,
    run,
  };
};

describe("roles", () => {
  it("lists the threads other people started", async () => {
    const world = await seed();
    const { projectId, asOwner, asEditor } = world;
    await asEditor.mutation(api.conversations.create, {
      projectId,
      title: "Editor's thread",
    });
    const titles = async (as: Client) =>
      (
        await as.query(api.conversations.listByProject, {
          projectId,
          fromOthers: true,
          paginationOpts,
        })
      ).page.map(({ title }) => title);
    expect(await titles(asOwner)).toEqual(["Editor's thread"]);
    expect(await titles(asEditor)).toEqual(["Owner's thread"]);
  });

  it("allow exactly what each is for", async () => {
    const world = await seed();
    const { env, projectId, threadId, fileId, asOwner } = world;
    const { assistantMessageId: messageId, branchId } = await world.run(OWNER);
    await env.t.mutation(api.system.finishMessage, {
      internalKey,
      messageId,
      status: "completed",
      content: "Done",
    });
    const reply = (await getDoc(env, messageId))!;
    const checkpointId = await seedCheckpoint(env, reply, "a.ts", {
      before: "0",
    });
    const scheduleId = await asOwner.mutation(api.schedules.save, {
      projectId,
      name: "Weekly",
      prompt: "x",
      every: "week",
      weekday: 1,
      minute: 0,
      timeZone: "UTC",
      openPr: false,
    });
    const p = { projectId };
    let made = 0;
    const fresh = () => `new-${made++}`;

    const view: Record<string, (as: Client) => Promise<unknown>> = {
      // Answers null rather than failing, so an open page can close.
      getById: async (as) =>
        expect(
          await as.query(api.projects.getById, { id: projectId }),
        ).not.toBeNull(),
      getFiles: (as) => as.query(api.files.getFiles, p),
      getFile: (as) => as.query(api.files.getFile, { id: fileId }),
      folder: (as) => as.query(api.files.getFolderContents, p),
      search: (as) =>
        as.query(api.search.listEntries, { ...p, paginationOpts }),
      versions: (as) =>
        as.query(api.history.listVersions, { fileId, paginationOpts }),
      threads: (as) =>
        as.query(api.conversations.listByProject, { ...p, paginationOpts }),
      thread: (as) => as.query(api.conversations.getById, { id: threadId }),
      messages: (as) =>
        as.query(api.conversations.listMessages, {
          conversationId: threadId,
          paginationOpts,
        }),
      changes: (as) => as.query(api.checkpoints.listByMessage, { messageId }),
      diff: (as) => as.query(api.checkpoints.getDiff, { checkpointId }),
      branches: (as) => as.query(api.branches.listOpen, p),
      branch: (as) => as.query(api.branches.get, { branchId: branchId! }),
      tasks: (as) => as.query(api.threadBoard.backgroundTasks, p),
      stat: (as) =>
        as.query(api.threadBoard.runStat, { conversationId: threadId }),
    };
    const edit: typeof view = {
      createFile: (as) =>
        as.mutation(api.files.createFile, {
          ...p,
          name: fresh(),
          content: "",
        }),
      createFolder: (as) =>
        as.mutation(api.files.createFolder, { ...p, name: fresh() }),
      updateFile: (as) =>
        as.mutation(api.files.updateFile, { id: fileId, content: fresh() }),
      renameFile: (as) =>
        as.mutation(api.files.renameFile, { id: fileId, newName: fresh() }),
      upload: (as) => as.mutation(api.files.generateUploadUrl, p),
      startThread: (as) =>
        as.mutation(api.conversations.create, { ...p, title: "Mine" }),
      keep: (as) => as.mutation(api.checkpoints.acceptFile, { checkpointId }),
      heartbeat: (as) => as.mutation(api.commands.heartbeat, p),
      queued: (as) => as.query(api.commands.listQueued, p),
      mcp: (as) => as.query(api.mcp.forThread, p),
    };
    const own: typeof view = {
      rename: (as) =>
        as.mutation(api.projects.rename, { id: projectId, name: "x" }),
      settings: (as) =>
        as.mutation(api.projects.updateSettings, {
          id: projectId,
          settings: {},
        }),
      env: (as) => as.query(api.projectEnv.summary, p),
      database: (as) => as.query(api.projectDatabases.summary, p),
      git: (as) => as.query(api.git.status, p),
      deploys: (as) => as.query(api.deployments.list, p),
      publicLink: (as) => as.query(api.sharing.getStatus, p),
      publish: (as) => as.mutation(api.sharing.enable, p),
      schedules: (as) => as.query(api.schedules.list, p),
      pause: (as) =>
        as.mutation(api.schedules.setPaused, { id: scheduleId, paused: true }),
      invites: (as) => as.query(api.members.invites, p),
      invite: (as) =>
        as.mutation(api.members.createInvite, { ...p, role: "editor" }),
      setRole: (as) =>
        as.mutation(api.members.setRole, {
          ...p,
          userId: VIEWER,
          role: "viewer",
        }),
      ownersThread: (as) =>
        as.mutation(api.conversations.rename, { id: threadId, title: "x" }),
    };

    const allowed = async (as: Client, call: (as: Client) => unknown) => {
      try {
        await call(as);
        return true;
      } catch {
        return false;
      }
    };
    const result: Record<string, boolean[]> = {};
    const expected: Record<string, boolean[]> = {};
    for (const [calls, may] of [
      [view, [true, true, true, false]],
      [edit, [true, true, false, false]],
      [own, [true, false, false, false]],
    ] as const) {
      for (const [name, call] of Object.entries(calls)) {
        expected[name] = [...may];
        result[name] = [];
        for (const as of [
          asOwner,
          world.asEditor,
          world.asViewer,
          world.asStranger,
        ]) {
          result[name].push(await allowed(as, call));
        }
      }
    }
    expect(result).toEqual(expected);

    // Deleting is the owner's alone, and closes it to everyone.
    for (const as of [world.asEditor, world.asViewer, world.asStranger]) {
      await expect(
        as.mutation(api.projects.remove, { id: projectId }),
      ).rejects.toThrow();
      await expect(
        as.mutation(api.trash.deleteProject, { id: projectId }),
      ).rejects.toThrow();
    }
    await asOwner.mutation(api.projects.remove, { id: projectId });
    await expect(view.getFiles(world.asEditor)).rejects.toThrow();
    expect(await world.asEditor.query(api.projects.get, {})).toEqual([]);
  });

  it("show shared projects without the owner's public link", async () => {
    const { asOwner, asEditor, asStranger, projectId } = await seed();
    await asOwner.mutation(api.sharing.enable, { projectId });
    const [project] = await asEditor.query(api.projects.get, {});
    expect(project).toMatchObject({ _id: projectId, role: "editor" });
    expect(project.shareToken).toBeUndefined();
    expect(await asStranger.query(api.projects.get, {})).toEqual([]);
    expect(
      await asEditor.query(api.projects.getPartial, { limit: 1 }),
    ).toHaveLength(1);
    // A copy is the copier's own.
    const copy = await asEditor.mutation(api.dashboard.duplicate, {
      id: projectId,
    });
    expect(
      await asEditor.query(api.projects.getById, { id: copy }),
    ).toMatchObject({ role: "owner", ownerId: EDITOR });
  });
});

describe("agent runs of a member", () => {
  it("use their own keys, budget and browser", async () => {
    const { t, asOwner, asEditor, projectId, threadId, run } = await seed();
    const {
      assistantMessageId: messageId,
      runId,
      branchId,
    } = await run(EDITOR);
    const enqueue = () =>
      t.mutation(api.commands.enqueue, {
        internalKey,
        projectId,
        messageId,
        runId,
        branchId: branchId ?? undefined,
        command: "npm test",
      });
    // The owner's tab is open, the editor's isn't.
    await asOwner.mutation(api.commands.heartbeat, { projectId });
    expect(await enqueue()).toEqual({ status: "no_runner" });
    await asEditor.mutation(api.commands.heartbeat, { projectId });
    const queued = await enqueue();
    const { commandId } = queued as { commandId: Id<"commands"> };
    expect(await asOwner.query(api.commands.listQueued, { projectId })).toEqual(
      [],
    );
    expect(
      await asEditor.query(api.commands.listQueued, { projectId }),
    ).toHaveLength(1);
    const claim = (as: Client) =>
      as.mutation(api.commands.claim, { commandId, knowsBranches: true });
    await expect(claim(asOwner)).rejects.toThrow();
    expect(await claim(asEditor)).toBe(true);
    const complete = (userId: string) =>
      t.mutation(api.commands.complete, {
        internalKey,
        userId,
        commandId,
        exitCode: 0,
        output: "ok",
      });
    expect(await complete(OWNER)).toEqual({ result: "not_found" });
    expect(await complete(EDITOR)).toMatchObject({ result: "settled" });

    await t.mutation(api.system.finishMessage, {
      internalKey,
      messageId,
      runId,
      status: "completed",
      content: "Done",
      usage: { inputTokens: 10, outputTokens: 5, costUsd: 1 },
    });
    const paid = await t.run((ctx) => ctx.db.query("usageRuns").collect());
    expect(paid.map(({ ownerId }) => ownerId)).toEqual([EDITOR]);

    // It is still the owner's thread; a retry is on whoever asks for it.
    expect(
      await asOwner.query(api.conversations.getById, { id: threadId }),
    ).toMatchObject({ ownerId: OWNER });
  });

  it("take only images the sender uploaded", async () => {
    const { t, projectId, threadId } = await seed();
    const storageId = await t.run(async (ctx) => {
      const id = await ctx.storage.store(
        new Blob(["png"], { type: "image/png" }),
      );
      await ctx.db.insert("uploads", {
        ownerId: OWNER,
        projectId,
        storageId: id,
        createdAt: Date.now(),
      });
      return id;
    });
    const send = (userId: string) =>
      t.mutation(api.system.startExchange, {
        internalKey,
        conversationId: threadId,
        userId,
        content: "Look",
        mode: "ask",
        attachments: [
          { storageId, mimeType: "image/png", name: "a.png", size: 3 },
        ],
      });
    await expect(send(EDITOR)).rejects.toThrow();
  });

  it("don't start for a viewer or a stranger", async () => {
    const { run } = await seed();
    await expect(run(VIEWER)).rejects.toThrow();
    await expect(run("user_stranger")).rejects.toThrow();
  });
});

describe("leaving", () => {
  it("stops their runs and takes the project out of their lists", async () => {
    const { env, asOwner, asEditor, projectId, run } = await seed();
    const mine = await asEditor.mutation(api.conversations.create, {
      projectId,
      title: "Editor's thread",
    });
    const { assistantMessageId } = await run(EDITOR, mine);
    const lists = async () =>
      (await asEditor.query(api.conversations.listMine, { paginationOpts }))
        .page.length;
    expect(await lists()).toBe(1);

    await asOwner.mutation(api.members.remove, { projectId, userId: EDITOR });
    expect((await getDoc(env, assistantMessageId))?.status).toBe("cancelled");
    expect(await lists()).toBe(0);
    expect(await asEditor.query(api.threadBoard.board, {})).toEqual([]);
    expect(await asEditor.query(api.projects.get, {})).toEqual([]);
    expect(await asEditor.query(api.members.list, { projectId })).toBeNull();
    // The thread stays in the project.
    const { page } = await asOwner.query(api.conversations.listByProject, {
      projectId,
      paginationOpts,
    });
    expect(page.map(({ _id }) => _id)).toContain(mine);

    await invite(env, projectId, "viewer", EDITOR);
    expect(await lists()).toBe(1);
    await asEditor.mutation(api.members.leave, { projectId });
    expect(await lists()).toBe(0);
  });

  it("isn't for the owner; becoming a viewer stops runs too", async () => {
    const { env, asOwner, asEditor, projectId, run } = await seed();
    await expect(
      asOwner.mutation(api.members.leave, { projectId }),
    ).rejects.toThrow();
    const { assistantMessageId } = await run(EDITOR);
    await asOwner.mutation(api.members.setRole, {
      projectId,
      userId: EDITOR,
      role: "viewer",
    });
    expect((await getDoc(env, assistantMessageId))?.status).toBe("cancelled");
    await expect(
      asEditor.mutation(api.files.createFolder, { projectId, name: "x" }),
    ).rejects.toThrow();
  });
});

describe("threads", () => {
  it("are managed by who started them, or the owner", async () => {
    const { asOwner, asEditor, projectId, threadId } = await seed();
    const mine = await asEditor.mutation(api.conversations.create, {
      projectId,
      title: "Mine",
    });
    await expect(
      asEditor.mutation(api.conversations.remove, { id: threadId }),
    ).rejects.toThrow();
    await asEditor.mutation(api.conversations.rename, {
      id: mine,
      title: "Still mine",
    });
    // Deleted by the owner, restored by the owner, back with its starter.
    await asOwner.mutation(api.conversations.remove, { id: mine });
    await expect(
      asEditor.mutation(api.trash.restoreThread, { id: mine }),
    ).rejects.toThrow();
    await asOwner.mutation(api.trash.restoreThread, { id: mine });
    expect(
      await asEditor.query(api.conversations.getById, { id: mine }),
    ).toMatchObject({ ownerId: EDITOR });
  });
});

describe("invites", () => {
  it("expire, can be turned off, and never lower a role", async () => {
    const { env, asOwner, asEditor, projectId } = await seed();
    const { asStranger } = env;
    const create = (role: "editor" | "viewer") =>
      asOwner.mutation(api.members.createInvite, { projectId, role });
    const see = (token: string) =>
      asStranger.query(api.members.invite, { token });

    const viewing = await create("viewer");
    expect(await see(viewing)).toMatchObject({
      projectName: "Test project",
      invitedBy: "Owner",
      role: "viewer",
      currentRole: null,
    });
    await expect(
      env.t.query(api.members.invite, { token: viewing }),
    ).rejects.toThrow();
    await asEditor.mutation(api.members.accept, { token: viewing });
    expect(
      await asEditor.query(api.projects.getById, { id: projectId }),
    ).toMatchObject({ role: "editor" });

    const all = await asOwner.query(api.members.invites, { projectId });
    const { _id } = all.find(({ token }) => token === viewing)!;
    await expect(
      asEditor.mutation(api.members.removeInvite, { id: _id }),
    ).rejects.toThrow();
    await asOwner.mutation(api.members.removeInvite, { id: _id });
    expect(await see(viewing)).toBeNull();

    const late = await create("editor");
    await env.t.run(async (ctx) => {
      const row = await ctx.db
        .query("projectInvites")
        .withIndex("by_token", (q) => q.eq("token", late))
        .unique();
      await ctx.db.patch(row!._id, { expiresAt: Date.now() - 1 });
    });
    expect(await see(late)).toBeNull();
    await expect(
      asStranger.mutation(api.members.accept, { token: late }),
    ).rejects.toThrow();
    expect(await see("nope")).toBeNull();
  });
});

it("shows who else has the project open", async () => {
  const { asOwner, asEditor, asStranger, projectId, fileId } = await seed();
  await asEditor.mutation(api.members.here, { projectId, fileId });
  await asStranger.mutation(api.members.here, { projectId });
  const present = (as: Client) => as.query(api.members.present, { projectId });
  expect(await present(asOwner)).toMatchObject([
    { userId: EDITOR, fileName: "a.ts" },
  ]);
  expect(await present(asEditor)).toEqual([]);
  expect(await present(asStranger)).toEqual([]);
  await asEditor.mutation(api.members.gone, { projectId });
  expect(await present(asOwner)).toEqual([]);
});

it("shares cursors with the people of the project only", async () => {
  const { asOwner, asEditor, asStranger, projectId, fileId } = await seed();
  const place = (line: number) => ({ line, column: 0 });
  const move = (as: Client, line: number) =>
    as.mutation(api.members.moveCursor, {
      fileId,
      anchor: place(line),
      head: place(line),
    });
  const cursors = (as: Client) => as.query(api.members.cursors, { fileId });

  await move(asEditor, 1);
  await move(asEditor, 2);
  await move(asEditor, -1);
  await move(asStranger, 7);
  expect(await cursors(asOwner)).toMatchObject([
    { userId: EDITOR, head: place(2) },
  ]);
  expect(await cursors(asEditor)).toEqual([]);
  expect(await cursors(asStranger)).toEqual([]);

  await asEditor.mutation(api.members.gone, { projectId });
  expect(await cursors(asOwner)).toEqual([]);
});
