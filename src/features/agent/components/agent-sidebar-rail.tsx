"use client";

import {
  FileDiffIcon,
  LayoutGridIcon,
  PanelLeftOpenIcon,
  SearchIcon,
  SquarePenIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ActivityButton } from "@/features/activity/components/activity-button";
import { UserMenu } from "@/features/auth/components/user-menu";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import { DASHBOARD_HREF } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { Id } from "../../../../convex/_generated/dataModel";
import { focusNewThread } from "../lib/focus-new-thread";
import { useNavSummary } from "../hooks/use-nav-summary";
import { openOverview, useAgentUiStore } from "../store/use-agent-ui-store";

const RailButton = ({
  label,
  command,
  active,
  href,
  onClick,
  sidebarToggle,
  children,
}: {
  label: string;
  /** A keybinding command whose current shortcut shows in the tooltip. */
  command?: string;
  active?: boolean;
  href?: string;
  onClick?: () => void;
  /** Where focus goes when the full sidebar folds away. */
  sidebarToggle?: boolean;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        asChild={Boolean(href)}
        type={href ? undefined : "button"}
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        data-sidebar-toggle={sidebarToggle || undefined}
        aria-current={active ? "page" : undefined}
        onClick={onClick}
        className={cn(
          "size-8 [&_svg.lucide]:size-4",
          active
            ? "bg-muted text-foreground"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        {href ? <Link href={href}>{children}</Link> : children}
      </Button>
    </TooltipTrigger>
    <TooltipContent side="right">
      {label}
      {command && <CommandKbd id={command} />}
    </TooltipContent>
  </Tooltip>
);

/**
 * The desktop sidebar folded to a 48px rail: the same nav as icons with
 * tooltips, so New thread, Search, Board, Activity and Review stay one click away.
 */
export const AgentSidebarRail = ({
  activeProjectId,
  activeThreadId,
  onExpand,
}: {
  activeProjectId: Id<"projects"> | null;
  activeThreadId: Id<"conversations"> | null;
  onExpand: () => void;
}) => {
  const router = useRouter();
  const requestSidebarSearch = useAgentUiStore((s) => s.requestSidebarSearch);
  const pathname = usePathname();
  const { newThreadProject, newThreadHref, reviewCount } =
    useNavSummary(activeProjectId);

  return (
    <div className="bg-sidebar text-sidebar-foreground flex h-full w-12 flex-col items-center gap-1 py-2">
      <Link
        href={DASHBOARD_HREF}
        aria-label="Flint, all projects"
        className="focus-visible:outline-ring mb-1 flex size-8 items-center justify-center rounded-md focus-visible:outline-2"
      >
        <LogoMark className="size-4.5" />
      </Link>
      <RailButton
        label="Show sidebar"
        command="agentLayout.toggleSidebar"
        onClick={onExpand}
        sidebarToggle
      >
        <PanelLeftOpenIcon />
      </RailButton>
      <span aria-hidden className="bg-border my-1 h-px w-5" />
      <RailButton
        label={newThreadProject ? "New thread" : "New project"}
        command={newThreadProject ? "agentLayout.newThread" : undefined}
        href={newThreadHref}
        active={Boolean(activeProjectId && !activeThreadId)}
        onClick={() => focusNewThread(newThreadHref)}
      >
        <SquarePenIcon />
      </RailButton>
      <RailButton label="Search threads" onClick={requestSidebarSearch}>
        <SearchIcon />
      </RailButton>
      <RailButton
        label="Board"
        href="/agent"
        active={pathname === "/agent" || pathname === "/agent/board"}
      >
        <LayoutGridIcon />
      </RailButton>
      <ActivityButton
        side="right"
        className="size-8 pointer-coarse:size-8 [&_svg]:size-4"
      />
      <RailButton
        label={reviewCount > 0 ? `Review · ${reviewCount} waiting` : "Review"}
        onClick={() =>
          activeThreadId
            ? openOverview("changes", true)
            : router.push("/agent?status=review")
        }
      >
        <span className="relative">
          <FileDiffIcon />
          {reviewCount > 0 && (
            <span
              aria-hidden
              className="bg-foreground ring-sidebar absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2"
            />
          )}
        </span>
      </RailButton>
      <span className="flex-1" />
      <div className="flex size-8 items-center justify-center">
        <UserMenu />
      </div>
    </div>
  );
};
