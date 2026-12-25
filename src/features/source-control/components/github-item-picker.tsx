"use client";

import { useState, type ReactNode } from "react";

import { ErrorState } from "@/components/error-state";
import { ListSkeleton } from "@/components/skeletons";
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useDebouncedValue } from "@/features/workbench/hooks/use-debounced-value";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitRequest } from "../hooks/use-git-request";

const SEARCH_DELAY_MS = 300;

/**
 * A button that opens a search over open issues or pull requests of the
 * project's GitHub repository.
 */
export const GithubItemPicker = <T extends { number: number; title: string }>({
  projectId,
  path,
  itemsOf,
  noun,
  icon,
  label,
  note,
  detailOf,
  onPick,
  className,
}: {
  projectId: Id<"projects">;
  /** The `/api/git` route that lists them. */
  path: string;
  itemsOf: (data: Record<string, T[]>) => T[] | undefined;
  /** "issue" or "pull request". */
  noun: string;
  icon: ReactNode;
  label: string;
  /** What picking one does. */
  note: string;
  /** A short extra per row: a label, the author. */
  detailOf: (item: T) => string | null | undefined;
  onPick: (item: T) => void;
  className?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const query = useDebouncedValue(search.trim(), SEARCH_DELAY_MS);
  const { data, error, loading, refresh } = useGitRequest<Record<string, T[]>>(
    path,
    open ? { projectId, q: query } : null,
  );
  const items = data && itemsOf(data);

  const renderList = () => {
    if (error) {
      return (
        <ErrorState
          size="inline"
          title={`Couldn't load ${noun}s`}
          onRetry={refresh}
          className="px-3 py-2.5"
        >
          {error}
        </ErrorState>
      );
    }
    if (loading || !items) {
      return (
        <ListSkeleton
          rows={4}
          icon
          className="px-3 py-1.5"
          label={`Loading ${noun}s`}
        />
      );
    }
    if (items.length === 0) {
      return (
        <p className="text-muted-foreground px-3 py-4 text-center text-[13px]">
          {query
            ? `No open ${noun} matches.`
            : `This repository has no open ${noun}s.`}
        </p>
      );
    }
    return items.map((item) => {
      const detail = detailOf(item);
      return (
        <CommandItem
          key={item.number}
          value={String(item.number)}
          title={item.title}
          onSelect={() => {
            setOpen(false);
            onPick(item);
          }}
          className="mx-1 gap-2 first:mt-1 last:mb-1 pointer-coarse:min-h-11 [&>svg]:stroke-[1.5]"
        >
          {icon}
          <span className="min-w-0 flex-1 truncate">{item.title}</span>
          {detail && (
            <span className="bg-muted text-muted-foreground max-w-24 shrink-0 truncate rounded-full px-1.5 text-[11px]">
              {detail}
            </span>
          )}
          <span className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums">
            #{item.number}
          </span>
        </CommandItem>
      );
    });
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
    >
      <PopoverTrigger className={className}>
        {icon}
        {label}
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        align="start"
        collisionPadding={12}
        className="w-[min(26rem,calc(100vw-1.5rem))] p-0"
      >
        <Command shouldFilter={false}>
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder={`Search open ${noun}s or type a number`}
          />
          <CommandList>{renderList()}</CommandList>
        </Command>
        <p className="text-faint-foreground border-t px-3 py-2 text-xs">
          {note}
        </p>
      </PopoverContent>
    </Popover>
  );
};
