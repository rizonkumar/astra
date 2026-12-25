import { APICallError } from "ai";
import { MockEmbeddingModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isMatch } from "@/lib/code-index/closeness";
import { findEmbeddingModel } from "@/lib/code-index/models";

import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seedProject, writeFile } from "./seed";
import { OWNER, setup, STRANGER } from "./setup";

type Env = ReturnType<typeof setup>;
type Project = Id<"projects">;

const KEY = "test-internal-key";
const MODEL = "openai:text-embedding-3-small";
const SIZE = 768;

const fake = vi.hoisted(() => ({
  t: null as unknown,
  sent: [] as string[],
  calls: 0,
  /** The first call the provider refuses because it is busy. */
  busyFrom: Infinity,
}));

// The real server code, talking to the Convex functions under test.
vi.mock("@/lib/convex-server", () => ({
  getInternalKey: () => "test-internal-key",
  convex: Object.fromEntries(
    (["query", "mutation", "action"] as const).map((kind) => [
      kind,
      (ref: unknown, args: unknown) =>
        (
          fake.t as Record<
            string,
            (ref: unknown, args: unknown) => Promise<unknown>
          >
        )[kind](ref, args),
    ]),
  ),
}));
vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));
vi.mock("@/lib/crypto", () => ({
  decryptSecret: (text: string) => text,
  encryptSecret: (text: string) => text,
}));
vi.mock("@/inngest/client", () => ({
  inngest: { send: vi.fn(), createFunction: vi.fn() },
}));
vi.mock("@/lib/ai/providers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/providers")>()),
  getEnvKey: () => "shared",
}));
vi.mock("@ai-sdk/openai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ai-sdk/openai")>()),
  createOpenAI: () => ({
    embedding: () =>
      new MockEmbeddingModelV4({
        maxEmbeddingsPerCall: 100,
        doEmbed: async ({ values }) => {
          fake.calls += 1;
          if (fake.calls >= fake.busyFrom) throw busy();
          fake.sent.push(...values);
          return {
            embeddings: values.map(toVector),
            usage: { tokens: values.join("").length },
            warnings: [],
          };
        },
      }),
  }),
}));

function busy() {
  return new APICallError({
    message: "slow down",
    url: "",
    requestBodyValues: {},
    statusCode: 429,
    isRetryable: true,
  });
}

/** Texts with the same words get close vectors. */
function toVector(text: string) {
  const vector = new Array<number>(768).fill(0.0001);
  for (const word of text.toLowerCase().match(/[a-z]{4,}/g) ?? []) {
    let hash = 7;
    for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) % 768;
    vector[hash] += 1;
  }
  return vector;
}

const { beginSync, finishSync, syncPart } =
  await import("@/features/code-search/server/sync");
const { searchByMeaning } =
  await import("@/features/code-search/server/search");

const PAY = `/** Handles payments with cards. */
export async function chargeCustomer(amount: number) {
  return await payments.charge({ amount });
}
`;
const MAIL = `export function sendNewsletter(readers: string[]) {
  return readers.map((reader) => mailer.deliver(reader));
}
`;

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
  fake.sent = [];
  fake.calls = 0;
  fake.busyFrom = Infinity;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const open = async (files: Record<string, string>) => {
  const env = setup();
  fake.t = env.t;
  const projectId = await seedProject(env, files);
  return { env, projectId };
};

const turnOn = async (env: Env, projectId: Project) => {
  const indexId = await env.t.mutation(api.codeIndex.start, {
    internalKey: KEY,
    projectId,
    userId: OWNER,
    modelRef: MODEL,
    dimensions: SIZE,
  });
  if (!indexId) throw new Error("not started");
  return indexId;
};

/** Works through an index like the background function does. */
const sync = async (indexId: Id<"codeIndexes">) => {
  let position = await beginSync(indexId);
  if (!position) return "skipped";
  const { syncTo } = position;
  while (position) {
    const result = await syncPart(indexId, position);
    if (result.status !== "next") return result.status;
    position = result.position;
  }
  await finishSync(indexId, syncTo);
  return "ready";
};

const settle = (env: Env) => env.t.finishAllScheduledFunctions(vi.runAllTimers);

const touch = async (env: Env, projectId: Project) => {
  vi.advanceTimersByTime(120_000);
  await env.t.run((ctx) => ctx.db.patch(projectId, { updatedAt: Date.now() }));
};

