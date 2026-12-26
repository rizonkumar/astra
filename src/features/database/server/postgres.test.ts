import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseConnectionString } from "../lib/connection";
import type { TableQuery } from "../lib/types";
import {
  applyMigration,
  exportTable,
  listTables,
  queryRows,
  readRow,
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
  const all = { sort: null, filter: "" };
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
      readTable(connection, { ...all, schema, name: "todos", page: number });
    const first = await page(0);
    expect(first?.rows).toHaveLength(ROWS_PER_PAGE);
    expect(first?.hasMore).toBe(true);
    expect(first?.rows[0][0]).toBe("1");
    expect(first?.rows[0][2]).toHaveLength(501);
    expect((await page(1))?.rows).toHaveLength(10);
    expect(
      await readTable(connection, {
        ...all,
        schema,
        name: `x"; drop`,
        page: 0,
      }),
    ).toBeNull();
    expect(
      await readTable(connection, {
        ...all,
        schema: "pg_catalog",
        name: "pg_authid",
        page: 0,
      }),
    ).toBeNull();
  });

  it("sorts, filters, reads whole values and exports", async () => {
    await change(`
      create table ${schema}.mixed (id int primary key, c0 text, data json, "a ""b" text);
      insert into ${schema}.mixed values
        (1, 'Zoë', '{"b":1}', null), (2, 'ann 50%', '{"a":1}', ''),
        (3, null, null, 'x, "y"'), (4, repeat('é', 700), null, E'two\\nlines');
    `);
    const mixed = { schema, name: "mixed" };
    const ids = async (query: Partial<TableQuery>) =>
      (
        await readTable(connection, { ...all, ...mixed, page: 0, ...query })
      )?.rows.map(([id]) => id);
    const by = (column: string, descending = false) => ({
      sort: { column, descending },
    });
    expect(await ids(by("id", true))).toEqual(["4", "3", "2", "1"]);
    // Rows without a value come last, either way.
    expect((await ids(by("c0")))?.at(-1)).toBe("3");
    expect((await ids(by("c0", true)))?.at(-1)).toBe("3");
    expect(await ids(by("data"))).toEqual(["2", "1", "3", "4"]);
    expect(await ids(by("gone"))).toEqual(["1", "2", "3", "4"]);
    expect(await ids({ filter: "ZOË" })).toEqual(["1"]);
    expect(await ids({ filter: "%" })).toEqual(["2"]);
    expect(await ids({ filter: "'; drop table x" })).toEqual([]);

    const row = await readRow(connection, {
      ...mixed,
      ...by("id", true),
      filter: "",
      index: 0,
    });
    expect(row?.[1]).toBe("é".repeat(700));
    expect(
      await readRow(connection, { ...all, ...mixed, index: 9 }),
    ).toBeNull();

    const saved = await exportTable(connection, {
      ...mixed,
      sort: null,
      filter: "a",
    });
    expect(saved).toMatchObject({ rows: 1, hasMore: false });
    expect(
      (await exportTable(connection, { ...all, ...mixed }))?.csv.split("\r\n"),
    ).toEqual([
      'id,c0,data,"a ""b"',
      '1,Zoë,"{""b"":1}",',
      '2,ann 50%,"{""a"":1}",""',
      '3,,,"x, ""y"""',
      `4,${"é".repeat(700)},,"two\nlines"`,
      "",
    ]);
  });

  it("stops an export that gets too large, and says so", async () => {
    await change(`
      create table ${schema}.many as select n as id from generate_series(1, 10001) n;
      create table ${schema}.wide as select repeat('x', 40000) as note from generate_series(1, 300);
    `);
    expect(
      await exportTable(connection, { ...all, schema, name: "many" }),
    ).toMatchObject({ rows: 10_000, hasMore: true, hasCutValues: false });
    const wide = await exportTable(connection, {
      ...all,
      schema,
      name: "wide",
    });
    expect(wide).toMatchObject({ hasMore: true, hasCutValues: true });
    expect(wide!.csv.length).toBeLessThanOrEqual(4_000_000);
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
      (await readTable(connection, { ...all, schema, name: "users", page: 0 }))
        ?.rows,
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
