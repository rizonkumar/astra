"use client";

import { useMutation } from "convex/react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { leaveUnsaved, useUnsavedChanges } from "@/components/unsaved-changes";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { ModelPicker } from "@/features/settings/components/model-picker";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  MAX_SCHEDULE_NAME,
  MAX_SCHEDULE_PROMPT,
  type ScheduleEvery,
} from "../../../../convex/lib/schedules";
import { fromTimeValue, toTimeValue, WEEKDAYS } from "../lib/schedule-text";

export interface ScheduleDraft {
  id?: Id<"schedules">;
  name: string;
  prompt: string;
  modelRef: string;
  every: ScheduleEvery;
  weekday: number;
  minute: number;
  timeZone: string;
  openPr: boolean;
}

const EVERY: { value: ScheduleEvery; label: string }[] = [
  { value: "day", label: "Every day" },
  { value: "weekdays", label: "Weekdays" },
  { value: "week", label: "Every week" },
];

const CONTROL = "h-9 pointer-coarse:h-10";

export const ScheduleForm = ({
  projectId,
  initial,
  onGithub,
  onDone,
}: {
  projectId: Id<"projects">;
  initial: ScheduleDraft;
  onGithub: boolean;
  onDone: () => void;
}) => {
  const id = useId();
  const save = useMutation(api.schedules.save);
  const [draft, setDraft] = useState(initial);
  const [time, setTime] = useState(() => toTimeValue(initial.minute));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Partial<ScheduleDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const minute = fromTimeValue(time);
  const ready = draft.name.trim() && draft.prompt.trim() && minute !== null;

  useUnsavedChanges(
    "schedules",
    time !== toTimeValue(initial.minute) ||
      Object.entries(draft).some(
        ([key, value]) => value !== initial[key as keyof ScheduleDraft],
      ),
    "This schedule hasn't been saved.",
  );

  const submit = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      await save({ projectId, ...draft, minute });
      onDone();
    } catch (cause) {
      setError(
        getMutationErrorMessage(
          cause,
          "Couldn't save the schedule. Try again.",
        ),
      );
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="flex min-h-0 flex-col gap-4"
    >
      {/* Room for the fields' focus rings inside the scrolling area. */}
      <div className="-mx-2 flex min-h-0 flex-col gap-4 overflow-y-auto px-2 py-1">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-name`}>Name</Label>
          <Input
            id={`${id}-name`}
            value={draft.name}
            maxLength={MAX_SCHEDULE_NAME}
            autoFocus={!initial.name}
            autoComplete="off"
            placeholder="Update dependencies"
            onChange={(event) => update({ name: event.target.value })}
            className={CONTROL}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-prompt`}>Task</Label>
          <Textarea
            id={`${id}-prompt`}
            value={draft.prompt}
            maxLength={MAX_SCHEDULE_PROMPT}
            placeholder="What should the agent do each time?"
            onChange={(event) => update({ prompt: event.target.value })}
            className="max-h-52 min-h-28 shrink-0 text-[13px] leading-5"
          />
        </div>
        <div
          role="group"
          aria-labelledby={`${id}-when`}
          className="flex flex-col gap-1.5"
        >
          <span id={`${id}-when`} className="text-sm leading-none font-medium">
            When
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={draft.every}
              onValueChange={(every) =>
                update({ every: every as ScheduleEvery })
              }
            >
              <SelectTrigger
                aria-label="How often"
                className="w-34 text-[13px] pointer-coarse:data-[size=default]:h-10"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EVERY.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {draft.every === "week" && (
              <Select
                value={String(draft.weekday)}
                onValueChange={(day) => update({ weekday: Number(day) })}
              >
                <SelectTrigger
                  aria-label="Day"
                  className="w-34 text-[13px] pointer-coarse:data-[size=default]:h-10"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WEEKDAYS.map((day, index) => (
                    <SelectItem key={day} value={String(index)}>
                      {day}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Input
              type="time"
              aria-label="Time"
              value={time}
              required
              onChange={(event) => setTime(event.target.value)}
              className={`${CONTROL} w-32 tabular-nums`}
            />
          </div>
          <p className="text-faint-foreground text-xs">
            {draft.timeZone.replaceAll("_", " ")} time. It starts within a few
            minutes.
          </p>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">Model</span>
          <ModelPicker
            purpose="chat"
            plain
            align="end"
            value={draft.modelRef}
            onChange={(modelRef) => update({ modelRef })}
            className="text-foreground -mr-1.5 h-8 rounded-md px-1.5 text-[13px] pointer-coarse:h-10"
          />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor={`${id}-pr`}>Open a pull request</Label>
            <p
              id={`${id}-pr-detail`}
              className="text-muted-foreground text-xs leading-4.5"
            >
              {onGithub
                ? "When there are changes. Off, they wait on the thread's branch for you to merge."
                : "Connect this project to GitHub in Source control first. Until then, changes wait on the thread's branch."}
            </p>
          </div>
          <Switch
            id={`${id}-pr`}
            aria-describedby={`${id}-pr-detail`}
            checked={draft.openPr && onGithub}
            disabled={!onGithub}
            onCheckedChange={(openPr) => update({ openPr })}
            className="mt-0.5"
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          className="pointer-coarse:h-10"
          onClick={() => leaveUnsaved("schedules", onDone)}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          className="pointer-coarse:h-10"
          disabled={!ready || saving}
        >
          {saving && <Spinner className="size-3.5" />}
          {initial.id ? "Save" : "Add schedule"}
        </Button>
      </DialogFooter>
    </form>
  );
};
