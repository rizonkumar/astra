"use client";

import { ChevronRightIcon, MinusIcon, PlusIcon, Undo2Icon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import type { GitChange, GitChangeKind } from "../lib/types";

export const CHANGE_KIND: Record<
  GitChangeKind,
  { letter: string; label: string; className: string }
> = {
  added: { letter: "A", label: "Added", className: "text-success" },
  modified: { letter: "M", label: "Modified", className: "text-warning" },
  deleted: { letter: "D", label: "Deleted", className: "text-destructive" },
};

const splitName = (path: string) => {
  const index = path.lastIndexOf("/");
  return index === -1
    ? { name: path, folder: "" }
    : { name: path.slice(index + 1), folder: path.slice(0, index) };
};

const RowAction = ({
  label,
  file,
  onClick,
  disabled,
  children,
}: {
  label: string;
  /** The file it is about, when it sits in that file's row. */
  file?: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="pointer-coarse:size-10"
        aria-label={file ? `${label}: ${file}` : label}
        disabled={disabled}
        onClick={onClick}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

interface ChangesSectionProps {
  title: string;
  changes: GitChange[];
  staged: boolean;
  /** Files with some changes staged and some not. */
  partial: ReadonlySet<string>;
  /** Disables discards and staging while a sync runs. */
  busy: boolean;
  onOpen: (change: GitChange) => void;
  onToggleStaged: (paths: string[]) => void;
  onDiscard: (paths: string[]) => void;
}

/** One collapsible group of changes ("Staged changes" / "Changes"), VS Code style. */
export const ChangesSection = ({
  title,
  changes,
  staged,
  partial,
  busy,
  onOpen,
  onToggleStaged,
  onDiscard,
}: ChangesSectionProps) => {
  const [open, setOpen] = useState(true);
  if (changes.length === 0) return null;
  const allPaths = changes.map((change) => change.path);
  const ToggleIcon = staged ? MinusIcon : PlusIcon;
  const toggleLabel = staged ? "Unstage" : "Stage";

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="group/section flex h-7 items-center gap-1 pr-2 pl-1 pointer-coarse:h-10">
        <CollapsibleTrigger className="hover:text-foreground focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-1 rounded-sm text-left focus-visible:outline-2 pointer-coarse:h-10">
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-muted-foreground size-3.5 shrink-0 stroke-[1.5]",
              open && "rotate-90",
            )}
          />
          <span className="label-micro truncate">{title}</span>
        </CollapsibleTrigger>
        <div className="flex items-center opacity-0 group-focus-within/section:opacity-100 group-hover/section:opacity-100 pointer-coarse:opacity-100">
          {!staged && (
            <RowAction
              label="Discard all changes"
              disabled={busy}
              onClick={() => onDiscard(allPaths)}
            >
              <Undo2Icon />
            </RowAction>
          )}
          <RowAction
            label={`${toggleLabel} all changes`}
            onClick={() => onToggleStaged(allPaths)}
          >
            <ToggleIcon />
          </RowAction>
        </div>
        <span className="bg-muted text-muted-foreground rounded-full px-1.5 font-mono text-[11px] tabular-nums">
          {changes.length}
        </span>
      </div>
      <CollapsibleContent asChild>
        <ul aria-label={title}>
          {changes.map((change) => {
            const kind = CHANGE_KIND[change.kind];
            const { name, folder } = splitName(change.path);
            const partly = partial.has(change.path);
            return (
              <li
                key={change.path}
                className="group/row hover:bg-muted/60 focus-within:bg-muted/60 flex h-7 items-center gap-1 pr-2 pl-6 pointer-coarse:h-10"
              >
                <button
                  type="button"
                  onClick={() => onOpen(change)}
                  title={change.path}
                  aria-label={`${[name, folder].filter(Boolean).join(" ")}, ${kind.label}${change.conflict ? ", conflict" : ""}${partly ? ", partly staged" : ""}. Show diff`}
                  className="focus-visible:outline-ring flex min-w-0 flex-1 items-baseline gap-1.5 rounded-sm text-left text-[13px] focus-visible:outline-2 pointer-coarse:py-2.5"
                >
                  <span
                    className={cn(
                      "truncate",
                      change.kind === "deleted" &&
                        "text-muted-foreground line-through",
                    )}
                  >
                    {name}
                  </span>{" "}
                  {folder && (
                    <span className="text-muted-foreground min-w-0 truncate text-xs">
                      {folder}
                    </span>
                  )}
                </button>
                <div className="flex items-center opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100">
                  <RowAction
                    label="Discard changes"
                    file={name}
                    disabled={busy}
                    onClick={() => onDiscard([change.path])}
                  >
                    <Undo2Icon />
                  </RowAction>
                  <RowAction
                    label={toggleLabel}
                    file={name}
                    onClick={() => onToggleStaged([change.path])}
                  >
                    <ToggleIcon />
                  </RowAction>
                </div>
                {partly && (
                  <span
                    title="Some changes are staged, some are not"
                    className="text-muted-foreground shrink-0 font-mono text-[11px]"
                  >
                    partial
                  </span>
                )}
                {change.conflict && (
                  <span className="text-warning font-mono text-[11px]">
                    conflict
                  </span>
                )}
                <span
                  aria-hidden
                  title={kind.label}
                  className={cn(
                    "w-3 shrink-0 text-center font-mono text-xs font-medium",
                    kind.className,
                  )}
                >
                  {kind.letter}
                </span>
              </li>
            );
          })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
};
