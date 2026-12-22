"use client";

import { CircleDotIcon } from "lucide-react";
import { useState } from "react";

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
import type { IssueSummary } from "../lib/issues";

const SEARCH_DELAY_MS = 300;

/** Finds an open issue of the project's GitHub repository. */
export const IssuePicker = ({
  projectId,
  onPick,
  className,
}: {
  projectId: Id<"projects">;
  onPick: (issue: IssueSummary) => void;
  className?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const query = useDebouncedValue(search.trim(), SEARCH_DELAY_MS);
  const { data, error, loading, refresh } = useGitRequest<{
    issues: IssueSummary[];
  }>("issues", open ? { projectId, q: query } : null);

  const renderList = () => {
    if (error) {
      return (
        <ErrorState
          size="inline"
          title="Couldn't load issues"
          onRetry={refresh}
          className="px-3 py-2.5"
        >
          {error}
        </ErrorState>
      );
    }
    if (loading || !data) {
      return (
        <ListSkeleton
          rows={4}
          icon
          className="px-3 py-1.5"
          label="Loading issues"
        />
      );
    }
    if (data.issues.length === 0) {
      return (
        <p className="text-muted-foreground px-3 py-4 text-center text-[13px]">
          {query
            ? "No open issue matches."
            : "This repository has no open issues."}
        </p>
      );
    }
    return data.issues.map((issue) => (
      <CommandItem
        key={issue.number}
        value={String(issue.number)}
        title={issue.title}
        onSelect={() => {
          setOpen(false);
          onPick(issue);
        }}
        className="mx-1 gap-2 first:mt-1 last:mb-1 pointer-coarse:min-h-11"
      >
        <CircleDotIcon aria-hidden className="stroke-[1.5]" />
        <span className="min-w-0 flex-1 truncate">{issue.title}</span>
        {issue.labels[0] && (
          <span className="bg-muted text-muted-foreground max-w-24 shrink-0 truncate rounded-full px-1.5 text-[11px]">
            {issue.labels[0]}
          </span>
        )}
        <span className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums">
          #{issue.number}
        </span>
      </CommandItem>
    ));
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
        <CircleDotIcon />
        Start from an issue
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(26rem,calc(100vw-1.5rem))] p-0"
      >
        <Command shouldFilter={false}>
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder="Search open issues or type a number"
          />
          <CommandList>{renderList()}</CommandList>
        </Command>
        <p className="text-faint-foreground border-t px-3 py-2 text-xs">
          Starts the agent on a new branch. Its pull request will close the
          issue.
        </p>
      </PopoverContent>
    </Popover>
  );
};
