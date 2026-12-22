"use client";

import { useMemo, useState } from "react";

import { FileTypeIcon } from "@/components/file-type-icon";
import {
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  useCloseOverlay,
  WorkbenchCommand,
  WorkbenchDialog,
} from "@/features/workbench/components/workbench-dialog";

import { openLocation } from "../lib/navigation";
import type { CodeLocation } from "../lib/protocol";
import { useIntelStore } from "../store/use-intel-store";

/** Enough to choose from; typing narrows the rest. */
const MAX_SHOWN = 200;

/** The line with the symbol emphasised, starting where the code starts. */
const LineText = ({ location }: { location: CodeLocation }) => {
  const { lineText, column, length } = location;
  const indent = lineText.length - lineText.trimStart().length;
  // A long line is cut from the left so the symbol stays in view.
  const start = Math.max(Math.min(indent, column), column - 40);
  return (
    <span className="min-w-0 flex-1 truncate font-mono text-xs">
      {start > indent && "…"}
      {lineText.slice(start, column)}
      <mark className="text-foreground bg-transparent font-semibold">
        {lineText.slice(column, column + length)}
      </mark>
      {lineText.slice(column + length)}
    </span>
  );
};

const References = ({
  symbol,
  locations,
}: {
  symbol: string;
  locations: CodeLocation[];
}) => {
  const close = useCloseOverlay();
  const [search, setSearch] = useState("");

  const { groups, matches } = useMemo(() => {
    const query = search.trim().toLowerCase();
    const found = locations.filter(
      ({ path, lineText }) =>
        !query ||
        path.toLowerCase().includes(query) ||
        lineText.toLowerCase().includes(query),
    );
    const byPath = new Map<string, CodeLocation[]>();
    for (const location of found.slice(0, MAX_SHOWN)) {
      const group = byPath.get(location.path);
      if (group) group.push(location);
      else byPath.set(location.path, [location]);
    }
    return { groups: [...byPath], matches: found.length };
  }, [locations, search]);

  return (
    <WorkbenchCommand shouldFilter={false}>
      <CommandInput
        autoFocus
        value={search}
        onValueChange={setSearch}
        placeholder={`${locations.length} ${locations.length === 1 ? "place uses" : "places use"} ${symbol || "this"}`}
        aria-label="Filter references"
      />
      <CommandList>
        <CommandEmpty>No references match.</CommandEmpty>
        {groups.map(([path, items]) => (
          <CommandGroup
            key={path}
            heading={
              <span className="flex min-w-0 items-center gap-1.5 tracking-normal normal-case">
                <FileTypeIcon
                  fileName={path.split("/").pop() ?? path}
                  className="size-3.5 shrink-0"
                />
                <span className="truncate font-mono">{path}</span>
              </span>
            }
          >
            {items.map((location) => (
              <CommandItem
                key={`${location.line}:${location.column}`}
                value={`${path}:${location.line}:${location.column}`}
                onSelect={() =>
                  close(() => openLocation(location), { movesFocus: true })
                }
              >
                <span className="text-faint-foreground w-9 shrink-0 text-right font-mono text-[11px] tabular-nums">
                  {location.line}
                </span>
                <LineText location={location} />
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
        {matches > MAX_SHOWN && (
          <p className="text-muted-foreground px-3 py-2 text-xs">
            Showing the first {MAX_SHOWN} of {matches}. Type to narrow them
            down.
          </p>
        )}
      </CommandList>
    </WorkbenchCommand>
  );
};

/** ⇧F12: every place a symbol is used, or its definitions when it has several. */
export const ReferencesDialog = () => {
  const references = useIntelStore((store) => store.references);
  return (
    <WorkbenchDialog
      overlay="references"
      title="References"
      description="Choose a place to open it in the editor"
      className="sm:max-w-2xl"
    >
      {references && <References {...references} />}
    </WorkbenchDialog>
  );
};
