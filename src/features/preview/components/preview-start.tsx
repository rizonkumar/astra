"use client";

import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import type { PreviewStatus } from "../lib/preview-runtime";

export const STATUS_LABEL: Record<PreviewStatus, string> = {
  idle: "Waiting to start…",
  booting: "Booting…",
  installing: "Installing dependencies…",
  ready: "Starting dev server…",
  starting: "Starting dev server…",
  running: "",
  error: "Stopped",
};

/** The three things a first run does, in order. */
const STEPS: { label: string; statuses: PreviewStatus[] }[] = [
  { label: "Boot Node in this tab", statuses: ["booting"] },
  { label: "Install dependencies", statuses: ["installing"] },
  { label: "Start the dev server", statuses: ["ready", "starting"] },
];

/** Where a run is: done steps ticked, the current one spinning, the rest faint. */
export const StartSteps = ({ status }: { status: PreviewStatus }) => {
  const current = STEPS.findIndex((step) => step.statuses.includes(status));
  return (
    <ol aria-label="Starting the preview" className="flex flex-col gap-1.5">
      {STEPS.map((step, index) => {
        const done = current > index;
        const active = current === index;
        let marker: ReactNode;
        if (done) marker = <CheckIcon aria-hidden className="size-3.5" />;
        else if (active) marker = <Spinner aria-hidden className="size-3.5" />;
        else {
          marker = (
            <span aria-hidden className="bg-border size-1.5 rounded-full" />
          );
        }
        return (
          <li
            key={step.label}
            aria-current={active ? "step" : undefined}
            className={cn(
              "flex items-center gap-2 text-[13px]",
              done && "text-muted-foreground",
              active && "text-foreground",
              !done && !active && "text-faint-foreground",
            )}
          >
            <span className="flex size-4 items-center justify-center">
              {marker}
            </span>
            {step.label}
          </li>
        );
      })}
    </ol>
  );
};

/** After this long without a port, say where to look. */
export const SLOW_START_MS = 45_000;

export const startHint = (status: PreviewStatus, slow: boolean) => {
  if (slow && status === "starting") {
    return "No port has opened yet. Check the dev command in preview settings, or follow it in Output (⌘J).";
  }
  if (slow) {
    return "Still installing. Large projects can take a few minutes; follow it in Output (⌘J).";
  }
  return "The first run installs dependencies and can take a minute. Follow it in Output (⌘J).";
};
