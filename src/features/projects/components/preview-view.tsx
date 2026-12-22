"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import {
  CheckIcon,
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
import { PreviewFrame } from "@/features/preview/components/preview-frame";
import {
  DeviceMenu,
  OpenInNewTab,
  PickElementButton,
  PreviewAddress,
  PreviewNavigation,
} from "@/features/preview/components/preview-toolbar";
import { PreviewSettingsPopover } from "@/features/preview/components/preview-settings-popover";
import { useCrossOriginIsolated } from "@/features/preview/hooks/use-cross-origin-isolated";
import { usePreviewFrame } from "@/features/preview/hooks/use-preview-frame";
import { useWebContainer } from "@/features/preview/hooks/use-webcontainer";
import type { PreviewDevice } from "@/features/preview/lib/preview-devices";
import type {
  PreviewIssue,
  PreviewStatus,
} from "@/features/preview/lib/preview-runtime";
import { useFiles } from "@/features/projects/hooks/use-files";
import { cn } from "@/lib/utils";

import { IconButton } from "./workspace/icon-button";
import { useWorkspaceStore } from "./workspace/use-workspace-store";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const STATUS_LABEL: Record<PreviewStatus, string> = {
  idle: "Waiting to start…",
  booting: "Booting…",
  installing: "Installing dependencies…",
  ready: "Starting dev server…",
  starting: "Starting dev server…",
  running: "",
  error: "Stopped",
};

/** The three things a first run does, in order. */
const STEPS: { label: string; statuses: PreviewStatus[] }[] = [
  { label: "Boot Node in this tab", statuses: ["booting"] },
  { label: "Install dependencies", statuses: ["installing"] },
  { label: "Start the dev server", statuses: ["ready", "starting"] },
];

/** Where a run is: done steps ticked, the current one spinning, the rest faint. */
const StartSteps = ({ status }: { status: PreviewStatus }) => {
  const current = STEPS.findIndex((step) => step.statuses.includes(status));
  return (
    <ol aria-label="Starting the preview" className="flex flex-col gap-1.5">
      {STEPS.map((step, index) => {
        const done = current > index;
        const active = current === index;
        let marker: ReactNode;
        if (done) marker = <CheckIcon aria-hidden className="size-3.5" />;
        else if (active) marker = <Spinner aria-hidden className="size-3.5" />;
        else {
          marker = (
            <span aria-hidden className="bg-border size-1.5 rounded-full" />
          );
        }
        return (
          <li
            key={step.label}
            aria-current={active ? "step" : undefined}
            className={cn(
              "flex items-center gap-2 text-[13px]",
              done && "text-muted-foreground",
              active && "text-foreground",
              !done && !active && "text-faint-foreground",
            )}
          >
            <span className="flex size-4 items-center justify-center">
              {marker}
            </span>
            {step.label}
          </li>
        );
      })}
    </ol>
  );
};

/** After this long without a port, say where to look. */
const SLOW_START_MS = 45_000;

const startHint = (status: PreviewStatus, slow: boolean) => {
  if (slow && status === "starting") {
    return "No port has opened yet. Check the dev command in preview settings, or follow it in Output (⌘J).";
  }
  if (slow) {
    return "Still installing. Large projects can take a few minutes; follow it in Output (⌘J).";
  }
  return "The first run installs dependencies and can take a minute. Follow it in Output (⌘J).";
};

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
    <Button variant="outline" size={size} onClick={() => askAgentToFix(issue)}>
      <WrenchIcon strokeWidth={1.5} />
      <span className={cn(size === "xs" && "@max-2xl:sr-only")}>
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
  const [device, setDevice] = useState<PreviewDevice>("responsive");

  if (active && !activated) {
    setActivated(true);
  }

  const hasPackageJson =
    files?.some((file) => !file.parentId && file.name === "package.json") ??
    false;

  const { status, previewUrl, error, issue, restart, dismissIssue } =
    useWebContainer({
      projectId,
      files,
      settings: project?.settings,
      enabled:
        activated && isIsolated && hasPackageJson && project !== undefined,
    });
  const frame = usePreviewFrame(previewUrl);
  const running = previewUrl !== null;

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
          description="Add a package.json with a dev script at the project root."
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
        <PreviewFrame
          state={frame}
          device={device}
          allow="cross-origin-isolated; clipboard-read; clipboard-write"
        />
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

  return (
    <div className="bg-background flex h-full flex-col">
      <div className="bg-sidebar @container flex h-9 shrink-0 items-center gap-1 border-b px-1 pointer-coarse:h-11">
        <IconButton
          label="Restart container"
          // Preview settings can restart it too, so it gives way first.
          className={cn(running && "@max-2xl:hidden")}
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
        <PreviewNavigation state={frame} running={running} />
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
        <PickElementButton state={frame} running={running} />
        <DeviceMenu device={device} onChange={setDevice} />
        <OpenInNewTab state={frame} running={running} />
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
        <PreviewSettingsPopover
          projectId={projectId}
          settings={project?.settings}
          onSave={restart}
        />
        {trailing && (
          <>
            <span aria-hidden className="bg-border mx-1 h-4 w-px shrink-0" />
            {trailing}
          </>
        )}
      </div>

      <PreviewBranchNote projectId={projectId} />
      <div className="min-h-0 flex-1">{renderBody()}</div>
    </div>
  );
};
