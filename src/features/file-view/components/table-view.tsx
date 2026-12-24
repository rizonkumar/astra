"use client";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronsUpDownIcon,
  Table2Icon,
} from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { EmptyState } from "@/components/empty-state";
import { useLiveText } from "@/features/editor/hooks/use-live-text";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  columnCount,
  findDelimiter,
  isNumeric,
  MAX_COLUMNS,
  nextSort,
  parseTable,
  sortRows,
  type Sort,
} from "../lib/table";
import { ViewBar, ViewFacts } from "./view-bar";

const ROW_HEIGHT = 28;
/** Rows drawn above and below the ones in view. */
const OVERSCAN = 12;
/** Rows looked at to size the columns. */
const SAMPLE_ROWS = 200;
const MIN_CHARS = 6;
const MAX_CHARS = 40;

const count = (value: number, one: string) =>
  `${value.toLocaleString()} ${value === 1 ? one : `${one}s`}`;

const SORT_ICONS = { ascending: ArrowUpIcon, descending: ArrowDownIcon };

/** The rows in view of a scroller whose rows are all equally high. */
const useVisibleRows = (total: number) => {
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 800 });
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () =>
      setView((current) => {
        // Only a change of rows is worth a render.
        const top = Math.floor(element.scrollTop / ROW_HEIGHT) * ROW_HEIGHT;
        const height = element.clientHeight;
        return top === current.top && height === current.height
          ? current
          : { top, height };
      });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, []);
  // Fewer rows after an edit: the scroller itself moves up afterwards.
  const first = Math.min(Math.floor(view.top / ROW_HEIGHT), total);
  return {
    scroller,
    from: Math.max(0, first - OVERSCAN),
    to: Math.min(total, first + Math.ceil(view.height / ROW_HEIGHT) + OVERSCAN),
  };
};

const Spacer = ({ rows, columns }: { rows: number; columns: number }) =>
  rows > 0 && (
    <tr aria-hidden style={{ height: rows * ROW_HEIGHT }}>
      <td colSpan={columns} />
    </tr>
  );

