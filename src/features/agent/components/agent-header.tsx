"use client";

import { FileDiffIcon, PanelLeftOpenIcon } from "lucide-react";
import Link from "next/link";

import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { UserMenu } from "@/features/auth/components/user-menu";
import { SettingsButton } from "@/features/settings/components/settings-button";
import { cn } from "@/lib/utils";

import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useIsDesktop } from "../hooks/use-media-query";
import { agentHref } from "../lib/routes";
import { useAgentUiStore } from "../store/use-agent-ui-store";
import { LayoutSwitch } from "./layout-switch";

interface AgentHeaderProps {
  /** undefined while loading; null on the all-threads page. */
  project?: Doc<"projects"> | null;
  threadId?: Id<"conversations"> | null;
  threadTitle?: string;
  /** Pending file changes in the thread; shows the Changes toggle. */
  changes?: { count: number; open: boolean; onToggle: () => void };
}

/** Agent layout top bar: breadcrumb, layout switch, review toggle, settings. */
export const AgentHeader = ({
  project,
  threadId,
  threadTitle,
  changes,
}: AgentHeaderProps) => {
  const isDesktop = useIsDesktop();
  const sidebarOpen = useAgentUiStore((s) => s.sidebarOpen);
  const setSidebarOpen = useAgentUiStore((s) => s.setSidebarOpen);
  const setMobileSidebarOpen = useAgentUiStore((s) => s.setMobileSidebarOpen);
  const showSidebarButton = !isDesktop || !sidebarOpen;

  return (
    <header className="bg-sidebar flex h-10 shrink-0 items-center gap-1 border-b px-2">
      {showSidebarButton && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Show threads"
              onClick={() =>
                isDesktop ? setSidebarOpen(true) : setMobileSidebarOpen(true)
              }
            >
              <PanelLeftOpenIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            Show threads <Kbd>⌘B</Kbd>
          </TooltipContent>
        </Tooltip>
      )}

      <nav
        aria-label="Breadcrumb"
        className="flex min-w-0 flex-1 items-center gap-1 text-[13px]"
      >
        {project === undefined ? (
          <Skeleton className="ml-1.5 h-3.5 w-32" />
        ) : project === null ? (
          <span className="px-1.5 font-medium">All threads</span>
        ) : (
          <>
            <Link
              href={agentHref(project._id)}
              className={cn(
                "hover:bg-muted truncate rounded-sm px-1.5 py-1 font-medium transition-colors duration-(--duration-fast)",
                threadTitle ? "max-w-[40%] shrink-0" : "min-w-0",
              )}
            >
              {project.name}
            </Link>
            {threadTitle && (
              <>
                <span aria-hidden className="text-muted-foreground/60">
                  /
                </span>
                <span
                  className="text-muted-foreground truncate px-1"
                  aria-current="page"
                >
                  {threadTitle}
                </span>
              </>
            )}
          </>
        )}
      </nav>

      <div className="flex shrink-0 items-center gap-0.5">
        {project && (
          <LayoutSwitch
            projectId={project._id}
            current="agent"
            thread={threadId}
          />
        )}
        {changes && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={changes.open}
                onClick={changes.onToggle}
                className={cn(
                  "ml-1",
                  changes.open && "bg-muted text-foreground",
                )}
              >
                <FileDiffIcon />
                <span className="hidden sm:inline">Changes</span>
                {changes.count > 0 && (
                  <span className="text-ai font-mono tabular-nums">
                    {changes.count}
                  </span>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Review files the agent changed</TooltipContent>
          </Tooltip>
        )}
        <span className="hidden sm:contents">
          <ThemeToggle />
        </span>
        <SettingsButton />
        <div className="flex size-8 items-center justify-center">
          <UserMenu />
        </div>
      </div>
    </header>
  );
};
