"use client";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSettingsDialog } from "@/features/settings/store/use-settings-dialog";

import type { UsageRange } from "../lib/usage";

export const LoadingState = () => (
  <div
    role="status"
    aria-busy
    aria-label="Loading usage"
    className="flex flex-col gap-6"
  >
    <div className="grid grid-cols-2 gap-2 @2xl:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <div
          key={i}
          className="bg-card edge-paper flex flex-col gap-2.5 rounded-lg px-4 py-3"
        >
          <Skeleton className="h-2.5 w-16" />
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-3 w-28" />
        </div>
      ))}
    </div>
    <div className="bg-card edge-paper flex flex-col gap-4 rounded-lg p-4">
      <div className="flex gap-2">
        <Skeleton className="h-7 w-28" />
        <Skeleton className="h-7 w-36" />
      </div>
      <div className="flex h-44 items-end gap-1.5 pl-11">
        {Array.from({ length: 24 }, (_, i) => (
          <Skeleton
            key={i}
            className="flex-1 rounded-b-none"
            style={{ height: `${18 + ((i * 37) % 70)}%` }}
          />
        ))}
      </div>
    </div>
    <div className="bg-card edge-paper flex flex-col gap-3 rounded-lg p-4">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  </div>
);

export const UsageEmptyState = ({ range }: { range: UsageRange }) => {
  const setSection = useSettingsDialog((state) => state.setSection);
  return (
    <div className="bg-card edge-paper flex flex-col items-center gap-3 rounded-lg px-6 py-12 text-center">
      <p className="font-display text-[18px] font-semibold tracking-[-0.02em]">
        No usage yet
      </p>
      <p className="text-muted-foreground max-w-sm text-[13px]">
        {range === "all"
          ? "Tokens and estimated cost show up here once an agent run finishes."
          : "No agent run finished in this range. Try a longer one."}
      </p>
      {range === "all" && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setSection("models")}
          className="pointer-coarse:h-10"
        >
          Choose a model
        </Button>
      )}
    </div>
  );
};
