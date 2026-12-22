"use client";

import { useMutation, useQuery } from "convex/react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  SettingsGroup,
  SettingsRow,
} from "@/features/settings/components/settings-row";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import { budgetLevel, formatCost, monthStartDay } from "../lib/usage";

export const BudgetGroup = ({ today }: { today: string }) => {
  const status = useQuery(api.usage.budget, {
    monthStart: monthStartDay(Date.parse(`${today}T12:00:00Z`)),
  });
  const setBudget = useMutation(api.usage.setMonthlyBudget);
  const setStopAtBudget = useMutation(
    api.usage.setStopAtBudget,
  ).withOptimisticUpdate((store, { stop }) => {
    for (const { args, value } of store.getAllQueries(api.usage.budget)) {
      if (value) {
        store.setQuery(api.usage.budget, args, {
          ...value,
          stopAtBudget: stop,
        });
      }
    }
  });
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputId = useId();
  const errorId = useId();
  const stopId = useId();

  const budgetUsd = status?.budgetUsd ?? null;
  const value = draft ?? (budgetUsd === null ? "" : String(budgetUsd));
  const level = status ? budgetLevel(status.spentUsd, budgetUsd) : null;
  const share = budgetUsd && status ? status.spentUsd / budgetUsd : 0;

  const save = async (next: number | null) => {
    setSaving(true);
    try {
      await setBudget({ budgetUsd: next });
      setDraft(null);
      setError(null);
      toast.success(next === null ? "Budget removed" : "Budget saved");
    } catch {
      toast.error("Couldn't save the budget. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    const trimmed = value.trim().replace(/^\$/, "");
    if (!trimmed) return void save(null);
    // Plain decimals only: Number() alone would accept "1e3" and "0x10".
    const amount = /^\d+(\.\d+)?$/.test(trimmed.replace(/,/g, ""))
      ? Number(trimmed.replace(/,/g, ""))
      : NaN;
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter an amount above $0, like 20.");
      return;
    }
    if (amount > 1_000_000) {
      setError("Enter an amount up to $1,000,000.");
      return;
    }
    void save(amount);
  };

  let spentText = "Loading…";
  if (status !== undefined) {
    spentText =
      budgetUsd === null
        ? "No budget set."
        : `${formatCost(status?.spentUsd ?? 0)} of ${formatCost(budgetUsd)} spent this month (UTC).`;
  }

  return (
    <SettingsGroup
      title="Monthly budget"
      description="The composer warns at 80% and 100% of the estimated cost."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-3 px-4 py-3"
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="flex min-w-0 flex-col gap-0.5">
            <label htmlFor={inputId} className="text-[13px] font-medium">
              Budget per month
            </label>
            <span className="text-muted-foreground text-xs">{spentText}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="relative">
              <span
                aria-hidden
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px]"
              >
                $
              </span>
              <Input
                id={inputId}
                inputMode="decimal"
                autoComplete="off"
                placeholder="None"
                value={value}
                disabled={status === undefined}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError(null);
                }}
                className="w-28 pl-6 tabular-nums"
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={saving || draft === null}
              className="pointer-coarse:h-10"
            >
              Save
            </Button>
            {budgetUsd !== null && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={() => void save(null)}
                className="text-muted-foreground pointer-coarse:h-10"
              >
                Remove
              </Button>
            )}
          </div>
        </div>
        {error && (
          <p id={errorId} className="text-destructive text-xs">
            {error}
          </p>
        )}
        {budgetUsd !== null && status && (
          <div className="flex flex-col gap-1.5">
            <div
              role="meter"
              aria-label="Budget used this month"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(share * 100)}
              aria-valuetext={`${Math.round(share * 100)}% of budget used`}
              className="bg-muted h-1.5 overflow-hidden rounded-full"
            >
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-(--duration-normal)",
                  level ? "bg-warning" : "bg-foreground/70",
                )}
                style={{ width: `${Math.min(100, share * 100)}%` }}
              />
            </div>
            <span
              className={cn(
                "text-xs tabular-nums",
                level ? "text-warning" : "text-faint-foreground",
              )}
            >
              {Math.round(share * 100)}% used
              {level === "over" && " · over budget"}
              {level === "near" && " · nearing the limit"}
            </span>
          </div>
        )}
      </form>
      <SettingsRow
        label="Stop runs at 100%"
        description={
          budgetUsd === null
            ? "Set a budget first."
            : "New runs are refused and a running one stops before its next step. Local models are free, so they keep working."
        }
        keywords="hard spending limit budget block"
        htmlFor={stopId}
        inline
      >
        <Switch
          id={stopId}
          checked={budgetUsd !== null && status?.stopAtBudget === true}
          disabled={budgetUsd === null}
          onCheckedChange={(stop) =>
            void setStopAtBudget({ stop }).catch(() =>
              toast.error("Couldn't save the limit. Try again."),
            )
          }
        />
      </SettingsRow>
    </SettingsGroup>
  );
};
