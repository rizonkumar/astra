"use client";

import { ListFilterIcon, XIcon, type LucideIcon } from "lucide-react";
import { useRef } from "react";

import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { cn } from "@/lib/utils";

/** The field over a panel's list that narrows it down as you type. */
export const FilterField = ({
  label,
  value,
  onChange,
  icon: Icon = ListFilterIcon,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  icon?: LucideIcon;
  className?: string;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div
      className={cn(
        "bg-background focus-within:outline-ring flex h-6 min-w-0 items-center gap-1.5 rounded-sm border pl-2 focus-within:outline-2 focus-within:-outline-offset-1 pointer-coarse:h-10",
        className,
      )}
    >
      <Icon
        aria-hidden
        className="text-faint-foreground size-3.5 shrink-0 stroke-[1.5]"
      />
      <input
        ref={inputRef}
        type="text"
        aria-label={label}
        placeholder={label}
        value={value}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || isComposingKey(event.nativeEvent)) {
            return;
          }
          if (!value) return;
          event.preventDefault();
          event.stopPropagation();
          onChange("");
        }}
        className="placeholder:text-faint-foreground min-w-0 flex-1 bg-transparent pr-2 text-[12px] outline-none pointer-coarse:text-base"
      />
      {value && (
        <button
          type="button"
          title="Clear filter"
          aria-label="Clear filter"
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
          className="text-faint-foreground hover:text-foreground focus-visible:outline-ring mr-0.5 flex size-5 shrink-0 items-center justify-center rounded-xs focus-visible:outline-2 pointer-coarse:mr-0 pointer-coarse:size-10"
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </div>
  );
};
