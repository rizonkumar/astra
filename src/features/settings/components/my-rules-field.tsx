"use client";

import { useMutation, useQuery } from "convex/react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import { MAX_USER_RULES_CHARS } from "../../../../convex/lib/rules";
import { useSettingsDialog } from "../store/use-settings-dialog";

const PLACEHOLDER = `- Reply in British English.
- Prefer small, focused commits and explain trade-offs briefly.
- Use TypeScript strict mode; avoid \`any\`.`;

/**
 * "My rules": the user's own instructions, added to every run in every
 * project after Flint's instructions and before the project's rules.
 * Saved with ⌘↵ or the Save button.
 */
export const MyRulesField = () => {
  const settings = useQuery(api.settings.get);
  const update = useMutation(api.settings.update);
  const saved = settings?.myRules ?? "";
  const draft = useSettingsDialog((state) => state.rulesDraft);
  const setDraft = useSettingsDialog((state) => state.setRulesDraft);
  const rulesSaved = useSettingsDialog((state) => state.rulesSaved);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const countId = useId();

  const value = draft ?? saved;
  const dirty = draft !== null && draft.trim() !== saved;
  const over = value.length > MAX_USER_RULES_CHARS;

  const save = async () => {
    if (!dirty || over || saving) return;
    setSaving(true);
    try {
      await update({ myRules: value.trim() });
      rulesSaved(value);
      toast.success(value.trim() ? "My rules saved" : "My rules cleared");
    } catch {
      toast.error("Couldn't save your rules. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2.5 px-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={id} className="text-[13px] font-medium">
          My rules
        </label>
        <span className="text-muted-foreground text-xs leading-relaxed">
          Instructions the agent follows in every project, in Agent, Ask and
          Plan mode. A project&apos;s own rules win when the two disagree.
        </span>
      </div>
      {settings === undefined ? (
        <Skeleton className="h-24 w-full rounded-sm" />
      ) : (
        <Textarea
          id={id}
          value={value}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void save();
            }
          }}
          placeholder={PLACEHOLDER}
          spellCheck
          aria-describedby={countId}
          aria-invalid={over || undefined}
          className="max-h-72 min-h-24 font-mono text-xs leading-relaxed"
        />
      )}
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <span
          id={countId}
          className={cn(
            "text-faint-foreground font-mono text-[11px] tabular-nums",
            over && "text-destructive",
          )}
        >
          {formatCount(value.length)} / {formatCount(MAX_USER_RULES_CHARS)}
          {over && " · too long"}
        </span>
        <div className="flex items-center gap-1.5">
          {dirty && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => setDraft(null)}
            >
              Discard
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!dirty || over || saving}
            onClick={() => void save()}
            className="gap-2"
          >
            {saving && <Spinner className="size-3.5" />}
            Save
            <KbdGroup className="max-sm:hidden">
              <Kbd>⌘</Kbd>
              <Kbd>↵</Kbd>
            </KbdGroup>
          </Button>
        </div>
      </div>
    </div>
  );
};
