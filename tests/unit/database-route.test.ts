import { randomBytes } from "node:crypto";

import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  owned: vi.fn(),
  mutation: vi.fn(),
  query: vi.fn(),
  listTables: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/features/source-control/server/github", () => ({
  requireOwnedProject: mocks.owned,
}));
vi.mock("@/features/database/server/postgres", async (original) => ({
  ...(await original<typeof import("@/features/database/server/postgres")>()),
  listTables: mocks.listTables,
}));
vi.mock("@/lib/convex-server", () => ({
  convex: {
    mutation: (fn: never, args: unknown) =>
      getFunctionName(fn) === "rateLimits:take"
        ? 0
        : mocks.mutation(getFunctionName(fn), args),
    query: (fn: never, args: unknown) => mocks.query(getFunctionName(fn), args),
  },
  getInternalKey: () => "internal",
}));

const SECRET = "npg_very_secret";
const NEON = `postgresql://owner:${SECRET}@ep-1.eu.aws.neon.tech/app`;

const put = async (body: object) => {
  const { PUT } = await import("@/app/api/projects/database/route");
  return PUT(
    new Request("https://flint.test/api/projects/database", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: "p1", ...body }),
    }),
  );
};
const saved = (name: string) =>
  mocks.mutation.mock.calls.find(([called]) => called === name)?.[1];

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ userId: "u1" });
  mocks.owned.mockResolvedValue({});
  mocks.listTables.mockResolvedValue([]);
  mocks.query.mockImplementation((name: string) =>
    name === "system:readFiles" ? [{ content: "{}" }] : null,
  );
  vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
});
afterEach(() => vi.unstubAllEnvs());

describe("connecting a database", () => {
  it("tries it, stores it encrypted and tells the app's code", async () => {
    const response = await put({ connectionString: NEON });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      provider: "neon",
      added: ["DATABASE_URL"],
      kept: [],
    });
    const connection = saved("projectDatabases:setForServer");
    expect(connection).toMatchObject({ ownerId: "u1", projectId: "p1" });
    expect(JSON.stringify(mocks.mutation.mock.calls)).not.toContain(SECRET);
  });

  it("leaves a variable that is already set", async () => {
    const { encryptSecret } = await import("@/lib/crypto");
    const encrypted = encryptSecret(JSON.stringify({ DATABASE_URL: "mine" }));
    mocks.query.mockImplementation((name: string) =>
      name === "projectEnv:getForServer" ? { encrypted } : [],
    );
    const body = await (await put({ connectionString: NEON })).json();
    expect(body).toMatchObject({
      added: [],
      kept: ["DATABASE_URL"],
      env: { DATABASE_URL: "mine" },
    });
    expect(saved("projectEnv:setForServer")).toBeUndefined();
  });

  it("saves nothing when it can't connect, or may not", async () => {
    const { DatabaseFailure } =
      await import("@/features/database/server/postgres");
    mocks.listTables.mockRejectedValueOnce(
      new DatabaseFailure("The database refused the password.", true),
    );
    const refused = await put({ connectionString: NEON });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: "The database refused the password.",
    });
    mocks.listTables.mockClear();
    const elsewhere = await put({
      connectionString: "postgres://u:p@169.254.169.254/db",
    });
    expect(elsewhere.status).toBe(400);
    const secretKey = await put({
      connectionString:
        "postgres://postgres.abc:p@aws-0-eu.pooler.supabase.com/postgres",
      browserKey: "sb_secret_x",
    });
    expect(secretKey.status).toBe(400);
    mocks.auth.mockResolvedValue({ userId: null });
    expect((await put({ connectionString: NEON })).status).toBe(401);
    expect(mocks.listTables).not.toHaveBeenCalled();
    expect(mocks.mutation).not.toHaveBeenCalled();
  });
});
