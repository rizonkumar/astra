"use client";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  BracesIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FilterXIcon,
  KeyRoundIcon,
  SheetIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Spinner } from "@/components/ui/spinner";
import { FilterField } from "@/features/preview/components/filter-field";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { getApiErrorMessage } from "@/features/projects/utils/api-error";
import { useDebouncedValue } from "@/features/workbench/hooks/use-debounced-value";
import { plural } from "@/lib/format";
import { saveFile } from "@/lib/save-file";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useRemote } from "../hooks/use-remote";
import { fetchCsv, fetchRow, fetchRows } from "../lib/client";
import { csvLine, isCut, rowAsJson } from "../lib/table-text";
import {
  keyOf,
  titleOf,
  type DatabaseColumn,
  type DatabaseTable,
  type TableQuery,
} from "../lib/types";

const PAGE_SIZE = 50;
const FILTER_DELAY_MS = 300;

const NUMERIC = /^(smallint|integer|bigint|numeric|real|double precision)/;

/** Ids give way to what they identify; numbers line up. */
const cellClass = (type: string) =>
  cn(
    type === "uuid" ? "max-w-32" : "max-w-80",
    NUMERIC.test(type) && "text-right tabular-nums",
  );

/** A place in the grid; row -1 is the column names. */
interface Place {
  row: number;
  column: number;
}

const placeOf = (target: EventTarget | null): Place | null => {
  const cell =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-cell]")
      : null;
  if (!cell) return null;
  const [row, column] = cell.dataset.cell!.split(":").map(Number);
  return { row, column };
};

type Sort = TableQuery["sort"];

/** Up, down, then back to the table's own order. */
const nextSort = (sort: Sort, column: string): Sort => {
  if (sort?.column !== column) return { column, descending: false };
  return sort.descending ? null : { column, descending: true };
};

const describeColumn = (column: DatabaseColumn) =>
  [
    column.type,
    !column.nullable && "not null",
    column.references && `references ${column.references}`,
  ]
    .filter(Boolean)
    .join(", ");

