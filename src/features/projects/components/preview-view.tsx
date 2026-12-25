"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import {
  FileJsonIcon,
  PanelBottomIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { PreviewBranchNote } from "@/features/branches/components/preview-branch-note";
import { askAgentToFix } from "@/features/editor/lib/agent-bridge";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { IsolationNotice } from "@/features/preview/components/isolation-notice";
import {
  SLOW_START_MS,
  startHint,
  StartSteps,
  STATUS_LABEL,
} from "@/features/preview/components/preview-start";
import { PreviewSourceMenu } from "@/features/preview/components/preview-source-menu";
import { usePreviewBranch } from "@/features/preview/store/use-preview-branch";
import { DeviceMenu } from "@/features/preview/components/device-menu";
import { PreviewFrame } from "@/features/preview/components/preview-frame";
import {
  CheckPageButton,
  OpenInNewTab,
  PickElementButton,
  PreviewAddress,
  PreviewNavigation,
} from "@/features/preview/components/preview-toolbar";
import { PreviewSettingsPopover } from "@/features/preview/components/preview-settings-popover";
import { useCrossOriginIsolated } from "@/features/preview/hooks/use-cross-origin-isolated";
import { usePreviewFrame } from "@/features/preview/hooks/use-preview-frame";
import { useProjectPicture } from "@/features/preview/hooks/use-project-picture";
import { useWebContainer } from "@/features/preview/hooks/use-webcontainer";
import type {
  PreviewIssue,
  PreviewStatus,
} from "@/features/preview/lib/preview-runtime";
import { useFiles } from "@/features/projects/hooks/use-files";
import { VisualEditButton } from "@/features/visual-edit/components/visual-edit-button";
import { VisualEditLayout } from "@/features/visual-edit/components/visual-edit-layout";
import { useVisualEdit } from "@/features/visual-edit/hooks/use-visual-edit";
import { cn } from "@/lib/utils";

import { IconButton } from "./workspace/icon-button";
import { useWorkspaceStore } from "./workspace/use-workspace-store";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const PreviewMessage = ({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  action?: ReactNode;
}) => (
  <EmptyState media={icon} title={title} action={action} className="size-full">
    {description}
  </EmptyState>
);

/** Hidden while AI features are off. */
const FixWithAgentButton = ({
  issue,
  size,
}: {
  issue: PreviewIssue;
  size: "xs" | "sm";
}) =>
  useAiFeatures() ? (
    <Button
      variant="outline"
      size={size}
      title={size === "xs" ? "Fix with agent" : undefined}
      onClick={() => askAgentToFix(issue)}
    >
      <WrenchIcon strokeWidth={1.5} />
      <span className={cn(size === "xs" && "@max-4xl:sr-only")}>
        Fix with agent
      </span>
    </Button>
  ) : null;

interface PreviewViewProps {
  projectId: Id<"projects">;
  /** Whether the preview pane is visible. The container boots on first activation and keeps running when hidden. */
  active: boolean;
  /** Workspace controls (Code/Preview, zen, agent) at the toolbar's right end. */
  trailing?: ReactNode;
}

