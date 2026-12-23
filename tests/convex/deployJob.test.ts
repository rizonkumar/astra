import { randomBytes } from "node:crypto";

import { NonRetriableError } from "inngest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { seedProject } from "./seed";
import { OWNER, setup } from "./setup";

const KEY = "internal-key";
const TOKEN = `vercel_${randomBytes(12).toString("hex")}`;
const ENV = { DB_PASS: "hunter2", PHRASE: "correct horse" };

const server = vi.hoisted(() => ({
  t: null as unknown,
  /** Makes a write to the deploy fail. */
  refuse: (() => false) as (args: Record<string, unknown>) => boolean,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/convex-server", () => ({
  convex: {
    query: (...args: unknown[]) =>
      (server.t as { query: (...a: unknown[]) => unknown }).query(...args),
    mutation: async (fn: unknown, args: Record<string, unknown>) => {
      if (server.refuse(args)) throw new Error("Convex is away");
      return (server.t as { mutation: (...a: unknown[]) => unknown }).mutation(
        fn,
        args,
      );
    },
  },
  getInternalKey: () => "internal-key",
}));

/** What Vercel answers, by the end of the path. */
let host: {
  create: () => Response;
  poll: () => Response;
  events: () => Response;
};
let calls: string[];

const lines = (...text: string[]) =>
  Response.json(
    text.reverse().map((line) => ({ type: "stderr", payload: { text: line } })),
  );
const state = (readyState: string, extra: object = {}) =>
  Response.json({ id: "dpl_1", url: "site.vercel.app", readyState, ...extra });

let t: ReturnType<typeof setup>["t"];

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
  vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  server.refuse = () => false;
  calls = [];
  host = {
    create: () => state("QUEUED"),
    poll: () => state("READY"),
    events: () => lines("building"),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const { pathname } = new URL(url);
      calls.push(`${init.method ?? "GET"} ${pathname}`);
      if (pathname === "/v2/files") return Response.json({});
      if (pathname.endsWith("/events")) return host.events();
      return init.method === "POST" ? host.create() : host.poll();
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Job = {
  fn: (context: unknown) => Promise<unknown>;
  opts: { retries: number; onFailure: (context: unknown) => Promise<unknown> };
};

/** Runs the job as Inngest does: each step is tried again when it fails. */
const deploy = async (includeEnv = true) => {
  const env = setup();
  t = env.t;
  server.t = t;
  const { encryptSecret } = await import("@/lib/crypto");
  const { deployProject } =
    await import("@/features/deploy/server/deploy-function");
  const { deployRequested } = await import("@/features/deploy/server/events");
  const projectId = await seedProject(env, { "index.html": "<h1>hi</h1>" });
  await t.mutation(api.deployments.upsertTokenForServer, {
    internalKey: KEY,
    ownerId: OWNER,
    target: "vercel",
    encryptedToken: encryptSecret(TOKEN),
    hint: "123",
  });
  await t.run((ctx) =>
    ctx.db.insert("projectEnv", {
      projectId,
      names: Object.keys(ENV),
      encrypted: encryptSecret(JSON.stringify(ENV)),
      updatedAt: 1,
    }),
  );
  const settings = {
    framework: "vite" as const,
    buildCommand: "npm run build",
    outputDirectory: "dist",
    installCommand: "",
  };
  const id = await t.mutation(api.deployments.createForServer, {
    internalKey: KEY,
    projectId,
    ownerId: OWNER,
    target: "vercel",
    name: "site",
    framework: "vite",
    settings,
    includeEnv,
  });

  const job = deployProject as unknown as Job;
  const results: unknown[] = [];
  const step = {
    sleep: async () => undefined,
    run: async (_: string, work: () => unknown) => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const result = await work();
          results.push(result);
          return result;
        } catch (error) {
          if (
            error instanceof NonRetriableError ||
            attempt >= job.opts.retries
          ) {
            throw error;
          }
        }
      }
    },
  };
  const event = deployRequested.create({
    deploymentId: id,
    projectId,
    userId: OWNER,
    settings,
    includeEnv,
  });
  try {
    await job.fn({ event, step });
  } catch (error) {
    server.refuse = () => false;
    await job.opts.onFailure({ event: { data: { event } }, error, step });
  }
  const row = (await t.run((ctx) => ctx.db.get(id)))!;
  return { row, stored: JSON.stringify([row, results]) };
};

