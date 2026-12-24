"use client";

import { ChevronRightIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";

import { FileTypeIcon, FolderTypeIcon } from "@/components/file-type-icon";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { cn } from "@/lib/utils";

import { getRowPadding } from "./constants";
import type { EntryType } from "./explorer-context";
import { IndentGuides } from "./indent-guides";
import { validateName } from "./validate-name";

/** A name that couldn't be saved, to open the field with again. */
export interface FailedName {
  name: string;
  problem: string;
}

/**
 * Whether what a name field leads to may take the keyboard: the field again
 * after a failure, or the new file. Not when it has gone somewhere else, such
 * as the editor or another name field.
 */
export const canTakeFocus = () => {
  const active = document.activeElement;
  if (!active || active === document.body) return true;
  return active.tagName !== "INPUT" && active.closest('[role="tree"]') !== null;
};

interface NameInputProps {
  type: EntryType;
  level: number;
  defaultValue?: string;
  isOpen?: boolean;
  /** What was typed before and why it failed; the field starts from it. */
  failed?: FailedName | null;
  /** Names already used in the target folder. */
  takenNames: readonly string[];
  /** Called once with the trimmed name, or null when cancelled / left empty. */
  onDone: (name: string | null) => void;
}

/** Inline name field used for both creating and renaming tree entries. */
export const NameInput = ({
  type,
  level,
  defaultValue = "",
  isOpen = false,
  failed = null,
  takenNames,
  onDone,
}: NameInputProps) => {
  const [value, setValue] = useState(failed?.name ?? defaultValue);
  const doneRef = useRef(false);
  const errorId = useId();
  const trimmed = value.trim();
  const invalid = trimmed ? validateName(trimmed, takenNames) : null;
  // Until the name is changed; Enter tries the same one once more.
  const problem = failed && trimmed === failed.name ? failed.problem : null;
  const error = invalid ?? problem;

  const finish = (name: string | null) => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone(name);
  };

  const submit = () => {
    if (invalid) return;
    finish(trimmed && trimmed !== defaultValue ? trimmed : null);
  };

  return (
    <div
      role="none"
      className="bg-muted relative flex h-(--tree-row) items-center gap-1 pr-2"
      style={{ paddingLeft: getRowPadding(level, type === "file") }}
    >
      <IndentGuides level={level} />
      {type === "folder" && (
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "text-muted-foreground size-3.5 shrink-0",
            isOpen && "rotate-90",
          )}
        />
      )}
      {type === "folder" ? (
        <FolderTypeIcon folderName={value} className="size-4 shrink-0" />
      ) : (
        <FileTypeIcon fileName={value} className="size-4 shrink-0" />
      )}
      <input
        autoFocus
        type="text"
        value={value}
        aria-label={
          defaultValue ? `Rename ${defaultValue}` : `New ${type} name`
        }
        aria-invalid={error !== null}
        aria-describedby={error ? errorId : undefined}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          if (invalid) {
            // Leaving with an invalid name drops it; say so instead of silently.
            toast.error(invalid);
            finish(null);
          } else if (problem) finish(null);
          else submit();
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (isComposingKey(event.nativeEvent)) return;
          if (event.key === "Enter") submit();
          else if (event.key === "Escape") finish(null);
          if (!doneRef.current) return;
          // The field goes away; the keyboard stays in the tree.
          const tree =
            event.currentTarget.closest<HTMLElement>('[role="tree"]');
          requestAnimationFrame(() => {
            if (document.activeElement === document.body) tree?.focus();
          });
        }}
        onFocus={(event) => {
          const input = event.currentTarget;
          const dot = input.value.lastIndexOf(".");
          if (type === "file" && dot > 0) input.setSelectionRange(0, dot);
          else input.select();
        }}
        className={cn(
          "bg-background h-6 min-w-0 flex-1 rounded-xs border px-1 text-[13px] outline-none",
          error ? "border-destructive" : "border-primary",
        )}
      />
      {error && (
        <p
          id={errorId}
          role="alert"
          className="border-destructive bg-popover text-foreground shadow-overlay absolute top-full right-2 z-40 rounded-b-sm border px-2 py-1 text-xs"
          style={{ left: getRowPadding(level, type === "file") + 20 }}
        >
          {error}
        </p>
      )}
    </div>
  );
};
