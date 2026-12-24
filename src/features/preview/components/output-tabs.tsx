"use client";

import { GitForkIcon } from "lucide-react";
import { useState } from "react";

import { Spinner } from "@/components/ui/spinner";
import { handleTablistKeyDown } from "@/lib/tablist";
import { cn } from "@/lib/utils";

import type { PreviewRuntime, PreviewState } from "../lib/preview-runtime";

const MAIN = "main";

/**
 * Whose output a terminal view shows: what the user picked, else the branch
 * they are looking at, else main.
 */
export const useOutputChoice = (
  runtime: PreviewRuntime | null,
  state: PreviewState | null,
  branchId: string | null,
) => {
  const [picked, setPicked] = useState<string | null>(null);
  const branches = state?.branchOutputs ?? [];
  const has = (id: string | null) =>
    id === MAIN || branches.some((branch) => branch.id === id);
  let selected = MAIN;
  if (picked && has(picked)) selected = picked;
  else if (branchId && has(branchId)) selected = branchId;
  const branch = branches.find(({ id }) => id === selected);
  return {
    selected,
    select: setPicked,
    /** The branch whose output it is, null for main. */
    branchId: selected === MAIN ? null : selected,
    source: branch?.log ?? runtime?.output ?? null,
  };
};

/** Main and every branch with output, as tabs. Nothing while only main has some. */
export const OutputTabs = ({
  state,
  selected,
  onSelect,
  className,
}: {
  state: PreviewState | null;
  selected: string;
  onSelect: (id: string) => void;
  className?: string;
}) => {
  if (!state || state.branchOutputs.length === 0) return null;
  const tabs = [
    { id: MAIN, name: MAIN, command: null },
    ...state.branchOutputs,
  ];
  return (
    <div
      role="tablist"
      aria-label="Output of"
      onKeyDown={handleTablistKeyDown}
      className={cn(
        "flex min-w-0 gap-0.5 overflow-x-auto [scrollbar-width:none]",
        className,
      )}
    >
      {tabs.map(({ id, name, command }) => (
        <button
          key={id}
          type="button"
          role="tab"
          title={name}
          aria-selected={id === selected}
          tabIndex={id === selected ? 0 : -1}
          onClick={() => onSelect(id)}
          className={cn(
            "focus-visible:outline-ring flex h-6 max-w-44 shrink-0 items-center gap-1 rounded-sm px-1.5 font-mono text-[11px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-9",
            id === selected
              ? "bg-muted text-foreground"
              : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
          )}
        >
          {command ? (
            <Spinner className="size-3 shrink-0" />
          ) : (
            id !== MAIN && (
              <GitForkIcon
                aria-hidden
                className="size-3 shrink-0 stroke-[1.5]"
              />
            )
          )}
          <span className="truncate">{name.replace(/^flint\//, "")}</span>
        </button>
      ))}
    </div>
  );
};
