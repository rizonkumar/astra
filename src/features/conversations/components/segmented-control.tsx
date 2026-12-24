"use client";

import type { KeyboardEvent, ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  /** Tooltip-style hint, also used as the accessible description. */
  hint?: string;
}

interface SegmentedControlProps<T extends string> {
  /** Accessible name of the group, e.g. "Layout". */
  label: string;
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}

/**
 * Two-to-four way switch (radio group). The selected segment is a raised
 * filled pill; arrow keys move between segments.
 */
export const SegmentedControl = <T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: SegmentedControlProps<T>) => {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const index = options.findIndex((option) => option.value === value);
    const next = options[(index + step + options.length) % options.length];
    onChange(next.value);
    const buttons =
      event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]");
    buttons[options.indexOf(next)]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        "before:bg-muted/70 relative isolate inline-flex h-7 shrink-0 items-stretch rounded-md p-0.5 before:absolute before:inset-0 before:-z-10 before:rounded-md",
        // 40px to touch, but drawn lower: it stands in bars that are no higher.
        "pointer-coarse:h-10 pointer-coarse:py-0 pointer-coarse:before:inset-y-1",
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            title={option.hint}
            onClick={() => onChange(option.value)}
            className={cn(
              "focus-visible:outline-ring relative flex items-center justify-center gap-1.5 rounded-sm px-2 text-xs font-medium transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-offset-1 pointer-coarse:min-w-10 pointer-coarse:px-3 [&_svg]:size-3.5 [&_svg]:stroke-[1.5]",
              selected
                ? "text-foreground before:bg-background dark:before:bg-foreground/10 before:absolute before:inset-0 before:-z-10 before:rounded-sm before:shadow-[0_1px_2px_oklch(0_0_0/0.25)] pointer-coarse:before:inset-y-1.5"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.icon}
            <span data-slot="segment-label">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
};
