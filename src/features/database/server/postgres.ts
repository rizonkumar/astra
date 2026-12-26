import "server-only";

import { Client, DatabaseError } from "pg";

import { cutText } from "../../../../convex/lib/text";
import type { DatabaseConnection } from "../lib/connection";
import { privateReference } from "../lib/sql";
import { SUPABASE_ROOT_CA } from "../lib/supabase-ca";
import { csvLine, cutCell, MAX_CELL_CHARS } from "../lib/table-text";
import type { DatabaseTable, TableQuery, TableRows } from "../lib/types";

const CONNECT_TIMEOUT_MS = 10_000;
const READ_TIMEOUT_MS = 15_000;
const CHANGE_TIMEOUT_MS = 60_000;

const MAX_TABLES = 300;
export const ROWS_PER_PAGE = 50;
/** What copying a long value gets. */
const MAX_WHOLE_CELL_CHARS = 1_000_000;
const MAX_EXPORT_ROWS = 10_000;
/** Under what a serverless host lets one answer have. */
const MAX_EXPORT_BYTES = 4_000_000;
/** What a cell in a spreadsheet can hold. */
const MAX_EXPORT_CELL_CHARS = 32_000;
const EXPORT_BATCH = 200;
const MAX_QUERY_ROWS = 100;
const MAX_QUERY_ROW_CHARS = 2_000;

/** A failure worth showing as it is: the message has no secrets in it. */
export class DatabaseFailure extends Error {
  constructor(
    message: string,
    /** The database answered; otherwise it couldn't be reached. */
    readonly answered: boolean,
  ) {
    super(message);
  }
}

const LOCAL = new Set(["localhost", "127.0.0.1"]);

const sslFor = ({ provider, host }: DatabaseConnection) => {
  if (provider === "supabase") return { ca: SUPABASE_ROOT_CA };
  return provider === "postgres" && LOCAL.has(host) ? false : true;
};

const describeFailure = (
  error: unknown,
  connection: DatabaseConnection,
): DatabaseFailure => {
  if (error instanceof DatabaseFailure) return error;
  if (error instanceof DatabaseError) {
    // 28P01: wrong password. 28000: no such user.
    if (error.code === "28P01" || error.code === "28000") {
      return new DatabaseFailure(
        "The database refused the user name or password.",
        true,
      );
    }
    if (error.code === "57014") {
      return new DatabaseFailure("The database took too long to answer.", true);
    }
    return new DatabaseFailure(
      [
        error.message,
        error.detail,
        error.hint && `Hint: ${error.hint}`,
        error.position && `At character ${error.position}.`,
      ]
        .filter(Boolean)
        .join("\n"),
      true,
    );
  }
  console.warn(
    "[database] no connection:",
    (error as { code?: string }).code ?? "unknown",
  );
  return new DatabaseFailure(
    connection.host.startsWith("db.")
      ? "Couldn't reach the database. Supabase's direct address only works over IPv6: use the Session pooler connection string instead."
      : "Couldn't reach the database. Check that it still exists and try again.",
    false,
  );
};

/** Runs `work` in one transaction of its own connection. */
const inTransaction = async <T>(
  connection: DatabaseConnection,
  { readOnly, timeoutMs }: { readOnly: boolean; timeoutMs: number },
  work: (client: Client) => Promise<T>,
): Promise<T> => {
  const { host, port, user, password, database } = connection;
  const client = new Client({
    host,
    port,
    user,
    password,
    database,
    ssl: sslFor(connection),
    application_name: "flint",
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    // The database's own limit ends a statement first, if it still answers.
    query_timeout: timeoutMs + 5_000,
  });
  // A dropped connection also fails the query that is waiting on it.
  client.on("error", () => undefined);
  try {
    await client.connect();
    await client.query(readOnly ? "begin read only" : "begin");
    // For this transaction only: a pooler hands the connection on.
    await client.query(`set local statement_timeout = ${timeoutMs}`);
    const result = await work(client);
    await client.query(readOnly ? "rollback" : "commit");
    return result;
  } catch (error) {
    throw describeFailure(error, connection);
  } finally {
    // Ends an open transaction too, without its changes.
    void client.end().catch(() => undefined);
  }
};

const read = <T>(
  connection: DatabaseConnection,
  work: (client: Client) => Promise<T>,
) =>
  inTransaction(
    connection,
    { readOnly: true, timeoutMs: READ_TIMEOUT_MS },
    work,
  );

/** Schemas of Supabase and Neon; the query leaves out `_flint` and other private ones. */
const HIDDEN_SCHEMAS = [
  "information_schema",
  "auth",
  "storage",
  "realtime",
  "vault",
  "extensions",
  "graphql",
  "graphql_public",
  "pgbouncer",
  "pgsodium",
  "pgsodium_masks",
  "net",
  "cron",
  "neon_auth",
];