const edit = async (
  env: Env,
  projectId: Project,
  path: string,
  content: string,
) => {
  await touch(env, projectId);
  return writeFile(env, projectId, path, content);
};

const ask = (
  projectId: Project,
  question = "where are payments handled",
  userId = OWNER,
  branchId?: Id<"branches">,
) => searchByMeaning({ projectId, userId, question, branchId });

const fileId = (env: Env, projectId: Project, name: string) =>
  env.t.run(async (ctx) => {
    const rows = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    return rows.find((row) => row.name === name)!._id;
  });

const rowsOf = (env: Env) =>
  env.t.run(async (ctx) => ({
    files: await ctx.db.query("codeFiles").collect(),
    vectors: await ctx.db.query("codeVectors").collect(),
  }));

describe("building an index", () => {
  it("finds code by meaning, with its lines", async () => {
    const { env, projectId } = await open({
      "src/pay.ts": `\n\n${PAY}`,
      "src/mail.ts": MAIL,
    });
    expect(await sync(await turnOn(env, projectId))).toBe("ready");
    const [first] = await ask(projectId);
    expect(first).toMatchObject({
      path: "src/pay.ts",
      startLine: 3,
      endLine: 6,
      text: PAY.trim(),
    });
    expect(
      await env.asOwner.query(api.codeIndex.status, { projectId }),
    ).toMatchObject({ state: "ready", searchable: true, files: 2, pieces: 2 });
  });

  it("measures results against questions no code answers", async () => {
    const { env, projectId } = await open({
      "src/pay.ts": PAY,
      "src/mail.ts": MAIL,
    });
    await sync(await turnOn(env, projectId));
    const [first, second] = await ask(projectId);
    expect(first.path).toBe("src/pay.ts");
    expect(isMatch(first)).toBe(true);
    expect(isMatch(second)).toBe(false);
    const nothing = await ask(projectId, "weather radar forecast");
    expect(nothing).toHaveLength(2);
    expect(nothing.some(isMatch)).toBe(false);
    // The unrelated questions are sent once, not with every search.
    expect(new Set(fake.sent).size).toBe(fake.sent.length);
  });

  it("never sends secret files, lockfiles or generated code", async () => {
    const { env, projectId } = await open({
      ".env": "PAYMENTS=payments",
      "certs/site.pem": "payments",
      "package-lock.json": "{}",
      "api.gen.ts": PAY,
      "src/mail.ts": MAIL,
    });
    await sync(await turnOn(env, projectId));
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toContain("sendNewsletter");
  });

  it("takes values of environment variables out of what it sends", async () => {
    const value = ["live", "value", "4711"].join("-");
    const { env, projectId } = await open({
      "src/pay.ts": PAY.replace("amount }", `amount, id: "${value}" }`),
    });
    await env.t.mutation(api.projectEnv.setForServer, {
      internalKey: KEY,
      ownerId: OWNER,
      projectId,
      names: ["PAY_ID"],
      encrypted: JSON.stringify({ PAY_ID: value }),
    });
    await sync(await turnOn(env, projectId));
    expect(fake.sent.join()).toContain("chargeCustomer");
    expect(fake.sent.join()).not.toContain(value);
  });

  it("goes on after a failure without paying twice", async () => {
    const { env, projectId } = await open({});
    await env.t.run(async (ctx) => {
      for (let i = 0; i < 150; i++) {
        await ctx.db.insert("files", {
          projectId,
          name: `f${i}.ts`,
          type: "file",
          content: MAIL.replace("sendNewsletter", `send${i}`),
          updatedAt: Date.now(),
        });
      }
    });
    const indexId = await turnOn(env, projectId);
    const position = (await beginSync(indexId))!;
    // The first group of 64 takes two requests; then the provider is busy.
    fake.busyFrom = 3;
    let settled = false;
    const part = syncPart(indexId, position).finally(() => (settled = true));
    while (!settled) await vi.advanceTimersByTimeAsync(1_000);
    expect(await part).toMatchObject({ status: "wait", position, moved: true });
    expect(
      await env.asOwner.query(api.codeIndex.status, { projectId }),
    ).toMatchObject({
      files: 64,
      searchable: false,
      waiting: expect.stringContaining("rate limit"),
    });

    fake.busyFrom = Infinity;
    expect(await sync(indexId)).toBe("ready");
    expect(fake.sent).toHaveLength(150);
    expect(new Set(fake.sent).size).toBe(150);
    expect(
      await env.asOwner.query(api.codeIndex.status, { projectId }),
    ).toMatchObject({ files: 150, searchable: true, waiting: null });
  });

  it("stops at the most pieces a project may have, and says so", async () => {
    vi.stubEnv("FLINT_MAX_INDEX_PIECES", "2");
    const { env, projectId } = await open({
      "a.ts": PAY,
      "b.ts": MAIL,
      "c.ts": `${MAIL}// more`,
    });
    await sync(await turnOn(env, projectId));
    expect(fake.sent).toHaveLength(2);
    expect(
      await env.asOwner.query(api.codeIndex.status, { projectId }),
    ).toMatchObject({ pieces: 2, leftOut: 1 });
  });

  it("takes in what was left out once there is room again", async () => {
    vi.stubEnv("FLINT_MAX_INDEX_PIECES", "2");
    const { env, projectId } = await open({
      "a.ts": MAIL,
      "b.ts": `${MAIL}// more`,
      "src/pay.ts": PAY,
    });
    const indexId = await turnOn(env, projectId);
    await sync(indexId);
    const status = () => env.asOwner.query(api.codeIndex.status, { projectId });
    expect(await status()).toMatchObject({ files: 2, leftOut: 1 });
    // Full: nothing is asked about again.
    await touch(env, projectId);
    expect(await sync(indexId)).toBe("ready");
    expect(fake.sent).toHaveLength(2);

    const id = await fileId(env, projectId, "a.ts");
    await env.asOwner.mutation(api.files.deleteFile, { id });
    await settle(env);
    await touch(env, projectId);
    expect(await sync(indexId)).toBe("ready");
    expect(await status()).toMatchObject({ files: 2, pieces: 2, leftOut: 0 });
    expect((await ask(projectId))[0].path).toBe("src/pay.ts");
  });

  it("stops for a used up budget before it sends anything", async () => {
    const { env, projectId } = await open({ "a.ts": PAY });
    await env.t.run(async (ctx) => {
      await ctx.db.insert("userSettings", {
        ownerId: OWNER,
        providerKeys: [],
        monthlyBudgetUsd: 1,
        stopAtBudget: true,
        updatedAt: 0,
      });
      await ctx.db.insert("usageDaily", {
        ownerId: OWNER,
        day: "2026-06-01",
        projectId,
        modelId: "openai:x",
        runs: 1,
        inputTokens: 1,
        outputTokens: 1,
        costUsd: 2,
        unpricedRuns: 0,
      });
    });
    expect(await sync(await turnOn(env, projectId))).toBe("failed");
    expect(fake.sent).toEqual([]);
  });

  it("counts what it costs once per round, for the owner", async () => {
    const { env, projectId } = await open({ "a.ts": PAY, "b.ts": MAIL });
    await sync(await turnOn(env, projectId));
    const usage = await env.asOwner.query(api.usage.summary, {});
    expect(usage?.totals.runs).toBe(1);
    expect(usage?.totals.inputTokens).toBe(fake.sent.join("").length);
    expect(usage?.totals.costUsd).toBeCloseTo(
      (fake.sent.join("").length * findEmbeddingModel(MODEL)!.price) / 1e6,
      12,
    );
    await ask(projectId);
    const later = await env.asOwner.query(api.usage.summary, {});
    expect(later?.totals.runs).toBe(1);
    expect(later!.totals.inputTokens).toBeGreaterThan(
      usage!.totals.inputTokens,
    );
  });
});

