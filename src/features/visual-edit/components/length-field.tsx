"use client";

import { useId, useState } from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import {
  nudgeLength,
  readLength,
  showLength,
  type LengthLimits,
} from "../lib/values";

/**
 * A size in pixels, or in the unit that was typed. The arrow keys change it by
 * one, with Shift by ten.
 */
export const LengthField = ({
  label,
  mark,
  value,
  from = "0px",
  limits,
  disabled,
  onChange,
  onEnd,
  className,
}: {
  label: string;
  /** A letter in front, e.g. for a side; the label is read out. */
  mark?: string;
  /** CSS; null when the sides differ. */
  value: string | null;
  /** Where the arrow keys start when the sides differ. */
  from?: string;
  limits: LengthLimits;
  disabled: boolean;
  onChange: (css: string) => void;
  /** The change is complete: the next one is undone on its own. */
  onEnd: () => void;
  className?: string;
}) => {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null && readLength(draft, limits) === null;
  const shown = draft ?? (value === null ? "" : showLength(value));

  const end = () => {
    setDraft(null);
    onEnd();
  };

  return (
    <div className={cn("relative min-w-0", className)}>
      {mark && (
        <label
          htmlFor={id}
          aria-hidden
          className="text-faint-foreground pointer-events-none absolute inset-y-0 left-2 flex items-center font-mono text-[11px]"
        >
          {mark}
        </label>
      )}
      <Input
        id={id}
        aria-label={label}
        aria-invalid={invalid && draft !== "" ? true : undefined}
        title={label}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        placeholder={value === null ? "Mixed" : undefined}
        value={shown}
        className={cn("h-7 px-2 tabular-nums", mark && "pl-6")}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          setDraft(event.target.value);
          const css = readLength(event.target.value, limits);
          if (css !== null) onChange(css);
        }}
        onBlur={end}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            end();
            event.currentTarget.select();
          }
          if (event.key === "Escape" && invalid) {
            // Only drops what was typed; the next Escape leaves.
            event.preventDefault();
            setDraft(null);
          }
          if (event.altKey || event.metaKey || event.ctrlKey) return;
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          const steps =
            (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1);
          setDraft(null);
          onChange(nudgeLength(value ?? from, steps, limits));
        }}
      />
    </div>
  );
};
