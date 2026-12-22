"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";

import { SectionErrorBoundary } from "@/components/section-error-boundary";
import { ListSkeleton } from "@/components/skeletons";
import { useEditor } from "@/features/editor/hooks/use-editor";
import { FileExplorer } from "@/features/projects/components/file-explorer";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  useWorkbenchStore,
  type SidebarView,
} from "../store/use-workbench-store";
import { tablistKeyDown } from "@/lib/tablist";
import { SIDEBAR_VIEWS } from "./sidebar-views";

const PanelSkeleton = () => <ListSkeleton rows={5} className="px-4 py-2" />;

/** What each view shows, for "Couldn't load …" when it fails. */
const FAILURE_LABEL: Record<SidebarView, string> = {
  explorer: "the files",
  search: "search",
  sourceControl: "source control",
  tests: "the tests",
  history: "the file history",
};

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

const TestsPanel = dynamic(
  () =>
    import("@/features/test-runner/components/tests-panel").then(
      (mod) => mod.TestsPanel,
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
    onKeyDown={tablistKeyDown("horizontal")}
    className="grid shrink-0 grid-cols-5 gap-1 border-b p-1"
  >
    {SIDEBAR_VIEWS.map(({ value, label, icon: Icon }) => (
      <button
        key={value}
        type="button"
        role="tab"
        aria-label={label}
        aria-selected={view === value}
        tabIndex={view === value ? 0 : -1}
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
 * The sidebar's views (explorer, search, source control, tests, file history). Each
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
    tests: <TestsPanel projectId={projectId} isDesktop={isDesktop} />,
    history: <HistoryView projectId={projectId} />,
  };

  return (
    <div className="bg-sidebar flex size-full flex-col">
      {!isDesktop && <MobileViewSwitch view={view} onChange={setView} />}
      <div className="relative min-h-0 flex-1">
        {/* Every panel element exists, so each tab's aria-controls resolves;
            a view's content mounts on its first show. */}
        {SIDEBAR_VIEWS.map(({ value, label }) => (
          <div
            key={value}
            id={`sidebar-${value}`}
            role="tabpanel"
            aria-label={label}
            hidden={view !== value}
            className="size-full"
          >
            {mounted.has(value) && (
              <SectionErrorBoundary
                label={FAILURE_LABEL[value]}
                resetKey={projectId}
              >
                {panels[value]}
              </SectionErrorBoundary>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
