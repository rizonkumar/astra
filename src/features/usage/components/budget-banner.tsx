"use client";

import { useQuery } from "convex/react";
import { TriangleAlertIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { formatCost } from "@/lib/format";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import { budgetLevel, monthStartDay } from "../lib/usage";

const DISMISS_KEY = "flint-budget-dismissed";

const readDismissed = () => {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
};

/**
 * A warning above the composer once this month's estimated spend reaches
 * 80% or 100% of the user's monthly budget. Dismissing hides it until the
 * next level or month, unless runs are stopped: then it stays, as the reason
 * a message won't send.
 */
export const BudgetBanner = () => {
  const [monthStart, setMonthStart] = useState(() => monthStartDay(Date.now()));
  // A tab left open across the UTC month change moves to the new month.
  useEffect(() => {
    const timer = window.setInterval(
      () => setMonthStart(monthStartDay(Date.now())),
      60_000,
    );
    return () => window.clearInterval(timer);
  }, []);
  const status = useQuery(api.usage.budget, { monthStart });
  // Read lazily: the banner only renders once the budget query resolves on the client.
  const [dismissed, setDismissed] = useState(readDismissed);

  if (!status?.budgetUsd) return null;
  const level = budgetLevel(status.spentUsd, status.budgetUsd);
  if (!level) return null;
  const token = `${monthStart}:${level}`;
  const stopped = level === "over" && status.stopAtBudget;
  if (!stopped && dismissed === token) return null;

  const percent = Math.floor((status.spentUsd / status.budgetUsd) * 100);
  const note = status.stopAtBudget
    ? stopped
      ? "Runs are stopped, except on local models."
      : "Runs stop at 100%."
    : "Runs aren't blocked.";
  const text =
    level === "over"
      ? `Over your ${formatCost(status.budgetUsd)} monthly budget: ${formatCost(status.spentUsd)} spent.`
      : `${percent}% of your ${formatCost(status.budgetUsd)} monthly budget used.`;

  return (
    <div
      role="status"
      className="bg-card edge-paper flex min-h-9 items-center gap-2 rounded-lg py-1 pr-1 pl-2.5 text-xs"
    >
      <TriangleAlertIcon
        aria-hidden
        className="text-warning size-3.5 shrink-0 stroke-[1.5]"
      />
      <span className="min-w-0 flex-1">
        <span className="text-foreground">{text}</span>{" "}
        <span
          className={cn("text-muted-foreground", !stopped && "max-sm:hidden")}
        >
          {note}
        </span>
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => openSettings("usage")}
        className="text-muted-foreground h-7 shrink-0 px-2 text-xs pointer-coarse:h-10"
      >
        View usage
      </Button>
      {!stopped && (
        <IconButton
          type="button"
          size="icon-xs"
          label="Dismiss budget warning"
          onClick={() => {
            try {
              localStorage.setItem(DISMISS_KEY, token);
            } catch {
              // Storage unavailable: the banner hides for this session only.
            }
            setDismissed(token);
          }}
          className="shrink-0 pointer-coarse:size-10"
        >
          <XIcon />
        </IconButton>
      )}
    </div>
  );
};