const ExportButton = ({
  projectId,
  table,
  query,
}: {
  projectId: Id<"projects">;
  table: DatabaseTable;
  query: TableQuery;
}) => {
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const { file, rows, hasMore, hasCutValues } = await fetchCsv(
        projectId,
        table,
        query,
      );
      const name = `${titleOf(table)}.csv`;
      saveFile(file, name);
      const missing = [
        hasMore && `The table has more rows than fit in one file.`,
        hasCutValues && "Very long values were shortened.",
      ].filter(Boolean);
      const text = `Saved ${hasMore ? "the first " : ""}${plural(rows, "row")} to ${name}`;
      if (missing.length > 0) {
        toast.warning(text, { description: missing.join(" ") });
      } else toast.success(text);
    } catch (error) {
      toast.error(
        getApiErrorMessage(
          error,
          "Couldn't export the table. Check your connection and try again.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <IconButton
      label={query.filter ? "Export matching rows as CSV" : "Export as CSV"}
      className="size-6"
      disabled={saving}
      onClick={() => void save()}
    >
      {saving ? (
        <Spinner className="size-3.5" />
      ) : (
        <DownloadIcon className="size-3.5 stroke-[1.5]" />
      )}
    </IconButton>
  );
};

/** One table's rows, a page at a time: sorted, filtered, copied, exported. */
export const TableView = ({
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
  const [sort, setSort] = useState<Sort>(null);
  const [text, setText] = useState("");
  const settled = useDebouncedValue(text.trim(), FILTER_DELAY_MS);
  // Emptied at once: there is nothing more to wait for.
  const filter = text.trim() ? settled : "";
  const [lastFilter, setLastFilter] = useState(filter);
  if (filter !== lastFilter) {
    setLastFilter(filter);
    setPage(0);
  }
  const query: TableQuery = { sort, filter };
  const { data, error, loading, reload } = useRemote(
    JSON.stringify([version, page, query]),
    keyOf(table),
    // With what it answers: a copied row is looked up in the same list.
    async (signal) => ({
      ...(await fetchRows(projectId, table, query, page, signal)),
      query,
      page,
    }),
  );

  const [focused, setFocused] = useState<Place>({ row: -1, column: 0 });
  const [menuAt, setMenuAt] = useState<Place | null>(null);
  const gridRef = useRef<HTMLTableElement>(null);
  const rowCount = data?.rows.length ?? 0;
  /** The one cell Tab reaches; the arrow keys go on from there. */
  const stop: Place = {
    row: Math.min(focused.row, rowCount - 1),
    column: focused.column,
  };
  const tabIndexAt = (row: number, column: number) =>
    row === stop.row && column === stop.column ? 0 : -1;
  const focusCell = ({ row, column }: Place) =>
    gridRef.current
      ?.querySelector<HTMLElement>(`[data-cell="${row}:${column}"]`)
      ?.focus();

  const sortBy = (next: Sort) => {
    setSort(next);
    setPage(0);
  };

  const copy = async (place: Place, as: "value" | "json" | "csv") => {
    if (!data) return;
    let row = data.rows[place.row];
    if (!row) return;
    try {
      const wanted = as === "value" ? [row[place.column]] : row;
      if (wanted.some(isCut)) {
        const whole = await fetchRow(
          projectId,
          table,
          data.query,
          data.page * PAGE_SIZE + place.row,
        );
        // Someone may have added or removed rows since the list was read.
        const isSame = row.every((cell, index) =>
          cell !== null && isCut(cell)
            ? whole[index]?.startsWith(cell.slice(0, -1))
            : cell === whole[index],
        );
        if (!isSame) {
          toast.error("The rows changed since. Refresh and try again.");
          return;
        }
        row = whole;
      }
      const value = row[place.column];
      await navigator.clipboard.writeText(
        as === "json"
          ? rowAsJson(table.columns, row)
          : as === "csv"
            ? csvLine(row)
            : (value ?? ""),
      );
      toast.success(as === "value" ? "Copied the value" : "Copied the row");
    } catch (cause) {
      toast.error(getApiErrorMessage(cause, "Couldn't copy. Try again."));
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const place = placeOf(event.target);
    if (!place) return;
    const { row, column } = place;
    if (
      event.key.toLowerCase() === "c" &&
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      !event.altKey
    ) {
      // Text picked with the mouse is copied as usual.
      if (row < 0 || !window.getSelection()?.isCollapsed) return;
      event.preventDefault();
      void copy(place, "value");
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const last = table.columns.length - 1;
    const target = {
      ArrowUp: { row: row - 1, column },
      ArrowDown: { row: row + 1, column },
      ArrowLeft: { row, column: column - 1 },
      ArrowRight: { row, column: column + 1 },
      Home: { row, column: 0 },
      End: { row, column: last },
      PageUp: { row: -1, column },
      PageDown: { row: rowCount - 1, column },
    }[event.key];
    if (!target) return;
    event.preventDefault();
    focusCell({
      row: Math.min(Math.max(target.row, -1), rowCount - 1),
      column: Math.min(Math.max(target.column, 0), last),
    });
  };

  const first = (data?.page ?? 0) * PAGE_SIZE + 1;
  let body;
  if (error) {
    body = (
      <ErrorState onRetry={reload} className="py-4">
        {error}
      </ErrorState>
    );
  } else if (!data) {
    body = (
      <EmptyState media={<Spinner />} className="py-4">
        Loading rows…
      </EmptyState>
    );
  } else if (rowCount === 0 && data.query.filter && data.page === 0) {
    body = (
      <EmptyState
        icon={FilterXIcon}
        className="py-4"
        action={
          <Button variant="outline" size="sm" onClick={() => setText("")}>
            Show all rows
          </Button>
        }
      >
        No row has “{data.query.filter}” in it.
      </EmptyState>
    );
  } else {
    const menuColumn = menuAt ? table.columns[menuAt.column] : undefined;
    body = (
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            role="region"
            aria-label={`Rows of ${titleOf(table)}`}
            aria-busy={loading}
            onContextMenu={(event) => {
              const place = placeOf(event.target);
              // Beside the cells there is nothing to do.
              if (place) setMenuAt(place);
              else event.preventDefault();
            }}
            className="min-h-0 flex-1 overflow-auto"
          >
            <table
              ref={gridRef}
              role="grid"
              aria-label={titleOf(table)}
              onKeyDown={onKeyDown}
              onFocus={(event) => {
                const place = placeOf(event.target);
                if (place) setFocused(place);
              }}
              className="min-w-full border-separate border-spacing-0 text-left font-mono text-xs"
            >
              <thead>
                <tr>
                  {table.columns.map((column, index) => {
                    const sorted =
                      sort?.column === column.name ? sort : undefined;
                    const Arrow = sorted?.descending
                      ? ArrowDownIcon
                      : ArrowUpIcon;
                    return (
                      <th
                        key={column.name}
                        scope="col"
                        aria-sort={
                          sorted
                            ? sorted.descending
                              ? "descending"
                              : "ascending"
                            : undefined
                        }
                        className="bg-background sticky top-0 border-r border-b p-0 font-medium whitespace-nowrap last:border-r-0"
                      >
                        <button
                          type="button"
                          data-cell={`-1:${index}`}
                          tabIndex={tabIndexAt(-1, index)}
                          title={describeColumn(column)}
                          onClick={() => sortBy(nextSort(sort, column.name))}
                          className={cn(
                            "hover:bg-muted/60 focus-visible:outline-ring group/sort flex w-full items-center gap-1.5 px-2.5 py-1.5 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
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
                          <Arrow
                            aria-hidden
                            className={cn(
                              "size-3 shrink-0 stroke-[1.5]",
                              // The name stays over the numbers' end.
                              NUMERIC.test(column.type) && "order-first",
                              !sorted &&
                                "text-faint-foreground opacity-0 group-hover/sort:opacity-100",
                            )}
                          />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, index) => (
                  <tr key={index} className="hover:bg-muted/40">
                    {row.map((cell, column) => (
                      <td
                        key={column}
                        data-cell={`${index}:${column}`}
                        tabIndex={tabIndexAt(index, column)}
                        title={cell ?? undefined}
                        className={cn(
                          "focus:outline-ring truncate border-r border-b px-2.5 py-1 outline-none last:border-r-0 focus:outline-2 focus:-outline-offset-2 pointer-coarse:py-2.5",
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
            {rowCount === 0 && (
              <p className="text-muted-foreground px-3 py-4 text-[13px]">
                {data.page === 0 ? "No rows yet." : "No more rows."}
              </p>
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (menuAt) focusCell(menuAt);
          }}
        >
          {menuAt && menuAt.row >= 0 ? (
            <>
              <ContextMenuItem onSelect={() => void copy(menuAt, "value")}>
                <CopyIcon />
                Copy value
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={() => void copy(menuAt, "json")}>
                <BracesIcon />
                Copy row as JSON
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => void copy(menuAt, "csv")}>
                <SheetIcon />
                Copy row as CSV
              </ContextMenuItem>
            </>
          ) : (
            menuColumn && (
              <>
                <ContextMenuItem
                  onSelect={() =>
                    sortBy({ column: menuColumn.name, descending: false })
                  }
                >
                  <ArrowUpIcon />
                  Sort ascending
                </ContextMenuItem>
                <ContextMenuItem
                  onSelect={() =>
                    sortBy({ column: menuColumn.name, descending: true })
                  }
                >
                  <ArrowDownIcon />
                  Sort descending
                </ContextMenuItem>
                {sort && (
                  <ContextMenuItem onSelect={() => sortBy(null)}>
                    <XIcon />
                    Remove sorting
                  </ContextMenuItem>
                )}
              </>
            )
          )}
        </ContextMenuContent>
      </ContextMenu>
    );
  }

  return (
    <div className="flex size-full min-w-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b px-1.5 pointer-coarse:h-12">
        <FilterField
          label="Filter rows"
          value={text}
          onChange={setText}
          className="max-w-72 flex-1"
        />
        <span className="ml-auto" />
        <ExportButton projectId={projectId} table={table} query={query} />
      </div>
      {body}
      {data && (page > 0 || data.hasMore) && (
        <footer className="text-muted-foreground flex h-8 shrink-0 items-center justify-end gap-1 border-t px-2 text-[11px] tabular-nums pointer-coarse:h-11">
          {rowCount > 0 && (
            <span className="mr-1">
              Rows {first}–{first + rowCount - 1}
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