/** CSV or TSV text as a table that sorts, with its first line as the header. */
export const TextTable = ({
  text,
  name,
  isCut = false,
  trailing,
}: {
  text: string;
  name: string;
  /** `text` is only the start of the file. */
  isCut?: boolean;
  trailing?: ReactNode;
}) => {
  const table = useMemo(
    () => parseTable(text, findDelimiter(text, name)),
    [text, name],
  );
  const { header, rows } = table;
  const columns = useMemo(() => {
    // Spread over the whole file: later rows are often longer ("Row 9999").
    const step = Math.ceil(rows.length / SAMPLE_ROWS);
    const sample = rows.filter((_, index) => (index + 1) % step === 0);
    return Array.from({ length: columnCount(table) }, (_, index) => {
      const label = header[index]?.trim() ?? "";
      const longest = sample.reduce(
        (most, row) => Math.max(most, row[index]?.length ?? 0),
        // Room for the sort arrow.
        label.length + 3,
      );
      return {
        label,
        numeric: isNumeric(rows, index),
        width: Math.min(Math.max(longest, MIN_CHARS), MAX_CHARS),
      };
    });
  }, [table, header, rows]);

  const [chosen, setSort] = useState<Sort | null>(null);
  // An edit may have taken the sorted column away.
  const sort = chosen && chosen.column < columns.length ? chosen : null;
  const order = useMemo(
    () => (sort ? sortRows(rows, sort) : null),
    [rows, sort],
  );
  const { scroller, from, to } = useVisibleRows(rows.length);

  if (columns.length === 0) {
    return (
      <EmptyState icon={Table2Icon} className="size-full">
        This file is empty. Switch to the source to write in it.
      </EmptyState>
    );
  }

  const notes = [
    (table.moreRows || isCut) && `only the first ${count(rows.length, "row")}`,
    table.moreColumns && `only the first ${MAX_COLUMNS} columns`,
    table.openQuote !== null &&
      !isCut &&
      `the quote on line ${table.openQuote} is never closed`,
  ].filter(Boolean);
  const facts =
    table.moreRows || isCut
      ? count(columns.length, "column")
      : `${count(rows.length, "row")} · ${count(columns.length, "column")}`;
  const numberChars = String(rows.length).length + 3;
  const totalChars = columns.reduce(
    (total, { width }) => total + width,
    numberChars,
  );

  return (
    <div className="flex size-full min-w-0 flex-col">
      <ViewBar label="Table">
        <ViewFacts>
          {facts}
          {notes.length > 0 && (
            <span className="text-foreground"> · Shows {notes.join(", ")}</span>
          )}
        </ViewFacts>
        {trailing && <span className="ml-auto shrink-0">{trailing}</span>}
      </ViewBar>
      <div
        ref={scroller}
        role="region"
        aria-label={`Table of ${name}`}
        tabIndex={0}
        className="focus-visible:outline-ring min-h-0 flex-1 overflow-auto overscroll-contain outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <table
          aria-rowcount={rows.length + 1}
          // Sized by the columns, so scrolling never moves them.
          style={{ width: `calc(${totalChars}ch + ${columns.length * 20}px)` }}
          className="table-fixed border-separate border-spacing-0 font-mono text-xs"
        >
          <colgroup>
            <col style={{ width: `${numberChars}ch` }} />
            {columns.map(({ width }, index) => (
              <col key={index} style={{ width: `calc(${width}ch + 20px)` }} />
            ))}
          </colgroup>
          <thead>
            <tr aria-rowindex={1}>
              <th
                scope="col"
                className="bg-sidebar sticky top-0 left-0 z-20 border-r border-b"
              >
                <span className="sr-only">Row</span>
              </th>
              {columns.map(({ label, numeric }, index) => {
                const direction =
                  sort?.column === index ? sort.direction : null;
                const Icon = direction
                  ? SORT_ICONS[direction]
                  : ChevronsUpDownIcon;
                return (
                  <th
                    key={index}
                    scope="col"
                    aria-sort={direction ?? undefined}
                    className="bg-sidebar sticky top-0 z-10 border-r border-b p-0 font-medium"
                  >
                    <button
                      type="button"
                      title={label || undefined}
                      onClick={() => setSort(nextSort(sort, index))}
                      className={cn(
                        "group/sort hover:bg-muted focus-visible:outline-ring flex h-7 w-full items-center gap-1 px-2 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-11",
                        numeric && "flex-row-reverse",
                      )}
                    >
                      <span
                        className={cn(
                          "min-w-0 truncate",
                          !label && "text-faint-foreground",
                        )}
                      >
                        {label || `Column ${index + 1}`}
                      </span>
                      <Icon
                        aria-hidden
                        className={cn(
                          "size-3 shrink-0",
                          direction
                            ? "text-foreground"
                            : "text-muted-foreground opacity-0 group-hover/sort:opacity-100 group-focus-visible/sort:opacity-100",
                        )}
                      />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <Spacer rows={from} columns={columns.length + 1} />
            {Array.from({ length: to - from }, (_, offset) => {
              const place = from + offset;
              const index = order?.[place] ?? place;
              const row = rows[index];
              return (
                <tr
                  key={index}
                  aria-rowindex={place + 2}
                  className="group/row"
                  style={{ height: ROW_HEIGHT }}
                >
                  <th
                    scope="row"
                    className="bg-background text-faint-foreground group-hover/row:bg-muted sticky left-0 z-[5] border-r border-b px-2 text-right font-normal tabular-nums"
                  >
                    {index + 1}
                  </th>
                  {columns.map(({ numeric }, column) => (
                    <td
                      key={column}
                      title={
                        (row[column]?.length ?? 0) > MAX_CHARS
                          ? row[column]
                          : undefined
                      }
                      className={cn(
                        "group-hover/row:bg-muted/50 truncate border-r border-b px-2",
                        numeric && "text-right tabular-nums",
                      )}
                    >
                      {row[column]}
                    </td>
                  ))}
                </tr>
              );
            })}
            <Spacer rows={rows.length - to} columns={columns.length + 1} />
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="text-muted-foreground sticky left-0 w-fit px-3 py-3 text-xs">
            No rows under the header.
          </p>
        )}
      </div>
    </div>
  );
};

/** A CSV or TSV file as a table, following its editors as they change it. */
export const TableView = ({
  fileId,
  name,
  saved,
}: {
  fileId: Id<"files">;
  name: string;
  /** The file's saved text. */
  saved: string;
}) => {
  const text = useDeferredValue(useLiveText(fileId, saved));
  return <TextTable text={text} name={name} />;
};
