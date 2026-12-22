"use client";

import { BotIcon, KeyboardIcon, SettingsIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { useLatestRun } from "@/features/projects/components/workspace/use-latest-run";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { useSourceControlSummary } from "@/features/source-control/hooks/use-source-control-summary";
import { useFailedTestCount } from "@/features/test-runner/store/use-test-store";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { ActionId } from "../actions";
import {
  useWorkbenchStore,
  type SidebarView,
} from "../store/use-workbench-store";
import { tablistKeyDown } from "@/lib/tablist";
import { CommandKbd } from "./keybinding-kbd";
import { SIDEBAR_VIEWS } from "./sidebar-views";

const MAX_BADGE = 99;

const Badge = ({ count }: { count: number }) =>
  count > 0 ? (
    <span
      aria-hidden
      className="bg-foreground text-background absolute right-1.5 bottom-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 font-mono text-[9.5px] leading-none font-medium tabular-nums"
    >
      {count > MAX_BADGE ? `${MAX_BADGE}+` : count}
    </span>
  ) : null;

interface ActivityItemProps extends ComponentProps<"button"> {
  label: string;
  action?: ActionId;
  isActive?: boolean;
  badge?: ReactNode;
  children: ReactNode;
}

const ActivityItem = ({
  label,
  action,
  isActive = false,
  badge,
  className,
  children,
  ...props
}: ActivityItemProps) => {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(
            "group/activity text-muted-foreground hover:text-foreground relative flex h-11 w-full items-center justify-center outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 [&_svg]:stroke-[1.6]",
            "hover:before:bg-muted/60 before:absolute before:inset-1.5 before:-z-0 before:rounded-md before:transition-colors before:duration-(--duration-fast)",
            isActive && "text-foreground before:bg-muted",
            className,
          )}
          {...props}
        >
          <span className="relative flex">{children}</span>
          {badge}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">
        {label}
        {action && <CommandKbd id={action} />}
      </TooltipContent>
    </Tooltip>
  );
};

/**
 * VS Code-style 44px rail. Views switch the sidebar (clicking the open one
 * collapses it, like ⌘B); Agent toggles the agent panel (hidden while AI
 * features are off). The open view's
 * icon sits on a filled rounded square.
 */
export const ActivityBar = ({ projectId }: { projectId: Id<"projects"> }) => {
  const view = useWorkbenchStore((store) => store.sidebarView);
  const setView = useWorkbenchStore((store) => store.setSidebarView);
  const openOverlay = useWorkbenchStore((store) => store.openOverlay);
  const showFiles = useWorkspaceStore((store) => store.showFiles);
  const showAgent = useWorkspaceStore((store) => store.showAgent);
  const setShowFiles = useWorkspaceStore((store) => store.setShowFiles);
  const setShowAgent = useWorkspaceStore((store) => store.setShowAgent);
  const latestRun = useLatestRun(projectId);
  const aiFeatures = useAiFeatures();
  const sourceControl = useSourceControlSummary(projectId);

  const selectView = (value: SidebarView) => {
    if (showFiles && view === value) {
      setShowFiles(false);
      return;
    }
    setView(value);
    setShowFiles(true);
  };

  const counts: Partial<Record<SidebarView, number>> = {
    sourceControl: sourceControl.changedCount,
    tests: useFailedTestCount(projectId),
  };
  const withCount = (label: string, count = 0, what = "changed") =>
    count > 0 ? `${label} (${count} ${what})` : label;

  return (
    <nav
      aria-label="Activity bar"
      className="bg-sidebar flex w-11 shrink-0 flex-col border-r"
    >
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label="Sidebar views"
        onKeyDown={tablistKeyDown("vertical")}
      >
        {SIDEBAR_VIEWS.map(({ value, label, icon: Icon, action }, index) => {
          const isActive = showFiles && view === value;
          // One Tab stop: the open view, or the first when the sidebar is shut.
          const isStop = isActive || (!showFiles && index === 0);
          return (
            <ActivityItem
              key={value}
              role="tab"
              label={withCount(
                label,
                counts[value],
                value === "tests" ? "failing" : undefined,
              )}
              action={action}
              isActive={isActive}
              aria-selected={isActive}
              tabIndex={isStop ? 0 : -1}
              aria-controls={`sidebar-${value}`}
              onClick={() => selectView(value)}
              badge={<Badge count={counts[value] ?? 0} />}
            >
              <Icon className="size-5" />
            </ActivityItem>
          );
        })}
      </div>
      {aiFeatures && (
        <ActivityItem
          label={withCount(
            showAgent ? "Hide agent" : "Show agent",
            latestRun.changedCount,
          )}
          action="view.toggleAgent"
          isActive={showAgent}
          aria-pressed={showAgent}
          onClick={() => setShowAgent(!showAgent)}
          badge={<Badge count={latestRun.changedCount} />}
        >
          <BotIcon className={cn("size-5", latestRun.running && "text-ai")} />
        </ActivityItem>
      )}
      <div className="mt-auto">
        <ActivityItem
          label="Keyboard shortcuts"
          action="workbench.shortcuts"
          onClick={() => openOverlay("shortcuts")}
        >
          <KeyboardIcon className="size-5" />
        </ActivityItem>
        <ActivityItem
          label="Settings"
          action="workbench.settings"
          onClick={() => openSettings()}
        >
          <SettingsIcon className="size-5" />
        </ActivityItem>
      </div>
    </nav>
  );
};
