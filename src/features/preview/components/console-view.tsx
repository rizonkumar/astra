"use client";

import {
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  EraserIcon,
  InfoIcon,
  SquareChevronRightIcon,
  TriangleAlertIcon,
  WrenchIcon,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, type UIEvent } from "react";
import { create } from "zustand";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { askAgentToFix } from "@/features/editor/lib/agent-bridge";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { cn } from "@/lib/utils";

import type { ConsoleLevel } from "../lib/preview-messages";
import {
  filterEntries,
  useConsoleStore,
  type ConsoleEntry,
  type ConsoleFilter,
} from "../store/use-console-store";

const FILTERS: { id: ConsoleFilter; label: string }[] = [
  { id: "all", label: "All levels" },
  { id: "warnings", label: "Warnings and errors" },
  { id: "errors", label: "Errors" },
];

/** Shared by the list and the actions beside the tab. */
const useFilter = create<{
  filter: ConsoleFilter;
  setFilter: (filter: ConsoleFilter) => void;
}>((set) => ({
  filter: "all",
  setFilter: (filter) => set({ filter }),
}));

export const ConsoleActions = () => {
  const { filter, setFilter } = useFilter();
  const empty = useConsoleStore((store) => store.entries.length === 0);
  return (
    <>
      <Select
        value={filter}
        onValueChange={(value) => setFilter(value as ConsoleFilter)}
      >
        <SelectTrigger
          size="sm"
          aria-label="Console levels"
          className="text-muted-foreground hover:text-foreground h-6 gap-1 border-0 bg-transparent px-1.5 text-[12px] shadow-none data-[size=sm]:h-6 dark:bg-transparent"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {FILTERS.map(({ id, label }) => (
            <SelectItem key={id} value={id}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <IconButton
        label="Clear console"
        className="size-6"
        disabled={empty}
        onClick={() => useConsoleStore.getState().clear()}
      >
        <EraserIcon className="size-3.5 stroke-[1.5]" />
      </IconButton>
    </>
  );
};

const LevelIcon = ({ level }: { level: ConsoleLevel }) => {
  const className = "mt-0.5 size-3.5 shrink-0 stroke-[1.5]";
  if (level === "error") {
    return (
      <CircleAlertIcon
        aria-label="Error"
        className={cn(className, "text-destructive")}
      />
    );
  }
  if (level === "warn") {
    return (
      <TriangleAlertIcon
        aria-label="Warning"
        className={cn(className, "text-warning")}
      />
    );
  }
  const Icon = level === "info" ? InfoIcon : ChevronRightIcon;
  return (
    <Icon aria-hidden className={cn(className, "text-faint-foreground")} />
  );
};

const ConsoleRow = ({
  entry,
  canFix,
}: {
  entry: ConsoleEntry;
  canFix: boolean;
}) => (
  <li className="group hover:bg-muted/60 flex min-h-7 items-start gap-2 px-3 py-1.5 font-mono text-xs leading-[18px]">
    <LevelIcon level={entry.level} />
    <pre
      className={cn(
        "min-w-0 flex-1 font-mono break-words whitespace-pre-wrap",
        entry.level === "debug" && "text-muted-foreground",
      )}
    >
      {entry.text}
    </pre>
    {entry.count > 1 && (
      <span
        aria-label={`Printed ${entry.count} times`}
        className="bg-muted text-muted-foreground shrink-0 rounded-full px-1.5 text-[11px] tabular-nums"
      >
        {entry.count}
      </span>
    )}
    {canFix && entry.level === "error" && (
      <Button
        variant="outline"
        size="xs"
        title="Fix with agent"
        className="-my-0.5 shrink-0 font-sans opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
        onClick={() =>
          askAgentToFix({ title: "Preview console", output: entry.text })
        }
      >
        <WrenchIcon strokeWidth={1.5} />
        {/* In a narrow panel the message needs the room. */}
        <span className="@max-3xl/panel:sr-only">Fix with agent</span>
      </Button>
    )}
  </li>
);

/** Close enough to the end to keep following new messages. */
const FOLLOW_DISTANCE = 24;

/** What the previewed app logged, its uncaught errors and failed requests. */
export const ConsoleView = () => {
  const entries = useConsoleStore((store) => store.entries);
  const filter = useFilter((store) => store.filter);
  const aiFeatures = useAiFeatures();
  const listRef = useRef<HTMLUListElement>(null);
  const following = useRef(true);
  const shown = useMemo(
    () => filterEntries(entries, filter),
    [entries, filter],
  );

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && following.current) list.scrollTop = list.scrollHeight;
  }, [shown]);

  if (entries.length === 0) {
    return (
      <EmptyState icon={SquareChevronRightIcon} className="size-full py-4">
        Nothing logged. Messages, errors and failed requests from the running
        preview show here.
      </EmptyState>
    );
  }
  if (shown.length === 0) {
    return (
      <EmptyState icon={CircleCheckIcon} className="size-full py-4">
        {filter === "errors" ? "No errors." : "No warnings or errors."}
      </EmptyState>
    );
  }
  return (
    <ul
      ref={listRef}
      aria-label="Console messages"
      tabIndex={0}
      onScroll={({ currentTarget: list }: UIEvent<HTMLUListElement>) => {
        following.current =
          list.scrollHeight - list.scrollTop - list.clientHeight <
          FOLLOW_DISTANCE;
      }}
      className="divide-border/60 focus-visible:outline-ring size-full divide-y overflow-y-auto outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      {shown.map((entry) => (
        <ConsoleRow key={entry.id} entry={entry} canFix={aiFeatures} />
      ))}
    </ul>
  );
};