describe("keeping up with edits", () => {
  it("sends only the pieces that changed", async () => {
    const block = (name: string) =>
      `export function ${name}() {\n${`  callSomething("${name}");\n`.repeat(20)}}\n`;
    const before = ["alpha", "beta", "gamma"].map(block).join("\n");
    const { env, projectId } = await open({ "a.ts": before, "b.ts": MAIL });
    const indexId = await turnOn(env, projectId);
    await sync(indexId);
    fake.sent = [];
    await edit(env, projectId, "a.ts", before.replaceAll("beta", "payments"));
    await sync(indexId);
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toContain("payments");
    const { vectors } = await rowsOf(env);
    expect(vectors).toHaveLength(4);
  });

  it("finds added files, and ones back from the trash", async () => {
    const { env, projectId } = await open({ "src/pay.ts": PAY, "b.ts": MAIL });
    const indexId = await turnOn(env, projectId);
    await sync(indexId);
    await touch(env, projectId);
    const id = await fileId(env, projectId, "pay.ts");
    await env.asOwner.mutation(api.files.deleteFile, { id });
    await settle(env);
    expect((await rowsOf(env)).vectors).toHaveLength(1);
    expect((await ask(projectId)).map((hit) => hit.path)).toEqual(["b.ts"]);

    await touch(env, projectId);
    const [entry] = await env.t.run((ctx) =>
      ctx.db.query("fileTrash").collect(),
    );
    await env.asOwner.mutation(api.trash.restoreFile, { id: entry._id });
    await touch(env, projectId);
    await sync(indexId);
    expect((await ask(projectId))[0].path).toBe("src/pay.ts");
  });

  it("follows a moved folder without paying again, unless it hides secrets now", async () => {
    const { env, projectId } = await open({ "src/pay.ts": PAY, "b.ts": MAIL });
    const indexId = await turnOn(env, projectId);
    await sync(indexId);
    fake.sent = [];
    const folder = await fileId(env, projectId, "src");
    await touch(env, projectId);
    await env.asOwner.mutation(api.files.renameFile, {
      id: folder,
      newName: "lib",
    });
    await sync(indexId);
    expect(fake.sent).toEqual([]);
    const hits = await ask(projectId);
    expect(hits[0].path).toBe("lib/pay.ts");

    await touch(env, projectId);
    await env.asOwner.mutation(api.files.renameFile, {
      id: folder,
      newName: ".ssh",
    });
    expect((await ask(projectId)).map((hit) => hit.path)).toEqual(["b.ts"]);
    await touch(env, projectId);
    await sync(indexId);
    expect((await rowsOf(env)).vectors).toHaveLength(1);
  });

  it("never shows text that is no longer in the file", async () => {
    const { env, projectId } = await open({ "src/pay.ts": PAY });
    await sync(await turnOn(env, projectId));
    await edit(env, projectId, "src/pay.ts", MAIL);
    expect(await ask(projectId)).toEqual([]);
  });

  it("starts by itself once edits have stopped for a moment", async () => {
    const { env, projectId } = await open({ "src/pay.ts": PAY });
    const indexId = await turnOn(env, projectId);
    const due = () =>
      env.t.mutation(api.codeIndex.claimDue, { internalKey: KEY });
    expect(await due()).toEqual([]);
    await sync(indexId);
    expect(await due()).toEqual([]);
    await edit(env, projectId, "src/pay.ts", MAIL);
    expect(await due()).toEqual([]);
    vi.advanceTimersByTime(30_000);
    expect(await due()).toEqual([indexId]);
    // Being worked on, until that has clearly died.
    expect(await due()).toEqual([]);
    vi.advanceTimersByTime(16 * 60_000);
    expect(await due()).toEqual([indexId]);
  });
});

