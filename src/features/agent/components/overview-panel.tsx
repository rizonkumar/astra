"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  FileDiffIcon,
  FilesIcon,
  GlobeIcon,
  ListIcon,
  SquareTerminalIcon,
  XIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useId, useState, type ReactNode } from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { BranchPanel } from "@/features/branches/components/branch-panel";
import type { ThreadMessages } from "@/features/conversations/hooks/use-conversations";
import type { PreviewRuntime } from "@/features/preview/lib/preview-runtime";
import { useReturnFocus } from "@/hooks/use-return-focus";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useOpenInEditor } from "../hooks/use-open-in-editor";
import type { ReviewRun } from "../lib/review-run";
import { tabForKey } from "../lib/tab-nav";
import {
  useAgentUiStore,
  type OverviewView,
} from "../store/use-agent-ui-store";
import { ChangesPanel } from "./changes-panel";
import { FileViewer, FolderEntries } from "./overview/files-view";
import { SummaryView } from "./overview/summary-view";
import {
  TerminalView,
  useRuntimeState,
} from "./overview/terminal-preview-views";

// Loads the container's code, which the other tabs don't need.
// Without `ssr: false` what is around it would be hidden while it loads.
const PreviewView = dynamic(
  () =>
    import("./overview/preview-view").then(({ PreviewView }) => PreviewView),
  {
    ssr: false,
    loading: () => (
      <EmptyState media={<Spinner />} className="size-full">
        Loading the preview…
      </EmptyState>
    ),
  },
);

const TABS: { id: OverviewView; label: string; icon: ReactNode }[] = [
  { id: "summary", label: "Summary", icon: <ListIcon /> },
  { id: "changes", label: "Changes", icon: <FileDiffIcon /> },
  { id: "files", label: "Files", icon: <FilesIcon /> },
  { id: "terminal", label: "Terminal", icon: <SquareTerminalIcon /> },
  { id: "preview", label: "Preview", icon: <GlobeIcon /> },
];

/** What a tab shows beside its label: a count, or a live / busy marker. */
const tabBadge = (
  tab: OverviewView,
  pendingTotal: number,
  runtimeState: ReturnType<typeof useRuntimeState>,
): number | "live" | "busy" | null => {
  if (tab === "changes") return pendingTotal;
  if (tab === "preview" && runtimeState?.previewUrl) return "live";
  if (tab === "terminal" && runtimeState?.agentCommand) return "busy";
  return null;
};

/** The Changes tab: the thread's branch, its per-run review, or a hint. */
const ChangesView = ({
  project,
  threadId,
  branch,
  runs,
  runId,
  onRunChange,
  onOpenFile,
}: {
  project: Doc<"projects">;
  threadId: Id<"conversations"> | null;
  branch: FunctionReturnType<typeof api.branches.forConversation> | undefined;
  runs: ReviewRun[] | undefined;
  runId: Id<"messages"> | null;
  onRunChange: (runId: Id<"messages">) => void;
  onOpenFile: (path: string) => void;
}) => {
  if (!threadId) {
    return (
      <EmptyState icon={FileDiffIcon} title="No changes to review">
        Files the agent creates, edits or deletes in a thread show up here as
        diffs you can keep or revert.
      </EmptyState>
    );
  }
  if (branch) {
    return (
      <BranchPanel
        project={project}
        branchId={branch._id}
        onOpenInEditor={onOpenFile}
      />
    );
  }
  if (branch === undefined) {
    return (
      <div className="flex flex-col gap-2 p-3" aria-hidden>
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="h-3.5 w-2/3" />
      </div>
    );
  }
  return (
    <ChangesPanel
      projectId={project._id}
      conversationId={threadId}
      runs={runs}
      runId={runId}
      onRunChange={onRunChange}
    />
  );
};

interface OverviewPanelProps {
  project: Doc<"projects">;
  threadId: Id<"conversations"> | null;
  threadTitle: string | undefined;
  /** The GitHub issue the thread was started from. */
  issue: Doc<"conversations">["issue"];
  /** The pull request the thread reviews. */
  review: Doc<"conversations">["review"];
  thread: ThreadMessages;
  runs: ReviewRun[] | undefined;
  runId: Id<"messages"> | null;
  onRunChange: (runId: Id<"messages">) => void;
  runtime: PreviewRuntime | null;
  /** Boots the container for a preview when no command did yet. */
  onLoadRuntime: () => void;
  onClose: () => void;
  /** "sheet": the phone bottom sheet, with a title row above the tabs. */
  variant?: "panel" | "sheet";
}

/**
 * The right-hand Overview: Summary (facts, agent's summary, background
 * tasks, context), Changes, a read-only file tree, the agent terminal and
 * the live preview.
 */
