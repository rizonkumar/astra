import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mutation: vi.fn(),
  load: vi.fn(),
  apply: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/convex-server", () => ({
  convex: { mutation: mocks.mutation },
}));
vi.mock("./connection", () => ({ loadDatabase: mocks.load }));
vi.mock("./postgres", async (original) => ({
  ...(await original<typeof import("./postgres")>()),
  applyMigration: mocks.apply,
}));

import type { AgentToolContext } from "@/features/conversations/inngest/tool-kit";
import { getToolDefinitions } from "@/features/conversations/inngest/tools";

import {
  applyChange,
  formatTables,
  reviewChange,
  saveChange,
} from "./agent-tools";
import { DatabaseFailure } from "./postgres";

const ctx = {
  internalKey: "key",
  projectId: "p1",
  messageId: "m1",
  runId: "r1",
  mode: "agent",
  userId: "u1",
  database: true,
} as unknown as AgentToolContext;
const change = {
  name: "Create todos",
  sql: "create table todos (id int)",
  connectedAt: 1,
};
const calls = (name: string) =>
  mocks.mutation.mock.calls
    .filter(([fn]) => getFunctionName(fn) === name)
    .map(([, args]) => args);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mutation.mockResolvedValue(true);
  mocks.load.mockResolvedValue({
    connection: {
      provider: "neon",
      host: "ep-1.eu.neon.tech",
      database: "app",
    },
    connectedAt: 1,
  });
});

describe("the agent's database tools", () => {
  it("are there only with a database, and change it only in Agent mode", () => {
    const names = (...args: Parameters<typeof getToolDefinitions>) =>
      Object.keys(getToolDefinitions(...args)).filter((name) =>
        /Database$/.test(name),
      );
    const all = { database: true, databaseChanges: true };
    expect(names("agent")).toEqual([]);
    expect(names("agent", all)).toEqual([
      "describeDatabase",
      "queryDatabase",
      "changeDatabase",
    ]);
    expect(names("agent", { database: true })).not.toContain("changeDatabase");
    expect(names("ask", all)).toEqual(["describeDatabase", "queryDatabase"]);
    expect(names("plan", all)).toEqual(["describeDatabase", "queryDatabase"]);
  });

  it("shows the user exactly what would run, and runs nothing yet", async () => {
    expect(
      await reviewChange({ name: change.name, sql: change.sql }, ctx),
    ).toEqual(change);
    expect(calls("mcp:requestApproval")).toMatchObject([
      { kind: "database", args: change.sql, server: "Neon · ep-1/app" },
    ]);
    expect(mocks.apply).not.toHaveBeenCalled();
    // More than the card shows isn't cut: it is refused.
    const long = await reviewChange({ name: "x", sql: "x".repeat(8_001) }, ctx);
    expect(long).toMatchObject({ output: expect.stringContaining("longer") });
    // Nor may it end the transaction it runs in.
    const early = await reviewChange(
      { name: "x", sql: "create table a (id int); commit; drop table b" },
      ctx,
    );
    expect(early).toMatchObject({ output: expect.stringContaining("COMMIT") });
    expect(calls("mcp:requestApproval")).toHaveLength(1);
  });

  it("doesn't run an approved change on another database", async () => {
    mocks.load.mockResolvedValue({ connection: {}, connectedAt: 2 });
    expect(await applyChange("id", change, ctx)).toMatchObject({
      output: expect.stringContaining("another database"),
    });
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("reports a refusal, and has a lost connection tried again", async () => {
    mocks.apply.mockRejectedValueOnce(
      new DatabaseFailure("syntax error", true),
    );
    expect(await applyChange("id", change, ctx)).toMatchObject({
      output: expect.stringContaining("syntax error"),
    });
    mocks.apply.mockRejectedValueOnce(new DatabaseFailure("gone", false));
    await expect(applyChange("id", change, ctx)).rejects.toThrow("gone");
    mocks.apply.mockResolvedValueOnce({ alreadyApplied: true });
    expect(await applyChange("id", change, ctx)).toMatchObject({
      path: expect.stringMatching(/^db\/migrations\/\d{14}_create_todos\.sql$/),
    });
    expect(calls("projectDatabases:markChanged")).toHaveLength(1);
  });

  it("says so when the change ran but its file wasn't saved", async () => {
    mocks.mutation.mockResolvedValueOnce([{ path: "x" }]);
    expect(await saveChange(change, "x.sql", ctx)).toBe(
      "Applied. Saved as x.sql.",
    );
    mocks.mutation.mockRejectedValueOnce(new Error("stopped"));
    expect(await saveChange(change, "x.sql", ctx)).toContain(
      "couldn't be saved",
    );
  });

  it("describes tables compactly", () => {
    expect(formatTables([])).toContain("no tables");
    expect(
      formatTables([
        {
          schema: "public",
          name: "todos",
          isView: false,
          rowSecurity: false,
          estimatedRows: 0,
          columns: [
            {
              name: "id",
              type: "bigint",
              nullable: false,
              default: null,
              primaryKey: true,
              references: null,
            },
            {
              name: "owner",
              type: "uuid",
              nullable: false,
              default: "auth.uid()",
              primaryKey: false,
              references: "users(id)",
            },
          ],
        },
      ]),
    ).toBe(
      "todos (row level security off)\n  id bigint primary key\n  owner uuid not null default auth.uid() references users(id)",
    );
  });
});
