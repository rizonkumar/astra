"use client";

import { useQuery } from "convex/react";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DatabaseIcon,
  KeyRoundIcon,
  RefreshCwIcon,
  Settings2Icon,
  Table2Icon,
  TriangleAlertIcon,
  ViewIcon,
} from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useRemote } from "../hooks/use-remote";
import { fetchRows, fetchTables } from "../lib/client";
import type { DatabaseTable } from "../lib/types";
import { openDatabaseDialog } from "../store/use-database-dialog";

const PAGE_SIZE = 50;

const keyOf = ({ schema, name }: DatabaseTable) => `${schema}.${name}`;
const titleOf = (table: DatabaseTable) =>
  table.schema === "public" ? table.name : keyOf(table);

const NUMERIC = /^(smallint|integer|bigint|numeric|real|double precision)/;

/** Ids give way to what they identify; numbers line up. */
const cellClass = (type: string) =>
  cn(
    type === "uuid" ? "max-w-32" : "max-w-80",
    NUMERIC.test(type) && "text-right tabular-nums",
  );

const Failure = ({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) => (
  <EmptyState
    icon={TriangleAlertIcon}
    className="size-full py-4"
    action={
      <Button variant="outline" size="sm" onClick={onRetry}>
        Try again
      </Button>
    }
  >
    {message}
  </EmptyState>
);

const Loading = ({ children }: { children: string }) => (
  <EmptyState media={<Spinner />} className="size-full py-4">
    {children}
  </EmptyState>
);

/** One table's rows, a page at a time. */
const TableView = ({
  projectId,
  table,
  version,
}: {
  projectId: Id<"projects">;
  table: DatabaseTable;
  /** Changes when the rows may have. */
  version: string;
}) => {
  const [page, setPage] = useState(0);
  const { data, error, loading, reload } = useRemote(
    `${version}:${page}`,
    keyOf(table),
    (signal) => fetchRows(projectId, table, page, signal),
  );
  if (error) return <Failure message={error} onRetry={reload} />;
  if (!data) return <Loading>Loading rows…</Loading>;

  const first = page * PAGE_SIZE + 1;
  return (
    <div className="flex size-full min-w-0 flex-col">
      <div
        tabIndex={0}
        role="region"
        aria-label={`Rows of ${titleOf(table)}`}
        aria-busy={loading}
        className="focus-visible:outline-ring min-h-0 flex-1 overflow-auto outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <table className="min-w-full border-separate border-spacing-0 text-left font-mono text-xs">
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th
                  key={column.name}
                  scope="col"
                  title={[
                    column.type,
                    !column.nullable && "not null",
                    column.references && `references ${column.references}`,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  className="bg-background sticky top-0 border-r border-b px-2.5 py-1.5 font-medium whitespace-nowrap last:border-r-0"
                >
                  <span
                    className={cn(
                      "flex items-center gap-1.5",
                      NUMERIC.test(column.type) && "justify-end",
                    )}
                  >
                    {column.primaryKey && (
                      <KeyRoundIcon
                        aria-label="Primary key"
                        className="text-muted-foreground size-3 shrink-0 stroke-[1.5]"
                      />
                    )}
                    {column.name}
                    <span className="text-faint-foreground font-normal">
                      {column.type}
                    </span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row, index) => (
              <tr key={index} className="hover:bg-muted/40">
                {row.map((cell, column) => (
                  <td
                    key={column}
                    title={cell ?? undefined}
                    className={cn(
                      "truncate border-r border-b px-2.5 py-1 last:border-r-0",
                      cellClass(table.columns[column]?.type ?? ""),
                    )}
                  >
                    {cell ?? (
                      <span className="text-faint-foreground">null</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {data.rows.length === 0 && (
          <p className="text-muted-foreground px-3 py-4 text-[13px]">
            {page === 0 ? "No rows yet." : "No more rows."}
          </p>
        )}
      </div>
      {(page > 0 || data.hasMore) && (
        <footer className="text-muted-foreground flex h-8 shrink-0 items-center justify-end gap-1 border-t px-2 text-[11px] tabular-nums">
          {data.rows.length > 0 && (
            <span className="mr-1">
              Rows {first}–{first + data.rows.length - 1}
            </span>
          )}
          <IconButton
            label="Previous rows"
            className="size-6"
            disabled={page === 0 || loading}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeftIcon className="size-3.5 stroke-[1.5]" />
          </IconButton>
          <IconButton
            label="Next rows"
            className="size-6"
            disabled={!data.hasMore || loading}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRightIcon className="size-3.5 stroke-[1.5]" />
          </IconButton>
        </footer>
      )}
    </div>
  );
};

const Tables = ({
  projectId,
  changedAt,
}: {
  projectId: Id<"projects">;
  /** The connection, and when the agent last changed the database. */
  changedAt: number;
}) => {
  const [asked, setAsked] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const version = `${changedAt}:${asked}`;
  const {
    data: tables,
    error,
    loading,
    reload,
  } = useRemote(version, projectId, (signal) => fetchTables(projectId, signal));

  if (error) return <Failure message={error} onRetry={reload} />;
  if (!tables) return <Loading>Reading your database…</Loading>;

  const refresh = (
    <IconButton
      label="Refresh"
      className="size-6"
      disabled={loading}
      onClick={() => setAsked(asked + 1)}
    >
      <RefreshCwIcon
        className={cn(
          "size-3.5 stroke-[1.5]",
          loading && "motion-safe:animate-spin",
        )}
      />
    </IconButton>
  );
  const settings = (
    <IconButton
      label="Database connection"
      className="size-6"
      onClick={() => openDatabaseDialog(projectId)}
    >
      <Settings2Icon className="size-3.5 stroke-[1.5]" />
    </IconButton>
  );

  const table =
    tables.find((found) => keyOf(found) === selected) ?? tables.at(0);
  if (!table) {
    return (
      <div className="relative size-full">
        <EmptyState icon={Table2Icon} className="size-full py-4">
          No tables yet. Ask the agent for what your app should store, and
          approve the change it suggests.
        </EmptyState>
        <div className="absolute top-1 right-1 flex">
          {refresh}
          {settings}
        </div>
      </div>
    );
  }

  return (
    <div className="flex size-full flex-col @xl/panel:flex-row">
      <div className="flex shrink-0 items-center gap-1 border-b px-2 py-1 @xl/panel:hidden">
        <div className="relative min-w-0 flex-1">
          <select
            aria-label="Table"
            value={keyOf(table)}
            onChange={(event) => setSelected(event.target.value)}
            className="bg-muted focus-visible:outline-ring h-7 w-full appearance-none truncate rounded-sm pr-7 pl-2 font-mono text-xs focus-visible:outline-2 pointer-coarse:h-10"
          >
            {tables.map((entry) => (
              <option key={keyOf(entry)} value={keyOf(entry)}>
                {titleOf(entry)}
              </option>
            ))}
          </select>
          <ChevronDownIcon
            aria-hidden
            className="text-muted-foreground pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 stroke-[1.5]"
          />
        </div>
        {refresh}
        {settings}
      </div>
      <nav
        aria-label="Tables"
        className="hidden w-52 shrink-0 flex-col border-r @xl/panel:flex"
      >
        <div className="flex h-8 shrink-0 items-center gap-0.5 pr-1 pl-3">
          <h3 className="label-micro min-w-0 flex-1 truncate">Tables</h3>
          {refresh}
          {settings}
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
          {tables.map((entry) => {
            const current = entry === table;
            const Icon = entry.isView ? ViewIcon : Table2Icon;
            return (
              <li key={keyOf(entry)}>
                <button
                  type="button"
                  aria-current={current || undefined}
                  title={titleOf(entry)}
                  onClick={() => setSelected(keyOf(entry))}
                  className={cn(
                    "focus-visible:outline-ring flex h-7 w-full items-center gap-2 rounded-sm px-1.5 text-left font-mono text-xs outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
                    current
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                  )}
                >
                  <Icon
                    aria-hidden
                    className="size-3.5 shrink-0 stroke-[1.5]"
                  />
                  <span className="truncate">{titleOf(entry)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="min-h-0 min-w-0 flex-1">
        <TableView
          key={keyOf(table)}
          projectId={projectId}
          table={table}
          version={version}
        />
      </div>
    </div>
  );
};

/** The panel's Database tab: the connected database's tables and rows. */
export const DatabaseView = ({ projectId }: { projectId: Id<"projects"> }) => {
  const summary = useQuery(api.projectDatabases.summary, { projectId });
  if (summary === undefined) return <Loading>Loading…</Loading>;
  if (summary === null) {
    return (
      <EmptyState
        icon={DatabaseIcon}
        className="size-full py-4"
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => openDatabaseDialog(projectId)}
          >
            Connect a database
          </Button>
        }
      >
        Connect your own Supabase or Neon database, and the agent can build apps
        that keep their data.
      </EmptyState>
    );
  }
  return (
    <Tables
      key={summary.connectedAt}
      projectId={projectId}
      changedAt={summary.changedAt}
    />
  );
};
