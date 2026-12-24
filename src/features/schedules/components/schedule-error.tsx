"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { agentHref } from "@/features/agent/lib/routes";
import { useOpenAccountSettings } from "@/features/auth/hooks/use-account-settings";
import { SettingsLink } from "@/features/settings/components/settings-link";
import { useOpenSourceControl } from "@/features/source-control/hooks/use-open-source-control";

import type { Id } from "../../../../convex/_generated/dataModel";
import { scheduleFix } from "../lib/schedule-fix";

/** Why a schedule's last run failed, with a button to what fixes it. */
export const ScheduleError = ({
  error,
  projectId,
  threadId,
  busy,
  onRun,
  onLeave,
}: {
  error: string;
  projectId: Id<"projects">;
  threadId: Id<"conversations"> | null;
  /** It is starting or running, so it can't be run now. */
  busy: boolean;
  onRun: () => void;
  /** Closes the dialog, for a fix elsewhere on the page. */
  onLeave: () => void;
}) => {
  const openAccount = useOpenAccountSettings();
  const openSourceControl = useOpenSourceControl();

  const button = (label: string, onClick: () => void, disabled = false) => (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="self-start"
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </Button>
  );
  const actions: Record<ReturnType<typeof scheduleFix>, () => ReactNode> = {
    settings: () => <SettingsLink message={error} />,
    github: () =>
      button("Connect GitHub", () => {
        // An open dialog keeps the focus and the pointer to itself.
        onLeave();
        openAccount();
      }),
    sourceControl: () =>
      button("Open Source control", () => {
        onLeave();
        openSourceControl(projectId);
      }),
    thread: () =>
      threadId && (
        <Button asChild size="sm" variant="outline" className="self-start">
          <Link
            href={agentHref(projectId, { thread: threadId })}
            onClick={onLeave}
          >
            Open thread
          </Link>
        </Button>
      ),
    run: () => button("Run now", onRun, busy),
  };

  return (
    <div className="mt-1 flex flex-col gap-1.5">
      <p className="text-destructive text-xs leading-4.5 break-words">
        {error}
      </p>
      {actions[scheduleFix(error)]()}
    </div>
  );
};
