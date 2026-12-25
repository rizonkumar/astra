"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";

import { isTransparent, readHex } from "../lib/color";
import type { StyleValue } from "../lib/types";

/** The system's colour picker, and a field for the hex code. */
export const HexInput = ({
  hex,
  label,
  onChange,
  onEnd,
}: {
  hex: string | null;
  label: string;
  onChange: (value: StyleValue) => void;
  onEnd: () => void;
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (isTransparent(hex) ? "" : (hex ?? ""));
  const invalid = Boolean(draft) && readHex(draft!) === null;
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        aria-label={`Pick the ${label}`}
        value={hex?.slice(0, 7) ?? "#000000"}
        onChange={(event) => onChange({ css: event.target.value })}
        onBlur={onEnd}
        className="focus-visible:outline-ring size-7 shrink-0 cursor-pointer appearance-none overflow-hidden rounded-sm border bg-transparent outline-none focus-visible:outline-2 pointer-coarse:size-10 [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
      />
      <Input
        aria-label={`Hex code of the ${label}`}
        aria-invalid={invalid ? true : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="#000000"
        value={shown}
        onChange={(event) => {
          setDraft(event.target.value);
          const css = readHex(event.target.value);
          if (css) onChange({ css });
        }}
        onBlur={() => {
          setDraft(null);
          onEnd();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          setDraft(null);
          onEnd();
        }}
        className="h-7 font-mono md:text-xs"
      />
    </div>
  );
};
