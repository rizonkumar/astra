"use client";

import { FilesIcon, SearchIcon, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FileExplorer } from "@/features/projects/components/file-explorer";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { getAction, type ActionId } from "../actions";
import {
  useWorkbenchStore,
  type SidebarView,
} from "../store/use-workbench-store";
import { KeybindingKbd } from "./keybinding-kbd";

const SearchPanel = dynamic(
  () => import("./search-panel").then((mod) => mod.SearchPanel),
  {
    ssr: false,
  },
);

const VIEWS: {
  value: SidebarView;
  label: string;
  icon: LucideIcon;
  action: ActionId;
}[] = [
  {
    value: "explorer",
    label: "Explorer",
    icon: FilesIcon,
    action: "view.explorer",
  },
  { value: "search", label: "Search", icon: SearchIcon, action: "view.search" },
];

/**
 * VS Code-style sidebar: a slim activity bar switching between the file
 * explorer and project search. Both stay mounted once shown so the tree's
 * expansion and the last search survive switching.
 */
export const WorkbenchSidebar = ({
  projectId,
  isDesktop,
}: {
  projectId: Id<"projects">;
  isDesktop: boolean;
}) => {
  const view = useWorkbenchStore((store) => store.sidebarView);
  const setView = useWorkbenchStore((store) => store.setSidebarView);
  const [searchMounted, setSearchMounted] = useState(view === "search");
  if (view === "search" && !searchMounted) setSearchMounted(true);

  return (
    <div className="bg-sidebar flex size-full">
      <div
        role="tablist"
        aria-label="Sidebar"
        aria-orientation="vertical"
        className="flex w-10 shrink-0 flex-col border-r"
      >
        {VIEWS.map(({ value, label, icon: Icon, action }) => {
          const isActive = view === value;
          const { keybinding } = getAction(action);
          return (
            <Tooltip key={value}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  role="tab"
                  aria-label={label}
                  aria-selected={isActive}
                  aria-controls={`sidebar-${value}`}
                  onClick={() => setView(value)}
                  className={cn(
                    "text-muted-foreground hover:text-foreground flex h-10 w-full items-center justify-center outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
                    isActive && "text-foreground keel-left",
                  )}
                >
                  <Icon className="size-[18px]" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {label}
                {keybinding && <KeybindingKbd binding={keybinding} />}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      <div className="relative min-w-0 flex-1">
        <div
          id="sidebar-explorer"
          role="tabpanel"
          hidden={view !== "explorer"}
          className="size-full"
        >
          <FileExplorer projectId={projectId} />
        </div>
        {searchMounted && (
          <div
            id="sidebar-search"
            role="tabpanel"
            hidden={view !== "search"}
            className="size-full"
          >
            <SearchPanel projectId={projectId} isDesktop={isDesktop} />
          </div>
        )}
      </div>
    </div>
  );
};
