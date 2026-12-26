"use client";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { isTransparent, toHex } from "../lib/color";
import type { Swatch, Swatches } from "../lib/swatches";
import type { StyleValue } from "../lib/types";
import { HexInput } from "./hex-input";
import { SWATCH_GROUND, SwatchGrid } from "./swatch-grid";

/** One colour: the project's own first, then Tailwind's, then any. */
export const ColorField = ({
  label,
  value,
  token,
  swatches,
  disabled,
  onChange,
  onEnd,
}: {
  /** "Text", "Background" or "Border". */
  label: string;
  /** CSS, as the page or a change has it. */
  value: string;
  /** The theme colour it was changed to. */
  token: string | undefined;
  /** Null while the theme loads. */
  swatches: Swatches | null;
  disabled: boolean;
  onChange: (value: StyleValue) => void;
  onEnd: () => void;
}) => {
  const hex = toHex(value);
  const none = isTransparent(hex);
  const all = [...(swatches?.own ?? []), ...(swatches?.palette ?? [])];
  const match = none
    ? undefined
    : (all.find(({ name }) => name === token) ??
      all.find(({ value: { css } }) => hex !== null && toHex(css) === hex));
  const name = none ? "None" : (match?.name ?? hex ?? value);
  const select = (swatch: Swatch) => {
    onChange(swatch.value);
    onEnd();
  };
  const words = `${label.toLowerCase()} colour`;

  return (
    <Popover>
      <PopoverTrigger
        disabled={disabled}
        aria-label={`${label} colour: ${name}`}
        className="hover:bg-muted aria-expanded:bg-muted focus-visible:outline-ring flex h-7 w-full items-center gap-2 rounded-sm px-2 text-left text-[13px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-10"
      >
        <span className="text-muted-foreground w-18 shrink-0">{label}</span>
        <span
          aria-hidden
          className={cn(
            SWATCH_GROUND,
            "size-4 shrink-0 overflow-hidden rounded-[4px]",
          )}
        >
          <span
            className="border-foreground/15 block size-full rounded-[4px] border"
            style={{ backgroundColor: hex ?? undefined }}
          />
        </span>
        <span className="truncate font-mono text-xs" title={name}>
          {name}
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={`Choose the ${words}`}
        data-own-save=""
        className="flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-64 flex-col gap-3 overflow-y-auto p-3 pointer-coarse:w-[min(22rem,calc(100vw-1.5rem))]"
      >
        {swatches === null ? (
          <p className="text-faint-foreground flex items-center gap-2 text-xs">
            <Spinner className="size-3" />
            Reading the theme…
          </p>
        ) : (
          swatches.own.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="label-micro text-faint-foreground">Theme</p>
              <SwatchGrid
                label="The project's colours"
                swatches={swatches.own}
                columns={8}
                selected={match?.name ?? null}
                onSelect={select}
              />
            </div>
          )
        )}
        <HexInput hex={hex} label={words} onChange={onChange} onEnd={onEnd} />
        {swatches && swatches.palette.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="label-micro text-faint-foreground">Tailwind</p>
            <SwatchGrid
              label="Tailwind's colours"
              swatches={swatches.palette}
              columns={11}
              selected={match?.name ?? null}
              onSelect={select}
            />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};
