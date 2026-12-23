import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseConnectionString } from "../lib/connection";
import {
  applyMigration,
  listTables,
  queryRows,
  readTable,
  ROWS_PER_PAGE,
} from "./postgres";

/** A throwaway Postgres database; the tests make and drop their own schema. */
const URL = process.env.FLINT_TEST_DATABASE_URL;

describe.skipIf(!URL)("a real Postgres", () => {
  const connection = parseConnectionString(
    URL ?? "postgres://u:p@localhost/db",
    ["localhost", "127.0.0.1"],
  );
  const run = Date.now().toString(36);
  const schema = `t_${run}`;
  let count = 0;
  const change = (sql: string, id = `${run}-${++count}`) =>
    applyMigration(connection, { id, name: "test", sql });

  beforeAll(async () => {
    await change(`
      create schema ${schema};
      create table ${schema}.users (id int primary key, email text not null default 'x');
      create table ${schema}.todos (id int primary key, "user" int references ${schema}.users(id), note text);
      alter table ${schema}.todos enable row level security;
      insert into ${schema}.users values (1, 'a@example.com');
      insert into ${schema}.todos select n, 1, repeat('x', 600) from generate_series(60, 1, -1) n;
      create view ${schema}.open as select id from ${schema}.todos;
    `);
  });
  afterAll(async () => {
    await change(
      `drop schema ${schema} cascade; delete from _flint.migrations where id like '${run}-%'`,
    );
  });

  it("describes the tables, not Flint's own", async () => {
    const tables = await listTables(connection);
    expect(tables.some((table) => table.schema === "_flint")).toBe(false);
    const mine = tables.filter((table) => table.schema === schema);
    expect(mine.map(({ name, isView }) => [name, isView])).toEqual([
      ["open", true],
      ["todos", false],
      ["users", false],
    ]);
    expect(mine[1].rowSecurity).toBe(true);
    expect(mine[1].columns).toMatchObject([
      { name: "id", type: "integer", primaryKey: true, nullable: false },
      { name: "user", references: `${schema}.users(id)`, primaryKey: false },
      { name: "note", type: "text", nullable: true },
    ]);
  });

  it("pages through rows in order, with long values cut", async () => {
    const page = (number: number) =>
      readTable(connection, { schema, name: "todos", page: number });
    const first = await page(0);
    expect(first?.rows).toHaveLength(ROWS_PER_PAGE);
    expect(first?.hasMore).toBe(true);
    expect(first?.rows[0][0]).toBe("1");
    expect(first?.rows[0][2]).toHaveLength(501);
    expect((await page(1))?.rows).toHaveLength(10);
    expect(
      await readTable(connection, { schema, name: `x"; drop`, page: 0 }),
    ).toBeNull();
    expect(
      await readTable(connection, {
        schema: "pg_catalog",
        name: "pg_authid",
        page: 0,
      }),
    ).toBeNull();
  });

  it("answers questions, and can't change anything that way", async () => {
    const found = await queryRows(
      connection,
      `select id, email from ${schema}.users; `,
    );
    expect(found).toEqual({
      rows: ['{"id":1,"email":"a@example.com"}'],
      hasMore: false,
    });
    const long = await queryRows(
      connection,
      `select * from ${schema}.todos -- all`,
    );
    expect(long.rows).toHaveLength(60);
    for (const sql of [
      `delete from ${schema}.users returning id`,
      `with gone as (delete from ${schema}.todos returning id) select * from gone`,
      `select 1) as x; commit; delete from ${schema}.todos; select * from (select 1`,
      `select 1) as x limit 1; drop table ${schema}.todos; --`,
      `select set_config('transaction_read_only', 'off', false), nextval('x')`,
      `select lo_create(0)`,
    ]) {
      await expect(queryRows(connection, sql), sql).rejects.toThrow();
    }
    expect(
      (await readTable(connection, { schema, name: "users", page: 0 }))?.rows,
    ).toHaveLength(1);
  });

  it("applies all of a change or nothing, and only once", async () => {
    await expect(
      change(`create table ${schema}.half (id int); select nope;`),
    ).rejects.toThrow(/column "nope" does not exist/);
    const names = async () =>
      (await listTables(connection))
        .filter((table) => table.schema === schema)
        .map(({ name }) => name);
    expect(await names()).not.toContain("half");

    const add = () =>
      change(
        `insert into ${schema}.users values ((select max(id) + 1 from ${schema}.users), 'b')`,
        `${run}-once`,
      );
    // As when an answer is lost and the step runs again, even at once.
    const results = await Promise.all([add(), add()]);
    expect(results.map(({ alreadyApplied }) => alreadyApplied).sort()).toEqual([
      false,
      true,
    ]);
    expect(await add()).toEqual({ alreadyApplied: true });
    const { rows } = await queryRows(
      connection,
      `select count(*) from ${schema}.users`,
    );
    expect(rows).toEqual(['{"count":2}']);
  });

  it("explains a wrong password and a missing server without the secret", async () => {
    await expect(listTables({ ...connection, port: 1 })).rejects.toMatchObject({
      answered: false,
      message: expect.stringContaining("Couldn't reach"),
    });
    const wrong = listTables({ ...connection, password: "wrong-secret" });
    await expect(wrong).rejects.toMatchObject({ answered: true });
    await expect(wrong).rejects.not.toThrow(/wrong-secret/);
  });
});