export const PreviewView = ({
  projectId,
  active,
  trailing,
}: PreviewViewProps) => {
  const project = useQuery(api.projects.getById, { id: projectId });
  const files = useFiles(projectId);
  const isIsolated = useCrossOriginIsolated();

  const [activated, setActivated] = useState(active);
  const outputOpen = useWorkspaceStore(
    (store) => store.showPanel && store.panelTab === "output",
  );

  if (active && !activated) {
    setActivated(true);
  }

  const { branch, branches, show } = usePreviewBranch(projectId);
  const {
    status,
    previewUrl,
    error,
    issue,
    hasPackageJson,
    restart,
    restartAll,
    dismissIssue,
  } = useWebContainer({
    projectId,
    files,
    branch,
    enabled: activated && isIsolated,
  });
  const frame = usePreviewFrame(previewUrl);
  const running = previewUrl !== null;
  const edit = useVisualEdit({
    projectId,
    branchId: branch?._id ?? null,
    frame,
    running,
    canOpenFiles: true,
  });
  useProjectPicture({
    projectId,
    url: branch ? null : previewUrl,
    files,
    calm: active && frame.ready && !frame.picking && !edit.state.on && !issue,
  });

  // A dev server that never opens a port: say where to look.
  const [slowStatus, setSlowStatus] = useState<PreviewStatus | null>(null);
  useEffect(() => {
    if (status !== "starting" && status !== "installing") return;
    const timer = window.setTimeout(() => setSlowStatus(status), SLOW_START_MS);
    return () => {
      window.clearTimeout(timer);
      // A restart begins a fresh wait: don't carry the old "slow" over.
      setSlowStatus(null);
    };
  }, [status]);
  const slow = slowStatus === status;

  const isBusy =
    status === "booting" ||
    status === "installing" ||
    status === "ready" ||
    status === "starting";

  const renderBody = () => {
    if (!isIsolated) return <IsolationNotice />;
    if (files === undefined) {
      return (
        <EmptyState media={<Spinner />} className="size-full">
          Loading the project…
        </EmptyState>
      );
    }
    if (!hasPackageJson) {
      return (
        <PreviewMessage
          icon={<FileJsonIcon strokeWidth={1.5} />}
          title="Nothing to run yet"
          description={
            branch
              ? "This branch has no package.json at the project root."
              : "Ask the agent for an app, or add a package.json with a dev script."
          }
        />
      );
    }
    if (status === "error") {
      return (
        <PreviewMessage
          icon={<TriangleAlertIcon strokeWidth={1.5} />}
          title="Preview stopped"
          description={
            <span className="font-mono text-xs break-words">{error}</span>
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" size="sm" onClick={() => restart()}>
                <RotateCcwIcon strokeWidth={1.5} />
                Restart
              </Button>
              {issue && <FixWithAgentButton issue={issue} size="sm" />}
            </div>
          }
        />
      );
    }
    if (previewUrl) {
      return (
        <VisualEditLayout edit={edit}>
          <PreviewFrame
            state={frame}
            allow="cross-origin-isolated; clipboard-read; clipboard-write"
          />
        </VisualEditLayout>
      );
    }
    return (
      <div className="flex size-full flex-col items-center justify-center gap-5 px-6 py-10 text-center">
        <div className="flex max-w-xs flex-col items-center gap-1">
          <p className="font-display text-foreground text-[15px] font-semibold tracking-[-0.01em]">
            {status === "idle" ? "Preview" : "Starting the preview"}
          </p>
          <p className="text-muted-foreground text-[13px] leading-5 text-balance">
            {startHint(status, slow)}
          </p>
        </div>
        <StartSteps status={status} />
      </div>
    );
  };

  // In a narrow pane these show once the tools have their own row, unless they
  // are of a finger's size.
  const narrowTool = running
    ? "pointer-coarse:@max-md:hidden"
    : "@max-2xl:hidden pointer-coarse:@max-4xl:hidden";

  return (
    <div className="bg-background flex h-full flex-col">
      <div className="bg-sidebar @container shrink-0 border-b">
        {/* On a phone the buttons need the room of the gaps. */}
        <div
          className={cn(
            "flex h-9 items-center gap-1 px-1 max-md:gap-0 pointer-coarse:h-11",
            // A narrow pane, and buttons of a finger's size on a phone or in a
            // tablet's pane, leave no room for the address: the tools get a
            // row of their own.
            running &&
              "@max-2xl:h-auto @max-2xl:flex-wrap @max-2xl:py-1 pointer-coarse:max-md:h-auto pointer-coarse:max-md:flex-wrap pointer-coarse:max-md:py-0.5 pointer-coarse:@max-4xl:h-auto pointer-coarse:@max-4xl:flex-wrap pointer-coarse:md:@max-4xl:py-1",
          )}
        >
          <IconButton
            label={
              branch ? "Restart this branch's server" : "Restart container"
            }
            // Preview settings can restart it too, so it gives way first.
            className={cn("@max-md:hidden", running && "@max-4xl:hidden")}
            onClick={() => restart()}
            disabled={!isIsolated || !hasPackageJson}
            disabledReason={
              !isIsolated
                ? "The preview can't run in this tab"
                : "Add a package.json first"
            }
          >
            <RotateCcwIcon strokeWidth={1.5} />
          </IconButton>
          <PreviewSourceMenu
            branch={branch}
            branches={branches}
            onShow={show}
          />
          {/* Of no use before the page runs: the status needs the room. */}
          <div className={cn("contents", !running && "@max-md:hidden")}>
            <PreviewNavigation
              state={frame}
              running={running}
              // "Fix with agent" takes its place while there is an error.
              forwardClassName={issue ? "@max-4xl:hidden" : "@max-2xl:hidden"}
            />
          </div>
          {running ? (
            <PreviewAddress state={frame} />
          ) : (
            <div
              className="bg-background text-muted-foreground flex h-6 min-w-0 flex-1 items-center gap-2 rounded-sm border px-2 font-mono text-xs"
              aria-live="polite"
            >
              {isBusy && <Spinner className="size-3" />}
              <span className="truncate">{STATUS_LABEL[status]}</span>
            </div>
          )}
          <div
            className={cn(
              "contents",
              running &&
                "@max-2xl:order-1 @max-2xl:flex @max-2xl:basis-full @max-2xl:items-center @max-2xl:gap-1 pointer-coarse:max-md:order-1 pointer-coarse:max-md:flex pointer-coarse:max-md:basis-full pointer-coarse:max-md:gap-0 pointer-coarse:@max-4xl:order-1 pointer-coarse:@max-4xl:flex pointer-coarse:@max-4xl:basis-full pointer-coarse:@max-4xl:items-center pointer-coarse:md:@max-4xl:gap-1",
            )}
          >
            {/* Off until the page runs; on a phone the status needs the room. */}
            <div
              className={cn(
                "contents",
                !running && "@max-2xl:hidden pointer-coarse:@max-4xl:hidden",
              )}
            >
              <PickElementButton state={frame} running={running} />
              <VisualEditButton edit={edit} frame={frame} running={running} />
            </div>
            <CheckPageButton
              state={frame}
              running={running}
              onOpen={() => useWorkspaceStore.getState().openPanel("checks")}
              className={narrowTool}
            />
            <DeviceMenu className={narrowTool} />
            <div
              className={cn(
                "contents",
                !running && "@max-2xl:hidden pointer-coarse:@max-4xl:hidden",
              )}
            >
              <OpenInNewTab state={frame} running={running} />
            </div>
            {issue && status !== "error" && (
              <div className="flex shrink-0 items-center">
                <FixWithAgentButton issue={issue} size="xs" />
                <IconButton
                  label="Dismiss error"
                  className="size-6"
                  onClick={dismissIssue}
                >
                  <XIcon className="size-3.5" strokeWidth={1.5} />
                </IconButton>
              </div>
            )}
            <IconButton
              label={outputOpen ? "Hide output" : "Show output"}
              aria-pressed={outputOpen}
              onClick={() => {
                const store = useWorkspaceStore.getState();
                if (outputOpen) store.setShowPanel(false);
                else store.openPanel("output");
              }}
            >
              <PanelBottomIcon strokeWidth={1.5} />
            </IconButton>
            {project?.role === "owner" && (
              <PreviewSettingsPopover
                projectId={projectId}
                settings={project.settings}
                onSave={restartAll}
              />
            )}
          </div>
          {trailing && (
            <>
              <span aria-hidden className="bg-border mx-1 h-4 w-px shrink-0" />
              {trailing}
            </>
          )}
        </div>
      </div>

      <PreviewBranchNote
        projectId={projectId}
        shown={branch?._id ?? null}
        onShow={show}
      />
      <div className="min-h-0 flex-1">{renderBody()}</div>
    </div>
  );
};
