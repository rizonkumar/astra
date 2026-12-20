"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { Allotment } from "allotment";
import { useQuery } from "convex/react";
import {
  ExternalLinkIcon,
  FileJsonIcon,
  PanelBottomIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
  EraserIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { IsolationNotice } from "@/features/preview/components/isolation-notice";
import { PreviewSettingsPopover } from "@/features/preview/components/preview-settings-popover";
import { PreviewTerminal } from "@/features/preview/components/preview-terminal";
import { useCrossOriginIsolated } from "@/features/preview/hooks/use-cross-origin-isolated";
import { useWebContainer } from "@/features/preview/hooks/use-webcontainer";
import type { PreviewStatus } from "@/features/preview/lib/preview-runtime";
import { useFiles } from "@/features/projects/hooks/use-files";
import { cn } from "@/lib/utils";

import "allotment/dist/style.css";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const STATUS_LABEL: Record<PreviewStatus, string> = {
  idle: "Waiting to start…",
  booting: "Booting…",
  installing: "Installing dependencies…",
  starting: "Starting dev server…",
  running: "",
  error: "Stopped",
};

const ToolbarButton = ({
  label,
  children,
  ...props
}: ComponentProps<typeof Button> & { label: string; children: ReactNode }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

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
  <Empty className="size-full">
    <EmptyHeader>
      <EmptyMedia variant="icon">{icon}</EmptyMedia>
      <EmptyTitle className="font-display">{title}</EmptyTitle>
      <EmptyDescription>{description}</EmptyDescription>
    </EmptyHeader>
    {action && <EmptyContent>{action}</EmptyContent>}
  </Empty>
);

interface PreviewViewProps {
  projectId: Id<"projects">;
  /** Whether the preview pane is visible. The container boots on first activation and keeps running when hidden. */
  active: boolean;
}

export const PreviewView = ({ projectId, active }: PreviewViewProps) => {
  const project = useQuery(api.projects.getById, { id: projectId });
  const files = useFiles(projectId);
  const isIsolated = useCrossOriginIsolated();

  const [activated, setActivated] = useState(active);
  const [showTerminal, setShowTerminal] = useState(true);
  const [frameKey, setFrameKey] = useState(0);

  if (active && !activated) {
    setActivated(true);
  }

  const hasPackageJson =
    files?.some((file) => !file.parentId && file.name === "package.json") ??
    false;

  const { status, previewUrl, error, restart, terminal } = useWebContainer({
    files,
    settings: project?.settings,
    enabled: activated && isIsolated && hasPackageJson && project !== undefined,
  });

  const isBusy =
    status === "booting" || status === "installing" || status === "starting";

  const renderBody = () => {
    if (!isIsolated) return <IsolationNotice />;
    if (files === undefined) {
      return (
        <div className="flex size-full items-center justify-center">
          <Spinner className="text-muted-foreground" />
        </div>
      );
    }
    if (!hasPackageJson) {
      return (
        <PreviewMessage
          icon={<FileJsonIcon strokeWidth={1.5} />}
          title="Nothing to run yet"
          description="Add a package.json with a dev script at the project root, then come back here."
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
            <Button variant="outline" size="sm" onClick={() => restart()}>
              <RotateCcwIcon strokeWidth={1.5} />
              Restart
            </Button>
          }
        />
      );
    }
    if (previewUrl) {
      return (
        <iframe
          key={frameKey}
          src={previewUrl}
          title="App preview"
          allow="cross-origin-isolated; clipboard-read; clipboard-write"
          className="size-full border-0 bg-white"
        />
      );
    }
    return (
      <PreviewMessage
        icon={<Spinner />}
        title={STATUS_LABEL[status]}
        description="The first run installs dependencies and can take a minute. Output streams to the terminal below."
      />
    );
  };

  return (
    <div className="bg-background flex h-full flex-col">
      <div className="bg-sidebar flex h-8 shrink-0 items-center gap-1 border-b px-1">
        <ToolbarButton
          label="Restart container"
          onClick={() => restart()}
          disabled={!isIsolated || !hasPackageJson}
        >
          <RotateCcwIcon strokeWidth={1.5} />
        </ToolbarButton>
        <ToolbarButton
          label="Reload preview"
          onClick={() => setFrameKey((key) => key + 1)}
          disabled={!previewUrl}
        >
          <RefreshCwIcon strokeWidth={1.5} />
        </ToolbarButton>
        <div
          className="bg-background text-muted-foreground flex h-6 min-w-0 flex-1 items-center gap-2 rounded-sm border px-2 font-mono text-xs"
          aria-live="polite"
        >
          {isBusy && <Spinner className="size-3" />}
          <span className={cn("truncate", previewUrl && "text-foreground")}>
            {previewUrl ?? STATUS_LABEL[status]}
          </span>
        </div>
        {previewUrl ? (
          <ToolbarButton label="Open in new tab" asChild>
            <a href={previewUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLinkIcon strokeWidth={1.5} />
            </a>
          </ToolbarButton>
        ) : (
          <ToolbarButton label="Open in new tab" disabled>
            <ExternalLinkIcon strokeWidth={1.5} />
          </ToolbarButton>
        )}
        <ToolbarButton
          label={showTerminal ? "Hide terminal" : "Show terminal"}
          aria-pressed={showTerminal}
          onClick={() => setShowTerminal((value) => !value)}
        >
          <PanelBottomIcon strokeWidth={1.5} />
        </ToolbarButton>
        <PreviewSettingsPopover
          projectId={projectId}
          settings={project?.settings}
          onSave={restart}
        />
      </div>

      <div className="min-h-0 flex-1">
        <Allotment vertical>
          <Allotment.Pane minSize={120}>{renderBody()}</Allotment.Pane>
          <Allotment.Pane
            visible={showTerminal}
            minSize={96}
            preferredSize={200}
            snap
          >
            <section
              aria-label="Terminal"
              className="flex h-full flex-col border-t"
            >
              <header className="bg-sidebar flex h-7 shrink-0 items-center justify-between border-b pr-1 pl-3">
                <span className="label-micro">Terminal</span>
                <div className="flex items-center">
                  <ToolbarButton
                    label="Clear terminal"
                    className="size-6"
                    onClick={terminal.clearOutput}
                  >
                    <EraserIcon className="size-3.5" strokeWidth={1.5} />
                  </ToolbarButton>
                </div>
              </header>
              <PreviewTerminal source={terminal} />
            </section>
          </Allotment.Pane>
        </Allotment>
      </div>
    </div>
  );
};
