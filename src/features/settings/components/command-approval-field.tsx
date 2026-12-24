"use client";

import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { PlusIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { allowEntryProblem, MAX_ALLOWED_COMMANDS } from "@/lib/shell-command";

import { api } from "../../../../convex/_generated/api";
import { SettingsRow } from "./settings-row";

const OPTIONS = [
  {
    value: "ask",
    label: "Always ask",
    hint: "Every command waits for you to approve it.",
  },
  {
    value: "allowlist",
    label: "Allow list",
    hint: "Commands on your list run; anything else waits for you.",
  },
  {
    value: "auto",
    label: "Auto",
    hint: "Commands run without asking.",
  },
] as const;

type Approval = (typeof OPTIONS)[number]["value"];

/** The commands that run without asking, with a field to add one. */
const AllowList = ({ commands }: { commands: string[] }) => {
  const update = useMutation(api.settings.update);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const full = commands.length >= MAX_ALLOWED_COMMANDS;

  const save = async (allowedCommands: string[]) => {
    setSaving(true);
    try {
      await update({ allowedCommands });
      return true;
    } catch (caught) {
      toast.error(
        caught instanceof ConvexError
          ? String(caught.data)
          : "Couldn't save the allow list. Try again.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  const add = async () => {
    const command = draft.trim();
    const problem = commands.includes(command)
      ? "That command is already on the list."
      : allowEntryProblem(command);
    setError(problem);
    if (problem || saving) return;
    if (await save([...commands, command])) setDraft("");
  };

  return (
    <div className="flex flex-col gap-2.5 px-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={id} className="text-[13px] font-medium">
          Allowed commands
        </label>
        <span className="text-muted-foreground text-xs leading-relaxed">
          A command runs when it starts with one of these. Pipes, redirects and
          variables always ask.
        </span>
      </div>
      {commands.length > 0 ? (
        <ul className="flex flex-col">
          {commands.map((command) => (
            <li
              key={command}
              className="flex min-h-7 items-center gap-2 pointer-coarse:min-h-10"
            >
              <code
                title={command}
                className="min-w-0 flex-1 truncate font-mono text-xs"
              >
                {command}
              </code>
              <IconButton
                type="button"
                size="icon-xs"
                label={`Remove ${command}`}
                disabled={saving}
                className="text-muted-foreground hover:text-foreground pointer-coarse:size-10"
                onClick={() =>
                  void save(commands.filter((entry) => entry !== command))
                }
              >
                <XIcon />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-faint-foreground text-xs">
          Nothing is allowed yet, so every command asks.
        </p>
      )}
      <form
        className="flex items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <Input
          id={id}
          value={draft}
          disabled={full}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          placeholder={full ? "The list is full" : "npx vitest run"}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="h-8 min-w-0 flex-1 font-mono text-xs pointer-coarse:h-10"
        />
        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={saving || full || !draft.trim()}
          className="gap-1.5 pointer-coarse:h-10"
        >
          <PlusIcon />
          Add
        </Button>
      </form>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
    </div>
  );
};

/**
 * "Run commands": whether the agent's shell commands ask first, always run,
 * or run only when they are on the allow list.
 */
export const CommandApprovalField = () => {
  const settings = useQuery(api.settings.get);
  const update = useMutation(api.settings.update).withOptimisticUpdate(
    (store, { commandApproval }) => {
      const current = store.getQuery(api.settings.get, {});
      if (current && commandApproval) {
        store.setQuery(api.settings.get, {}, { ...current, commandApproval });
      }
    },
  );
  const approval = settings?.commandApproval;
  const hint = OPTIONS.find((option) => option.value === approval)?.hint;

  return (
    <>
      <SettingsRow
        label="Run commands"
        description={`${hint ? `${hint} ` : ""}They run in this tab's sandboxed WebContainer, never on your machine.`}
        keywords="approval always ask allow list auto terminal shell"
      >
        {approval === undefined ? (
          <Skeleton className="h-8 w-56 rounded-sm" />
        ) : (
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="When commands ask for approval"
            value={approval}
            onValueChange={(value) =>
              value &&
              void update({ commandApproval: value as Approval }).catch(() =>
                toast.error("Couldn't save the setting. Try again."),
              )
            }
          >
            {OPTIONS.map(({ value, label }) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="px-3 text-[13px] font-normal pointer-coarse:h-10"
              >
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </SettingsRow>
      {approval === "allowlist" && settings && (
        <AllowList commands={settings.allowedCommands} />
      )}
    </>
  );
};
