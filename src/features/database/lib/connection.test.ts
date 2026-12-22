import { describe, expect, it } from "vitest";

import {
  appVariables,
  browserKeyError,
  guessProvider,
  parseConnectionString,
} from "./connection";
import { deletions, migrationPath } from "./migrations";

// Put together here, so that secret scanners don't take them for real ones.
const neon = (secret: string) =>
  `postgresql://owner:${secret}@ep-cool-1.us-east-2.aws.neon.tech/neondb?sslmode=require`;
const pooler = (secret: string) =>
  `postgresql://postgres.abcdefghij:${secret}@aws-0-us-east-1.pooler.supabase.com:6543/postgres`;
const EXAMPLE = "example";
const NEON = neon(EXAMPLE);
const POOLER = pooler(EXAMPLE);

describe("connection strings", () => {
  it("reads Neon's and Supabase's", () => {
    expect(parseConnectionString(NEON)).toEqual({
      provider: "neon",
      host: "ep-cool-1.us-east-2.aws.neon.tech",
      port: 5432,
      user: "owner",
      password: EXAMPLE,
      database: "neondb",
    });
    expect(parseConnectionString(` psql '${POOLER}' `)).toMatchObject({
      provider: "supabase",
      port: 6543,
      supabaseRef: "abcdefghij",
    });
    expect(
      parseConnectionString(
        `postgres://postgres:${EXAMPLE}@db.abcdefghij.supabase.co:5432/postgres`,
      ).supabaseRef,
    ).toBe("abcdefghij");
  });

  it("takes passwords with special characters, encoded or not", () => {
    const read = (value: string) => parseConnectionString(neon(value)).password;
    expect(read("a%40b%2Fc")).toBe("a@b/c");
    expect(read("a@b/c#d:e")).toBe("a@b/c#d:e");
    expect(read("100%")).toBe("100%");
  });

  it("only goes to Supabase and Neon, or hosts the server allows", () => {
    for (const host of [
      "localhost",
      "169.254.169.254",
      "10.0.0.5",
      "neon.tech.evil.com",
      "evilneon.tech",
      "db.evil.com",
      "x.supabase.co",
      "db.a.b.supabase.co",
    ]) {
      expect(
        () => parseConnectionString(`postgres://u:p@${host}/db`),
        host,
      ).toThrow("Supabase and Neon");
    }
    expect(
      parseConnectionString("postgres://u:p@localhost:5999/db", ["localhost"]),
    ).toMatchObject({ provider: "postgres", port: 5999 });
    // The real host is after the last @.
    expect(() =>
      parseConnectionString(`postgres://u:p@ep-1.neon.tech@10.0.0.5/db`),
    ).toThrow("Supabase and Neon");
    expect(() =>
      parseConnectionString(`postgres://u:p@ep-1.neon.tech:22/db`),
    ).toThrow("port");
  });

  it("says what is missing", () => {
    expect(() => parseConnectionString("hello")).toThrow("postgresql://");
    expect(() => parseConnectionString(pooler("[YOUR-PASSWORD]"))).toThrow(
      "placeholder",
    );
  });

  it("guesses the provider while typing", () => {
    expect(guessProvider(POOLER)).toBe("supabase");
    expect(guessProvider("postgres://u:p@ep-1.neon.tech")).toBe("neon");
    expect(guessProvider("postgres://u")).toBeNull();
  });
});

describe("the app's variables", () => {
  const token = (role: string) =>
    `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ role })).replace(/=/g, "")}.sig`;

  it("refuses keys that are secret", () => {
    expect(browserKeyError("sb_publishable_abc")).toBeNull();
    expect(browserKeyError(token("anon"))).toBeNull();
    expect(browserKeyError("sb_secret_abc")).toMatch(/secret/);
    expect(browserKeyError(token("service_role"))).toMatch(/secret/);
    expect(browserKeyError("hello")).toMatch(/doesn't look/);
  });

  it("never gives the app Supabase's database password", () => {
    const connection = parseConnectionString(POOLER);
    const variables = appVariables(connection, {
      connectionString: POOLER,
      browserKey: "sb_publishable_abc",
      packageJson: JSON.stringify({ devDependencies: { vite: "7" } }),
    });
    expect(variables).toEqual({
      VITE_SUPABASE_URL: "https://abcdefghij.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abc",
    });
    expect(
      appVariables(parseConnectionString(NEON), {
        connectionString: NEON,
        packageJson: null,
      }),
    ).toEqual({ DATABASE_URL: NEON });
  });
});

describe("changes", () => {
  it("names their files so they sort by time", () => {
    const at = new Date("2026-12-22T10:20:30Z");
    expect(migrationPath("supabase", "Add due dates!", at)).toBe(
      "supabase/migrations/20261222102030_add_due_dates.sql",
    );
    expect(migrationPath("neon", "../../x", at)).toBe(
      "db/migrations/20261222102030_x.sql",
    );
  });

  it("points out what they delete", () => {
    expect(
      deletions(
        "alter table a drop  column b; DELETE from c; -- drop table x\ninsert into d values ('truncate')",
      ),
    ).toEqual(["DROP COLUMN", "DELETE FROM"]);
    expect(deletions("create table a (id int)")).toEqual([]);
  });
});
