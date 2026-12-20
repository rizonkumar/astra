"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { useEditor } from "@/features/editor/hooks/use-editor";
import { FileExplorer } from "@/features/projects/components/file-explorer";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  useWorkbenchStore,
  type SidebarView,
} from "../store/use-workbench-store";
import { SIDEBAR_VIEWS } from "./sidebar-views";

const PanelSkeleton = () => (
  <div className="flex flex-col gap-2 p-3" aria-busy="true">
    {[70, 50, 60].map((width) => (
      <Skeleton key={width} className="h-3" style={{ width: `${width}%` }} />
    ))}
  </div>
);

const SearchPanel = dynamic(
  () => import("./search-panel").then((mod) => mod.SearchPanel),
  { ssr: false, loading: PanelSkeleton },
);

const SourceControlPanel = dynamic(
  () =>
    import("@/features/source-control/components/source-control-panel").then(
      (mod) => mod.SourceControlPanel,
    ),
  { ssr: false, loading: PanelSkeleton },
);

const FileHistoryPanel = dynamic(
  () =>
    import("@/features/history/components/file-history-panel").then(
      (mod) => mod.FileHistoryPanel,
    ),
  { ssr: false, loading: PanelSkeleton },
);

const HistoryView = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { activeTabId } = useEditor(projectId);
  return <FileHistoryPanel projectId={projectId} fileId={activeTabId} />;
};

/** Mobile replacement for the activity bar: a 40px segmented row. */
const MobileViewSwitch = ({
  view,
  onChange,
}: {
  view: SidebarView;
  onChange: (view: SidebarView) => void;
}) => (
  <div
    role="tablist"
    aria-label="Sidebar"
    className="grid shrink-0 grid-cols-4 gap-1 border-b p-1"
  >
    {SIDEBAR_VIEWS.map(({ value, label, icon: Icon }) => (
      <button
        key={value}
        type="button"
        role="tab"
        aria-label={label}
        aria-selected={view === value}
        aria-controls={`sidebar-${value}`}
        onClick={() => onChange(value)}
        className={cn(
          "text-muted-foreground flex h-10 items-center justify-center rounded-sm outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
          view === value && "bg-muted text-foreground",
        )}
      >
        <Icon className="size-[18px]" />
      </button>
    ))}
  </div>
);

/**
 * The sidebar's views (explorer, search, source control, file history). Each
 * loads on first show and then stays mounted, so tree expansion and the last
 * search survive switching. On desktop the activity bar switches views.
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
  const [mounted, setMounted] = useState<ReadonlySet<SidebarView>>(
    () => new Set([view]),
  );
  if (!mounted.has(view)) setMounted(new Set([...mounted, view]));

  const panels: Record<SidebarView, ReactNode> = {
    explorer: <FileExplorer projectId={projectId} />,
    search: <SearchPanel projectId={projectId} isDesktop={isDesktop} />,
    sourceControl: <SourceControlPanel projectId={projectId} />,
    history: <HistoryView projectId={projectId} />,
  };

  return (
    <div className="bg-sidebar flex size-full flex-col">
      {!isDesktop && <MobileViewSwitch view={view} onChange={setView} />}
      <div className="relative min-h-0 flex-1">
        {SIDEBAR_VIEWS.map(({ value, label }) =>
          mounted.has(value) ? (
            <div
              key={value}
              id={`sidebar-${value}`}
              role="tabpanel"
              aria-label={label}
              hidden={view !== value}
              className="size-full"
            >
              {panels[value]}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
};
