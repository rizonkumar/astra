"use client";

import { useQuery } from "convex/react";

import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import { formatSize } from "../lib/format-size";
import { SettingsGroup, SettingsRow } from "./settings-row";

/** From here on the bar warns that there is little room left. */
const NEARLY_FULL = 0.9;

const LimitRow = ({
  label,
  description,
  used,
  max,
  format,
}: {
  label: string;
  description: string;
  used?: number;
  max?: number;
  format: (value: number) => string;
}) => {
  const ready = used !== undefined && max !== undefined;
  const share = ready ? Math.min(1, used / max) : 0;
  const text = ready ? `${format(used)} of ${format(max)}` : "…";
  return (
    <SettingsRow label={label} description={description}>
      <div className="flex w-full flex-col gap-1.5 sm:w-44 sm:items-end">
        <span className="text-muted-foreground text-xs tabular-nums">
          {text}
        </span>
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={max ?? 1}
          aria-valuenow={Math.min(used ?? 0, max ?? 1)}
          aria-valuetext={text}
          className="bg-muted h-1 w-full overflow-hidden rounded-full"
        >
          <div
            className={cn(
              "h-full rounded-full",
              share >= NEARLY_FULL ? "bg-warning" : "bg-foreground",
            )}
            style={{ width: `${share * 100}%` }}
          />
        </div>
      </div>
    </SettingsRow>
  );
};

/** How much of what an account may keep is used. */
export const StorageGroup = () => {
  const limits = useQuery(api.storage.mine);
  return (
    <SettingsGroup title="Limits">
      <LimitRow
        label="Projects"
        description="Yours, with the ones in Recently deleted."
        used={limits?.projects}
        max={limits?.maxProjects}
        format={String}
      />
      <LimitRow
        label="Storage"
        description="Files and images in your projects."
        used={limits?.bytes}
        max={limits?.maxBytes}
        format={formatSize}
      />
    </SettingsGroup>
  );
};
