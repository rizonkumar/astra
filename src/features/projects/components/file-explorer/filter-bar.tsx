"use client";

import { ListFilterIcon, XIcon } from "lucide-react";
import type { RefObject } from "react";

import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { plural } from "@/lib/format";

interface FilterBarProps {
  inputRef: RefObject<HTMLInputElement | null>;
  text: string;
  onChange: (text: string) => void;
  /** Matches found so far; null while nothing is typed. */
  total: number | null;
  /** More files are still loading. */
  isLoading: boolean;
  /** The tree with the matches, and its selected row. */
  treeId: string;
  activeRowId?: string;
  onStep: (step: 1 | -1) => void;
  /** Enter: opens the selected match. */
  onOpen: () => void;
  onClose: () => void;
}

/** The field that filters the file tree in place, under its header. */
export const FilterBar = ({
  inputRef,
  text,
  onChange,
  total,
  isLoading,
  treeId,
  activeRowId,
  onStep,
  onOpen,
  onClose,
}: FilterBarProps) => (
  <div className="shrink-0 px-2 pb-1.5">
    <div className="bg-background focus-within:outline-ring flex h-7 items-center gap-1.5 rounded-sm border pl-2 focus-within:outline-2 focus-within:-outline-offset-1 pointer-coarse:h-10">
      <ListFilterIcon
        aria-hidden
        className="text-faint-foreground size-3.5 shrink-0 stroke-[1.5]"
      />
      <input
        ref={inputRef}
        autoFocus
        type="text"
        role="combobox"
        aria-label="Filter files by name"
        aria-haspopup="tree"
        aria-expanded={total !== null && total > 0}
        aria-controls={total === null ? undefined : treeId}
        aria-activedescendant={activeRowId}
        aria-autocomplete="list"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder="Filter files"
        value={text}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (isComposingKey(event.nativeEvent)) return;
          const { key, altKey, ctrlKey, metaKey, shiftKey } = event;
          if (key === "Escape") {
            if (text) onChange("");
            else onClose();
          } else if (altKey || ctrlKey || metaKey || shiftKey) return;
          else if (key === "ArrowDown") onStep(1);
          else if (key === "ArrowUp") onStep(-1);
          else if (key === "Enter") onOpen();
          else return;
          event.preventDefault();
        }}
        className="placeholder:text-faint-foreground min-w-0 flex-1 bg-transparent text-[13px] outline-none pointer-coarse:text-base"
      />
      {total !== null && (
        <span
          aria-hidden
          className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums"
        >
          {total}
          {isLoading && "…"}
        </span>
      )}
      <button
        type="button"
        title={text ? "Clear filter" : "Close filter"}
        aria-label={text ? "Clear filter" : "Close filter"}
        onClick={() => {
          if (!text) return onClose();
          onChange("");
          inputRef.current?.focus();
        }}
        className="text-faint-foreground hover:text-foreground focus-visible:outline-ring mr-0.5 flex size-5 shrink-0 items-center justify-center rounded-xs focus-visible:outline-2 pointer-coarse:mr-0 pointer-coarse:size-10"
      >
        <XIcon className="size-3.5" />
      </button>
    </div>
    <p role="status" className="sr-only">
      {total !== null && !isLoading && plural(total, "match", "matches")}
    </p>
  </div>
);
