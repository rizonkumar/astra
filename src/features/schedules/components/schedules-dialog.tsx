"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { formatDistanceToNowStrict } from "date-fns";
import ky from "ky";
import {
  EllipsisIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { leaveUnsaved } from "@/components/unsaved-changes";
import { agentHref } from "@/features/agent/lib/routes";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import { toastError } from "@/features/settings/lib/toast-error";
import { getApiErrorMessage } from "@/features/projects/utils/api-error";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { describeSchedule, STARTERS } from "../lib/schedule-text";
import { useSchedulesDialog } from "../store/use-schedules-dialog";
import { ScheduleError } from "./schedule-error";
import { ScheduleForm, type ScheduleDraft } from "./schedule-form";

type Schedule = FunctionReturnType<typeof api.schedules.list>[number];

const runNow = async (schedule: Schedule) => {
  try {
    await ky.post("/api/schedules/run", {
      json: { scheduleId: schedule._id },
      retry: 0,
    });
    toast(`Starting ${schedule.name}`);
  } catch (error) {
    toastError(getApiErrorMessage(error, "Couldn't start it. Try again."));
  }
};

/** What happened last, or what comes next. */
const RunState = ({
  schedule,
  projectId,
  onOpenThread,
}: {
  schedule: Schedule;
  projectId: Id<"projects">;
  onOpenThread: () => void;
}) => {
  const { lastThread, lastRunAt, nextRunAt } = schedule;
  const running = lastThread?.status === "processing";
  const last = running
    ? "Running now"
    : lastRunAt !== null
      ? `Last run ${formatDistanceToNowStrict(lastRunAt, { addSuffix: true })}`
      : null;
  return (
    <p className="text-faint-foreground truncate text-xs tabular-nums">
      {nextRunAt === null
        ? "Paused"
        : `Next ${formatDistanceToNowStrict(nextRunAt, { addSuffix: true })}`}
      {last && (
        <>
          {" · "}
          {lastThread ? (
            <Link
              href={agentHref(projectId, { thread: lastThread._id })}
              onClick={onOpenThread}
              className="hover:text-foreground focus-visible:outline-ring rounded-xs underline underline-offset-2 focus-visible:outline-2"
            >
              {last}
            </Link>
          ) : (
            last
          )}
        </>
      )}
    </p>
  );
};

const ScheduleRow = ({
  schedule,
  projectId,
  onEdit,
  onOpenThread,
}: {
  schedule: Schedule;
  projectId: Id<"projects">;
  onEdit: () => void;
  onOpenThread: () => void;
}) => {
  const setPaused = useMutation(api.schedules.setPaused);
  const remove = useMutation(api.schedules.remove);
  const save = useMutation(api.schedules.save);
  const [starting, setStarting] = useState(false);
  const { name } = schedule;
  const failed = (error: unknown) =>
    toast.error(getMutationErrorMessage(error, "That didn't work. Try again."));

  const busy = starting || schedule.lastThread?.status === "processing";
  const run = () => {
    setStarting(true);
    void runNow(schedule).finally(() => setStarting(false));
  };

  const deleteIt = async () => {
    await remove({ id: schedule._id });
    toast(`Deleted ${name}`, {
      action: {
        label: "Undo",
        onClick: () =>
          void save({
            projectId,
            name,
            prompt: schedule.prompt,
            modelRef: schedule.modelRef ?? undefined,
            every: schedule.every,
            weekday: schedule.weekday,
            minute: schedule.minute,
            timeZone: schedule.timeZone,
            openPr: schedule.openPr,
          })
            .then((id) =>
              schedule.nextRunAt === null
                ? setPaused({ id, paused: true })
                : null,
            )
            .catch(failed),
      },
    });
  };

  return (
    <li className="flex items-start gap-2 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium" title={name}>
          {name}
        </p>
        <p className="text-muted-foreground truncate text-xs">
          {describeSchedule(schedule)}
          {schedule.openPr && ", opens a pull request"}
        </p>
        <RunState
          schedule={schedule}
          projectId={projectId}
          onOpenThread={onOpenThread}
        />
        {schedule.lastError && (
          <ScheduleError
            error={schedule.lastError}
            projectId={projectId}
            threadId={schedule.lastThread?._id ?? null}
            busy={busy}
            onRun={run}
            onLeave={onOpenThread}
          />
        )}
      </div>
      <div className="flex h-8 shrink-0 items-center gap-1 pointer-coarse:h-10">
        <Switch
          aria-label={`${name} is on`}
          checked={schedule.nextRunAt !== null}
          onCheckedChange={(on) =>
            void setPaused({ id: schedule._id, paused: !on }).catch(failed)
          }
          className="mr-1.5"
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Run ${name} now`}
          title="Run now"
          disabled={busy}
          onClick={run}
          className="text-muted-foreground pointer-coarse:size-10"
        >
          <PlayIcon />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Options for ${name}`}
              className="text-muted-foreground -mr-2 pointer-coarse:size-10"
            >
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-36">
            <DropdownMenuItem onSelect={onEdit}>
              <PencilIcon />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => void deleteIt().catch(failed)}
            >
              <Trash2Icon />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
};

