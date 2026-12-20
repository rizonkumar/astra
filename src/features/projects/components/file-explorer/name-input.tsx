"use client";

import { ChevronRightIcon } from "lucide-react";
import { useRef, useState } from "react";

import { FileTypeIcon, FolderTypeIcon } from "@/components/file-type-icon";
import { cn } from "@/lib/utils";

import { getRowPadding } from "./constants";
import type { EntryType } from "./explorer-context";

interface NameInputProps {
  type: EntryType;
  level: number;
  defaultValue?: string;
  isOpen?: boolean;
  /** Called once with the trimmed name, or null when cancelled / left empty. */
  onDone: (name: string | null) => void;
}

/** Inline name field used for both creating and renaming tree entries. */
export const NameInput = ({
  type,
  level,
  defaultValue = "",
  isOpen = false,
  onDone,
}: NameInputProps) => {
  const [value, setValue] = useState(defaultValue);
  const doneRef = useRef(false);

  const finish = (name: string | null) => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone(name);
  };

  const submit = () => {
    const trimmed = value.trim();
    finish(trimmed && trimmed !== defaultValue ? trimmed : null);
  };

  return (
    <div
      role="none"
      className="bg-muted flex h-7 items-center gap-1 pr-2"
      style={{ paddingLeft: getRowPadding(level, type === "file") }}
    >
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
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => setValue(event.target.value)}
        onBlur={submit}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") submit();
          if (event.key === "Escape") finish(null);
        }}
        onFocus={(event) => {
          const input = event.currentTarget;
          const dot = input.value.lastIndexOf(".");
          if (type === "file" && dot > 0) input.setSelectionRange(0, dot);
          else input.select();
        }}
        className="border-primary h-6 min-w-0 flex-1 rounded-xs border bg-transparent px-1 text-[13px] outline-none"
      />
    </div>
  );
};
