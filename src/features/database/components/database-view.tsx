"use client";

import { useQuery } from "convex/react";
import {
  ChevronDownIcon,
  DatabaseIcon,
  RefreshCwIcon,
  Settings2Icon,
  Table2Icon,
  ViewIcon,
} from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useRemote } from "../hooks/use-remote";
import { fetchTables } from "../lib/client";
import { keyOf, titleOf } from "../lib/types";
import { openDatabaseDialog } from "../store/use-database-dialog";
import { TableView } from "./table-view";

const Failure = ({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) => (
  <ErrorState onRetry={onRetry} className="size-full py-4">
    {message}
  </ErrorState>
);

const Loading = ({ children }: { children: string }) => (
  <EmptyState media={<Spinner />} className="size-full py-4">
    {children}
  </EmptyState>
);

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
