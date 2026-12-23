"use client";

import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

import type { Swatch } from "../lib/swatches";

/** Shows a see-through colour on a small checkerboard. */
export const SWATCH_GROUND =
  "bg-[conic-gradient(#ccc_25%,#fff_0_50%,#ccc_0_75%,#fff_0)] bg-[length:8px_8px]";

/** Colours in rows. One Tab stop: the arrow keys move between them. */
export const SwatchGrid = ({
  label,
  swatches,
  columns,
  selected,
  onSelect,
}: {
  label: string;
  swatches: Swatch[];
  columns: number;
  selected: string | null;
  onSelect: (swatch: Swatch) => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const chosen = swatches.findIndex(({ name }) => name === selected);
  const [active, setActive] = useState(0);
  const stop = active < swatches.length ? active : Math.max(chosen, 0);

  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className="grid gap-1 pointer-coarse:gap-1.5"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      onKeyDown={(event) => {
        const move = {
          ArrowRight: 1,
          ArrowLeft: -1,
          ArrowDown: columns,
          ArrowUp: -columns,
        }[event.key];
        if (!move || event.altKey) return;
        event.preventDefault();
        const next = stop + move;
        if (next < 0 || next >= swatches.length) return;
        setActive(next);
        ref.current?.querySelectorAll("button")[next]?.focus();
      }}
    >
      {swatches.map((swatch, index) => (
        <button
          key={swatch.name}
          type="button"
          aria-label={swatch.name}
          aria-pressed={swatch.name === selected}
          title={swatch.name}
          tabIndex={index === stop ? 0 : -1}
          onFocus={() => setActive(index)}
          onClick={() => onSelect(swatch)}
          className={cn(
            SWATCH_GROUND,
            "focus-visible:outline-ring aspect-square overflow-hidden rounded-[4px] outline-none focus-visible:outline-2 focus-visible:outline-offset-1",
            swatch.name === selected &&
              "ring-foreground ring-offset-popover ring-1 ring-offset-2",
          )}
        >
          <span
            aria-hidden
            className="border-foreground/15 block size-full rounded-[4px] border"
            style={{ backgroundColor: swatch.value.css }}
          />
        </button>
      ))}
    </div>
  );
};