const TABLES_SQL = `
select n.nspname as schema,
       c.relname as name,
       c.relkind in ('v', 'm') as "isView",
       c.relrowsecurity as "rowSecurity",
       greatest(c.reltuples, 0)::float8 as "estimatedRows",
       (select coalesce(json_agg(json_build_object(
                 'name', a.attname,
                 'type', format_type(a.atttypid, a.atttypmod),
                 'nullable', not a.attnotnull,
                 'default', left(pg_get_expr(d.adbin, d.adrelid), 200),
                 'primaryKey', coalesce(a.attnum = any(p.conkey), false),
                 'references', (
                   select f.confrelid::regclass::text || '(' || fa.attname || ')'
                   from pg_constraint f
                   join pg_attribute fa on fa.attrelid = f.confrelid and fa.attnum = f.confkey[1]
                   where f.conrelid = c.oid and f.contype = 'f' and f.conkey = array[a.attnum]
                   limit 1)
               ) order by a.attnum), '[]')
        from pg_attribute a
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        left join pg_constraint p on p.conrelid = c.oid and p.contype = 'p'
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p', 'v', 'm')
  and not c.relispartition
  and n.nspname !~ '^(pg_|supabase_|_)'
  and n.nspname <> all($1::text[])
order by n.nspname <> 'public', n.nspname, c.relname
limit ${MAX_TABLES}`;

const selectTables = async (client: Client) =>
  (await client.query<DatabaseTable>(TABLES_SQL, [HIDDEN_SCHEMAS])).rows;

export const listTables = (connection: DatabaseConnection) =>
  read(connection, selectTables);

/** Types without an order of their own; these go by their text. */
const UNORDERED = /^(json|xml|point|line|lseg|box|path|polygon|circle)(\[\])*$/;

interface TableAddress extends TableQuery {
  schema: string;
  name: string;
}

/** The table and its rows' SELECT, each value cut after `maxChars`. */
const selectFrom = async (
  client: Client,
  { schema, name, sort, filter }: TableAddress,
  maxChars: number,
) => {
  const table = (await selectTables(client)).find(
    (found) => found.schema === schema && found.name === name,
  );
  if (!table) return null;
  const quote = (value: string) => client.escapeIdentifier(value);
  // With the table's name, or ORDER BY would take a cell's alias for a column.
  const field = (column: string) => `t.${quote(column)}`;
  const cells = table.columns.map(
    (column, index) =>
      `left(${field(column.name)}::text, ${maxChars + 1}) as c${index}`,
  );
  // A sort column that is gone by now is no reason to show nothing.
  const sorted = table.columns.find((column) => column.name === sort?.column);
  const order = table.columns
    .filter((column) => column.primaryKey && column !== sorted)
    .map((column) => field(column.name));
  if (sorted) {
    const value = `${field(sorted.name)}${UNORDERED.test(sorted.type) ? "::text" : ""}`;
    order.unshift(`${value} ${sort?.descending ? "desc" : "asc"} nulls last`);
  }
  const where =
    filter && table.columns.length > 0
      ? ` where ${table.columns
          .map(
            (column) =>
              `strpos(lower(${field(column.name)}::text), lower($1)) > 0`,
          )
          .join(" or ")}`
      : "";
  return {
    table,
    text: `select ${cells.join(", ") || "1"} from ${quote(schema)}.${quote(name)} as t${where}${
      order.length ? ` order by ${order.join(", ")}` : ""
    }`,
    values: where ? [filter] : [],
  };
};

/** One page of a table, or null when there is no such table (any more). */
export const readTable = (
  connection: DatabaseConnection,
  { page, ...address }: TableAddress & { page: number },
): Promise<TableRows | null> =>
  read(connection, async (client) => {
    const select = await selectFrom(client, address, MAX_CELL_CHARS);
    if (!select) return null;
    const { rows } = await client.query<(string | null)[]>({
      text: `${select.text} limit ${ROWS_PER_PAGE + 1} offset ${page * ROWS_PER_PAGE}`,
      values: select.values,
      rowMode: "array",
    });
    return {
      rows: rows
        .slice(0, ROWS_PER_PAGE)
        .map((row) => row.map((cell) => cutCell(cell, MAX_CELL_CHARS))),
      hasMore: rows.length > ROWS_PER_PAGE,
    };
  });