/** Nothing scheduled yet: tasks to start from. */
const Starters = ({ onPick }: { onPick: (index: number) => void }) => (
  <ul className="-mx-2 flex flex-col">
    {STARTERS.map((starter, index) => (
      <li key={starter.name}>
        <button
          type="button"
          onClick={() => onPick(index)}
          className="hover:bg-muted/60 focus-visible:outline-ring w-full rounded-md px-2 py-2 text-left transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <span className="block text-[13px] font-medium">{starter.name}</span>
          <span className="text-muted-foreground block text-xs">
            {starter.detail}
          </span>
        </button>
      </li>
    ))}
  </ul>
);

const SchedulesBody = ({ projectId }: { projectId: Id<"projects"> }) => {
  const close = useSchedulesDialog((state) => state.close);
  const schedules = useQuery(api.schedules.list, { projectId });
  const project = useQuery(api.projects.getById, { id: projectId });
  const { chatModel } = useAiSettings();
  const [draft, setDraft] = useState<ScheduleDraft | null>(null);
  const onGithub = Boolean(project?.git);

  const blank = (): ScheduleDraft => ({
    name: "",
    prompt: "",
    modelRef: chatModel,
    every: "week",
    weekday: 1,
    minute: 9 * 60,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    openPr: onGithub,
  });

  if (draft) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>
            {draft.id ? "Edit schedule" : "New schedule"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            What the agent does, and when.
          </DialogDescription>
        </DialogHeader>
        <ScheduleForm
          projectId={projectId}
          initial={draft}
          onGithub={onGithub}
          onDone={() => setDraft(null)}
        />
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Scheduled tasks</DialogTitle>
        <DialogDescription>
          The agent works on these by itself, on a branch of its own, even while
          Flint is closed. Commands such as npm install only run while this
          project is open in a tab.
        </DialogDescription>
      </DialogHeader>
      {schedules === undefined && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}
      {schedules?.length === 0 && (
        <Starters
          onPick={(index) => {
            const { name, prompt, every } = STARTERS[index];
            setDraft({ ...blank(), name, prompt, every });
          }}
        />
      )}
      {schedules && schedules.length > 0 && (
        <ul className="-mx-2 min-h-0 divide-y overflow-y-auto px-2">
          {schedules.map((schedule) => (
            <ScheduleRow
              key={schedule._id}
              schedule={schedule}
              projectId={projectId}
              onOpenThread={close}
              onEdit={() =>
                setDraft({
                  id: schedule._id,
                  name: schedule.name,
                  prompt: schedule.prompt,
                  modelRef: schedule.modelRef ?? chatModel,
                  every: schedule.every,
                  weekday: schedule.weekday,
                  minute: schedule.minute,
                  timeZone: schedule.timeZone,
                  openPr: schedule.openPr,
                })
              }
            />
          ))}
        </ul>
      )}
      {schedules && (
        <Button
          variant="outline"
          size="sm"
          className="self-start pointer-coarse:h-10"
          onClick={() => setDraft(blank())}
        >
          <PlusIcon />
          New schedule
        </Button>
      )}
    </>
  );
};

/** Scheduled tasks of whichever project `useSchedulesDialog` opened. Mount once per page. */
export const SchedulesDialog = () => {
  const projectId = useSchedulesDialog((state) => state.projectId);
  const close = useSchedulesDialog((state) => state.close);
  return (
    <Dialog
      open={projectId !== null}
      onOpenChange={(open) => !open && leaveUnsaved("schedules", close)}
    >
      <DialogContent className="flex max-h-[min(90dvh,42rem)] flex-col sm:max-w-lg">
        {projectId && <SchedulesBody key={projectId} projectId={projectId} />}
      </DialogContent>
    </Dialog>
  );
};
