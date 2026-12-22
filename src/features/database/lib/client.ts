import ky from "ky";

import type { EnvVars } from "@/features/env/lib/env-vars";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { DatabaseProvider } from "./connection";
import type { DatabaseTable, TableRows } from "./types";

type ProjectId = Id<"projects">;

const PATH = "/api/projects/database";
/** Connecting waits up to ten seconds for a database that is asleep. */
const TIMEOUT_MS = 40_000;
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

export const fetchRows = (
  projectId: ProjectId,
  { schema, name }: DatabaseTable,
  page: number,
  signal: AbortSignal,
) =>
  ky
    .get(`${PATH}/rows`, {
      ...options,
      signal,
      searchParams: { projectId, schema, table: name, page },
    })
    .json<TableRows>();
