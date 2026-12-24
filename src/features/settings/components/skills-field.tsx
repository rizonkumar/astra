"use client";

import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import { leaveUnsaved, useUnsavedChanges } from "@/components/unsaved-changes";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  MAX_SKILL_DESCRIPTION,
  MAX_SKILL_PROMPT,
  normalizeSkillName,
  skillProblem,
} from "../../../../convex/lib/skills";

interface Draft {
  id?: Id<"userSkills">;
  name: string;
  description: string;
  prompt: string;
}

const EMPTY: Draft = { name: "", description: "", prompt: "" };

const SkillForm = ({
  initial,
  onChanged,
  onDone,
}: {
  initial: Draft;
  /** There is text here that opening another skill would lose. */
  onChanged: () => void;
  onDone: () => void;
}) => {
  const save = useMutation(api.skills.save);
  const [draft, setDraftState] = useState(initial);
  const setDraft = (next: Draft) => {
    setDraftState(next);
    onChanged();
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const name = normalizeSkillName(draft.name);
  const problem = skillProblem({ ...draft, name });

  useUnsavedChanges(
    "settings",
    draft.name !== initial.name ||
      draft.description !== initial.description ||
      draft.prompt !== initial.prompt,
    "This skill hasn't been saved.",
  );
  const cancel = () => leaveUnsaved("settings", onDone);

  const submit = async () => {
    if (problem || saving) {
      setError(problem);
      return;
    }
    setSaving(true);
    try {
      await save(draft);
      toast.success(`/${name} saved`);
      onDone();
    } catch (caught) {
      setError(
        caught instanceof ConvexError
          ? String(caught.data)
          : "Couldn't save the skill. Try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      data-own-escape
      className="flex flex-col gap-2.5 px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void submit();
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          cancel();
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium">Name</span>
          <div className="relative">
            <span className="text-faint-foreground pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-xs">
              /
            </span>
            <Input
              autoFocus
              value={draft.name}
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
              onBlur={() => setDraftState({ ...draft, name })}
              placeholder="fix-lint"
              className="h-8 pl-5 font-mono text-xs"
              aria-describedby={error ? `${id}-error` : undefined}
            />
          </div>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium">Description</span>
          <Input
            value={draft.description}
            maxLength={MAX_SKILL_DESCRIPTION}
            onChange={(event) =>
              setDraft({ ...draft, description: event.target.value })
            }
            placeholder="Fix the lint errors in a file"
            className="h-8 text-xs"
          />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium">Prompt</span>
        <Textarea
          value={draft.prompt}
          maxLength={MAX_SKILL_PROMPT}
          onChange={(event) =>
            setDraft({ ...draft, prompt: event.target.value })
          }
          placeholder="Run the linter and fix every error in $ARGUMENTS."
          className="max-h-60 min-h-20 font-mono text-xs leading-relaxed"
        />
        <span className="text-faint-foreground text-[11px]">
          <code className="font-mono">$ARGUMENTS</code> is replaced by what you
          type after the command.
        </span>
      </label>
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <span
          id={`${id}-error`}
          role={error ? "alert" : undefined}
          className="text-destructive text-xs"
        >
          {error}
        </span>
        <div className="flex items-center gap-1.5">
          <Button type="button" variant="ghost" size="sm" onClick={cancel}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={saving}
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
    </form>
  );
};

/**
 * "Skills": the user's own slash commands. Each has a name (typed as
 * /name in the composer), a one-line description and the prompt it sends.
 */
export const SkillsField = () => {
  const skills = useQuery(api.skills.list);
  const remove = useMutation(api.skills.remove);
  const [editing, setEditingState] = useState<Draft | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const setEditing = (next: Draft | null) => {
    setEditingState(next);
    setUnsaved(false);
  };
  const busy = unsaved ? "Save or cancel the open skill first" : undefined;
  const [deleting, setDeleting] = useState<{
    id: Id<"userSkills">;
    name: string;
  } | null>(null);
  // Separate from `deleting` so the name stays through the exit animation.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [removing, setRemoving] = useState(false);

  const ask = (skill: { id: Id<"userSkills">; name: string }) => {
    setDeleting(skill);
    setConfirmOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const { id, name } = deleting;
    setRemoving(true);
    try {
      await remove({ id });
      toast.success(`/${name} deleted`);
      setConfirmOpen(false);
    } catch {
      toast.error("Couldn't delete the skill");
    } finally {
      setRemoving(false);
    }
  };

  if (skills === undefined) {
    return (
      <div className="px-4 py-3">
        <Skeleton className="h-8 w-full rounded-sm" />
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {skills.length === 0 && !editing && (
        <p className="text-muted-foreground px-4 pt-3 text-xs leading-relaxed">
          No skills yet. Save prompts you reuse and run them with / in the
          composer. Projects can add their own in{" "}
          <code className="font-mono text-[11px]">.flint/commands/*.md</code>.
        </p>
      )}
      {skills.length > 0 && (
        <ul className="flex flex-col py-1">
          {skills.map((skill) =>
            editing?.id === skill._id ? (
              <li key={skill._id}>
                <SkillForm
                  initial={editing}
                  onChanged={() => setUnsaved(true)}
                  onDone={() => setEditing(null)}
                />
              </li>
            ) : (
              <li
                key={skill._id}
                className="group/skill flex min-h-10 items-center gap-2 px-4 py-1"
              >
                <span className="shrink-0 font-mono text-xs">
                  /{skill.name}
                </span>
                <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
                  {skill.description || skill.prompt}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Edit /${skill.name}`}
                  disabled={unsaved}
                  title={busy}
                  onClick={() =>
                    setEditing({
                      id: skill._id,
                      name: skill.name,
                      description: skill.description,
                      prompt: skill.prompt,
                    })
                  }
                >
                  <PencilIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Delete /${skill.name}`}
                  onClick={() => ask({ id: skill._id, name: skill.name })}
                >
                  <Trash2Icon />
                </Button>
              </li>
            ),
          )}
        </ul>
      )}
      {editing && !editing.id ? (
        <SkillForm
          initial={editing}
          onChanged={() => setUnsaved(true)}
          onDone={() => setEditing(null)}
        />
      ) : (
        <div className="px-4 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={unsaved}
            title={busy}
            onClick={() => setEditing(EMPTY)}
          >
            <PlusIcon />
            New skill
          </Button>
        </div>
      )}
      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!removing) setConfirmOpen(open);
        }}
      >
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete /{deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This skill is removed from every project. This can&apos;t be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={removing}
              onClick={(event) => {
                event.preventDefault();
                void confirmDelete();
              }}
            >
              {removing && <Spinner className="size-3.5" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