export const OverviewPanel = ({
  project,
  threadId,
  threadTitle,
  issue,
  review,
  thread,
  runs,
  runId,
  onRunChange,
  runtime,
  onLoadRuntime,
  onClose,
  variant = "panel",
}: OverviewPanelProps) => {
  const sheet = variant === "sheet";
  const view = useAgentUiStore((s) => s.overviewView);
  const setView = useAgentUiStore((s) => s.setOverviewView);
  // Remembers which project the file belongs to, so switching projects
  // closes it instead of showing the old project's file.
  const [opened, setOpened] = useState<{
    projectId: Id<"projects">;
    fileId: Id<"files">;
  } | null>(null);
  const openFile = opened?.projectId === project._id ? opened.fileId : null;
  const panelRef = useReturnFocus<HTMLElement>("[data-overview-toggle]");
  const tabsId = useId();
  const openInEditor = useOpenInEditor();
  const runtimeState = useRuntimeState(runtime);

  const showFilePath = (path: string) =>
    void openInEditor(project._id, path, threadId ?? undefined);

  const branch = useQuery(
    api.branches.forConversation,
    threadId ? { conversationId: threadId } : "skip",
  );
  const pendingTotal =
    branch?.status === "open"
      ? branch.changes
      : (runs?.reduce((sum, run) => sum + run.pending, 0) ?? 0);

  return (
    <section
      ref={panelRef}
      aria-label="Overview"
      className={cn(
        "flex h-full min-h-0 w-full flex-col",
        sheet ? "bg-transparent" : "bg-sidebar",
      )}
    >
      {sheet && (
        <div className="flex h-12 shrink-0 items-center gap-2 pr-2 pl-4">
          <h2
            title={threadTitle}
            className="min-w-0 flex-1 truncate text-[15px] font-semibold"
          >
            {threadTitle ?? "New thread"}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close overview"
            className="text-muted-foreground bg-muted/60 size-9 rounded-full"
            onClick={onClose}
          >
            <XIcon />
          </Button>
        </div>
      )}
      <header
        className={cn(
          "flex h-11 shrink-0 items-center gap-1 px-2",
          sheet && "border-b",
        )}
      >
        <div
          role="tablist"
          aria-label="Overview"
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
        >
          {TABS.map((tab) => {
            const selected = tab.id === view;
            const badge = tabBadge(tab.id, pendingTotal, runtimeState);
            return (
              <button
                key={tab.id}
                id={`${tabsId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${tabsId}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setView(tab.id)}
                onKeyDown={(event) => {
                  const next = tabForKey(
                    TABS,
                    TABS.findIndex((item) => item.id === tab.id),
                    event.key,
                  );
                  if (!next) return;
                  event.preventDefault();
                  setView(next.id);
                  document.getElementById(`${tabsId}-tab-${next.id}`)?.focus();
                }}
                className={cn(
                  "focus-visible:outline-ring flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-9 [&_svg]:size-3.5",
                  selected
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                )}
              >
                <span className="max-[440px]:hidden">{tab.icon}</span>
                {tab.label}
                {typeof badge === "number" && badge > 0 && (
                  <span className="text-faint-foreground font-mono text-[11px] tabular-nums">
                    {badge}
                  </span>
                )}
                {badge === "busy" && (
                  <Spinner className="text-muted-foreground size-3" />
                )}
                {badge === "live" && (
                  <span
                    aria-label="Running"
                    className="bg-success size-1.5 rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>
        {!sheet && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close overview"
            className="text-muted-foreground pointer-coarse:size-10"
            onClick={onClose}
          >
            <XIcon />
          </Button>
        )}
      </header>

      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-tab-${view}`}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {view === "summary" && (
          <SummaryView
            project={project}
            threadId={threadId}
            title={threadTitle}
            issue={issue}
            branch={branch}
            review={review}
            hideTitle={sheet}
            thread={thread}
            runs={runs}
            onTab={setView}
            onOpenFile={showFilePath}
          />
        )}
        {view === "changes" && (
          <ChangesView
            project={project}
            threadId={threadId}
            branch={branch}
            runs={runs}
            runId={runId}
            onRunChange={onRunChange}
            onOpenFile={showFilePath}
          />
        )}
        {view === "files" &&
          (openFile ? (
            <FileViewer
              fileId={openFile}
              onBack={() => setOpened(null)}
              onOpenInEditor={showFilePath}
            />
          ) : (
            <div className="p-1.5">
              <FolderEntries
                projectId={project._id}
                depth={0}
                onOpen={(file) =>
                  setOpened({ projectId: project._id, fileId: file._id })
                }
              />
            </div>
          ))}
        {view === "terminal" && (
          <TerminalView
            // A thread's own pick, so another one starts at its own branch.
            key={threadId}
            projectId={project._id}
            runtime={runtime}
            branchId={branch?._id ?? null}
            previewBranchId={branch?.status === "open" ? branch._id : null}
            onPreview={() => setView("preview")}
          />
        )}
        {view === "preview" && (
          <PreviewView
            key={branch?._id}
            projectId={project._id}
            branch={branch?.status === "open" ? branch : null}
            loaded={runtime !== null}
            onLoad={onLoadRuntime}
          />
        )}
      </div>
    </section>
  );
};
