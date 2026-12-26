import ky from "ky";

import type { EnvVars } from "@/features/env/lib/env-vars";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { DatabaseProvider } from "./connection";
import type { DatabaseTable, TableQuery, TableRows } from "./types";

type ProjectId = Id<"projects">;

const PATH = "/api/projects/database";
/** Connecting waits up to ten seconds for a database that is asleep. */
const TIMEOUT_MS = 40_000;
const EXPORT_TIMEOUT_MS = 120_000;
const options = { timeout: TIMEOUT_MS, retry: 0 } as const;

export const connectDatabase = (body: {
  projectId: ProjectId;
  connectionString: string;
  browserKey?: string;
}) =>
  ky.put(PATH, { ...options, json: body }).json<{
    provider: DatabaseProvider;
    /** Variables the project got. */
    added: string[];
    /** Ones it needs that were already set to something else. */
    kept: string[];
    env: EnvVars;
  }>();

export const disconnectDatabase = (projectId: ProjectId) =>
  ky.delete(PATH, { ...options, searchParams: { projectId } });

export const fetchTables = (projectId: ProjectId, signal: AbortSignal) =>
  ky
    .get(PATH, { ...options, signal, searchParams: { projectId } })
    .json<{ tables: DatabaseTable[] }>()
    .then(({ tables }) => tables);

const tableParams = (
  projectId: ProjectId,
  { schema, name }: DatabaseTable,
  { sort, filter }: TableQuery,
) => ({
  projectId,
  schema,
  table: name,
  ...(sort && { sort: sort.column }),
  ...(sort?.descending && { descending: "true" }),
  ...(filter && { filter }),
});

export const fetchRows = (
  projectId: ProjectId,
  table: DatabaseTable,
  query: TableQuery,
  page: number,
  signal: AbortSignal,
) =>
  ky
    .get(`${PATH}/rows`, {
      ...options,
      signal,
      searchParams: { ...tableParams(projectId, table, query), page },
    })
    .json<TableRows>();

/** One row with its values whole; `index` is its place in the list. */
export const fetchRow = (
  projectId: ProjectId,
  table: DatabaseTable,
  query: TableQuery,
  index: number,
) =>
  ky
    .get(`${PATH}/rows`, {
      ...options,
      searchParams: { ...tableParams(projectId, table, query), row: index },
    })
    .json<{ row: (string | null)[] }>()
    .then(({ row }) => row);

export const fetchCsv = async (
  projectId: ProjectId,
  table: DatabaseTable,
  query: TableQuery,
) => {
  const response = await ky.get(`${PATH}/export`, {
    ...options,
    timeout: EXPORT_TIMEOUT_MS,
    searchParams: tableParams(projectId, table, query),
  });
  return {
    file: await response.blob(),
    rows: Number(response.headers.get("X-Flint-Rows")),
    hasMore: response.headers.get("X-Flint-More") === "true",
    hasCutValues: response.headers.get("X-Flint-Cut") === "true",
  };
};