describe("who and what a search can reach", () => {
  it("is closed to strangers and stays inside the project", async () => {
    const { env, projectId } = await open({ "src/pay.ts": PAY });
    const indexId = await turnOn(env, projectId);
    await sync(indexId);
    await expect(ask(projectId, "payments", STRANGER)).rejects.toThrow(
      "Project not found",
    );
    expect(
      await env.asStranger.query(api.codeIndex.status, { projectId }),
    ).toBeNull();
    await expect(
      env.asStranger.mutation(api.codeIndex.turnOff, { projectId }),
    ).rejects.toThrow();

    // Someone's own project with another project's index.
    const theirs = await env.asStranger.mutation(
      api.localImport.createProject,
      { name: "Theirs" },
    );
    const search = {
      internalKey: KEY,
      userId: STRANGER,
      indexId,
      embedding: toVector("payments"),
      usage: { tokens: 1, costUsd: 0 },
    };
    for (const id of [theirs, projectId]) {
      expect(
        await env.t.action(api.codeIndex.search, { ...search, projectId: id }),
      ).toBeNull();
      expect(
        await env.t.query(internal.codeIndex.hits, {
          projectId: id,
          userId: STRANGER,
          indexId,
          matches: [],
        }),
      ).toBeNull();
    }
  });

  it("lets a viewer search but not change the index", async () => {
    const { env, projectId } = await open({ "src/pay.ts": PAY });
    await sync(await turnOn(env, projectId));
    await env.t.run((ctx) =>
      ctx.db.insert("projectMembers", {
        projectId,
        userId: STRANGER,
        role: "viewer",
        name: "Viewer",
      }),
    );
    expect(await ask(projectId, "payments", STRANGER)).toHaveLength(1);
    await expect(
      env.asStranger.mutation(api.codeIndex.turnOff, { projectId }),
    ).rejects.toThrow();
    expect(
      await env.t.mutation(api.codeIndex.start, {
        internalKey: KEY,
        projectId,
        userId: STRANGER,
        modelRef: MODEL,
        dimensions: SIZE,
      }),
    ).toBeNull();
  });

  it("refuses a wrong key", async () => {
    const { env, projectId } = await open({});
    await expect(
      env.t.query(api.codeIndex.forSearch, {
        internalKey: "wrong",
        projectId,
        userId: OWNER,
      }),
    ).rejects.toThrow("Invalid internal key");
  });

  it("shows a branch's own text for files it changed", async () => {
    const { env, projectId } = await open({
      "src/pay.ts": PAY,
      "src/old.ts": PAY.replace("chargeCustomer", "chargeOld"),
      "src/gone.ts": PAY.replace("chargeCustomer", "chargeGone"),
    });
    await sync(await turnOn(env, projectId));
    const branchId = await env.t.run(async (ctx) => {
      const id = await ctx.db.insert("branches", {
        projectId,
        name: "flint/x",
        status: "open",
        ownerId: OWNER,
        baseAt: 0,
        changes: 3,
        updatedAt: 0,
      });
      const row = { branchId: id, projectId, baseExisted: true, updatedAt: 0 };
      await ctx.db.insert("branchFiles", {
        ...row,
        path: "src/pay.ts",
        kind: "file",
        content: `// moved down\n\nimport x from "x";\n${"const y = 1;\n".repeat(40)}\n${PAY}`,
      });
      await ctx.db.insert("branchFiles", {
        ...row,
        path: "src/old.ts",
        kind: "file",
        content: MAIL,
      });
      await ctx.db.insert("branchFiles", {
        ...row,
        path: "src/gone.ts",
        kind: "deleted",
      });
      return id;
    });
    const hits = await ask(projectId, undefined, OWNER, branchId);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ path: "src/pay.ts", startLine: 45 });
    expect(await ask(projectId)).toHaveLength(3);
  });
});