const created = () =>
  calls.filter((call) => call === "POST /v13/deployments").length;

describe("the deploy job", () => {
  it("uploads, waits and ends with the address", async () => {
    const answers = [state("BUILDING"), state("READY")];
    host.poll = () => answers.shift()!;
    const { row, stored } = await deploy();
    expect(row).toMatchObject({
      status: "ready",
      providerDeployId: "dpl_1",
      url: "https://site.vercel.app/",
    });
    expect(calls).toContain("POST /v2/files");
    expect(created()).toBe(1);
    for (const secret of [TOKEN, ...Object.values(ENV)]) {
      expect(stored).not.toContain(secret);
    }
  });

  it.each([true, false])(
    "keeps the log and the reason of a failed build, without secrets (variables sent: %s)",
    async (includeEnv) => {
      host.poll = () =>
        state("ERROR", { errorMessage: "Build failed near correct horse" });
      host.events = () =>
        lines(`DB is hunter2 ${TOKEN}`, "Error: boom correct horse");
      const { row, stored } = await deploy(includeEnv);
      expect(row).toMatchObject({
        status: "error",
        failure: "build",
        error: "Build failed near [redacted]",
        logState: "ready",
        log: "DB is [redacted] [redacted]\nError: boom [redacted]",
      });
      for (const secret of [TOKEN, ...Object.values(ENV)]) {
        expect(stored).not.toContain(secret);
      }
    },
  );

  it("doesn't deploy again when only saving the result failed", async () => {
    let failures = 2;
    server.refuse = (args) => "providerDeployId" in args && failures-- > 0;
    const { row } = await deploy();
    expect(row.status).toBe("ready");
    expect(created()).toBe(1);
  });

  it("tries again when the host is away for a moment", async () => {
    const answers = [new Response("", { status: 503 }), state("READY")];
    host.poll = () => answers.shift()!;
    expect((await deploy()).row.status).toBe("ready");
  });

  it("stops at once at a refusal, without what the host quotes", async () => {
    host.create = () =>
      Response.json(
        { error: { message: "Bad variable: correct horse" } },
        { status: 400 },
      );
    const { row, stored } = await deploy();
    expect(row).toMatchObject({
      status: "error",
      failure: "rejected",
      error: "Vercel: Bad variable: [redacted]",
    });
    expect(created()).toBe(1);
    expect(stored).not.toContain("correct horse");
  });

  it("keeps why the build failed when reading its log goes wrong", async () => {
    host.poll = () => state("ERROR", { errorMessage: "Command failed" });
    host.events = () => lines();
    server.refuse = (args) => args.logState === "empty";
    const { row } = await deploy();
    expect(row).toMatchObject({
      status: "error",
      failure: "build",
      error: "Command failed",
    });
  });

  it("gives up on a build that never ends", async () => {
    host.poll = () => state("BUILDING");
    const { row } = await deploy();
    expect(row).toMatchObject({ status: "error", failure: "timeout" });
  });
});

it("keeps a log that was read when another read of it fails", async () => {
  host.poll = () => state("ERROR", { errorMessage: "x" });
  const { row } = await deploy();
  expect(row.logState).toBe("ready");
  await t.mutation(api.deployments.updateForServer, {
    internalKey: KEY,
    id: row._id,
    logState: "failed",
  });
  expect((await t.run((ctx) => ctx.db.get(row._id)))?.logState).toBe("ready");
});