/** One row with its values whole, by its place in the list; null when gone. */
export const readRow = (
  connection: DatabaseConnection,
  { index, ...address }: TableAddress & { index: number },
): Promise<(string | null)[] | null> =>
  read(connection, async (client) => {
    const select = await selectFrom(client, address, MAX_WHOLE_CELL_CHARS);
    if (!select) return null;
    const { rows } = await client.query<(string | null)[]>({
      text: `${select.text} limit 1 offset ${index}`,
      values: select.values,
      rowMode: "array",
    });
    return (
      rows.at(0)?.map((cell) => cutCell(cell, MAX_WHOLE_CELL_CHARS)) ?? null
    );
  });

export interface TableExport {
  csv: string;
  rows: number;
  /** The table has more rows than fit. */
  hasMore: boolean;
  /** Some value was too long and only its start is there. */
  hasCutValues: boolean;
}

/** The table as CSV, read bit by bit so a large one can't fill the memory. */
export const exportTable = (
  connection: DatabaseConnection,
  address: TableAddress,
): Promise<TableExport | null> =>
  read(connection, async (client) => {
    const select = await selectFrom(client, address, MAX_EXPORT_CELL_CHARS);
    if (!select) return null;
    await client.query(
      `declare flint_export no scroll cursor for ${select.text}`,
      select.values,
    );
    const lines = [csvLine(select.table.columns.map(({ name }) => name))];
    let size = Buffer.byteLength(lines[0]);
    let hasCutValues = false;
    const done = (hasMore: boolean) => ({
      csv: lines.join(""),
      rows: lines.length - 1,
      hasMore,
      hasCutValues,
    });
    for (;;) {
      const { rows } = await client.query<(string | null)[]>({
        text: `fetch ${EXPORT_BATCH} from flint_export`,
        rowMode: "array",
      });
      for (const row of rows) {
        const line = csvLine(
          row.map((cell) => cutCell(cell, MAX_EXPORT_CELL_CHARS)),
        );
        size += Buffer.byteLength(line);
        if (lines.length > MAX_EXPORT_ROWS || size > MAX_EXPORT_BYTES) {
          return done(true);
        }
        hasCutValues ||= row.some(
          (cell) => cell !== null && cell.length > MAX_EXPORT_CELL_CHARS,
        );
        lines.push(line);
      }
      if (rows.length < EXPORT_BATCH) return done(false);
    }
  });

/**
 * Runs one SELECT and returns its rows as JSON lines. It can't change
 * anything: the transaction is read-only, and the extended protocol takes a
 * single statement, so nothing can end that transaction and start another.
 */
export const queryRows = async (
  connection: DatabaseConnection,
  sql: string,
) => {
  const refused = privateReference(sql);
  if (refused) throw new DatabaseFailure(refused, true);
  return read(connection, async (client) => {
    // Not in the driver's types yet; without values it would take several
    // statements at once.
    const extended = { queryMode: "extended" };
    const { rows } = await client.query<{ row: string }>({
      ...extended,
      text: `select left(row_to_json(flint_rows)::text, ${MAX_QUERY_ROW_CHARS + 1}) as row from (\n${sql.trim().replace(/;\s*$/, "")}\n) as flint_rows limit ${MAX_QUERY_ROWS + 1}`,
    });
    return {
      rows: rows
        .slice(0, MAX_QUERY_ROWS)
        .map(({ row }) =>
          row.length > MAX_QUERY_ROW_CHARS
            ? `${cutText(row, 0, MAX_QUERY_ROW_CHARS)}…`
            : row,
        ),
      hasMore: rows.length > MAX_QUERY_ROWS,
    };
  });
};

/**
 * Applies a change: all of it, or none when any part fails. `id` is noted in
 * the database in the same transaction, so asking again after a lost answer
 * doesn't run it twice.
 */
export const applyMigration = (
  connection: DatabaseConnection,
  { id, name, sql }: { id: string; name: string; sql: string },
) =>
  inTransaction(
    connection,
    { readOnly: false, timeoutMs: CHANGE_TIMEOUT_MS },
    async (client) => {
      await client.query("set local lock_timeout = 10000");
      // A schema of its own: Supabase puts what is in `public` on the web.
      const { rows } = await client.query(
        "select to_regclass('_flint.migrations') is not null as found",
      );
      if (!rows[0].found) {
        await client.query(
          `create schema if not exists _flint;
           create table if not exists _flint.migrations (
             id text primary key,
             name text not null,
             sql text not null,
             applied_at timestamptz not null default now()
           )`,
        );
      }
      const noted = await client.query(
        "insert into _flint.migrations (id, name, sql) values ($1, $2, $3) on conflict do nothing",
        [id, name, sql],
      );
      if (noted.rowCount === 0) return { alreadyApplied: true };
      await client.query(sql);
      return { alreadyApplied: false };
    },
  );