describe("turning it off", () => {
  it("deletes everything and stops work that is going on", async () => {
    const { env, projectId } = await open({ "src/pay.ts": PAY });
    const indexId = await turnOn(env, projectId);
    await sync(indexId);
    const position = (await beginSync(indexId))!;
    await env.asOwner.mutation(api.codeIndex.turnOff, { projectId });
    expect(await syncPart(indexId, position)).toEqual({ status: "gone" });
    await settle(env);
    expect(await rowsOf(env)).toEqual({ files: [], vectors: [] });
    await expect(ask(projectId)).rejects.toThrow("isn't ready");
  });

  it("another model starts a new index and drops the old vectors", async () => {
    const { env, projectId } = await open({ "src/pay.ts": PAY });
    const first = await turnOn(env, projectId);
    await sync(first);
    const second = await turnOn(env, projectId);
    await sync(second);
    await settle(env);
    const { vectors } = await rowsOf(env);
    expect(vectors.map((row) => row.indexId)).toEqual([second]);
  });

  it("goes with the project", async () => {
    const { env, projectId } = await open({ "src/pay.ts": PAY });
    await sync(await turnOn(env, projectId));
    await env.t.mutation(internal.projects.removeContents, { projectId });
    await settle(env);
    expect(await rowsOf(env)).toEqual({ files: [], vectors: [] });
    expect(
      await env.t.run((ctx) => ctx.db.query("codeIndexes").collect()),
    ).toEqual([]);
  });
});

it("counts what would be indexed, for the owner only", async () => {
  const { env, projectId } = await open({ "a.ts": PAY, ".env": "A=1" });
  const args = { internalKey: KEY, projectId, cursor: null };
  expect(
    await env.t.query(api.codeIndex.measure, { ...args, userId: OWNER }),
  ).toMatchObject({ files: 1, pieces: 1, cursor: null });
  expect(
    await env.t.query(api.codeIndex.measure, { ...args, userId: STRANGER }),
  ).toBeNull();
});
