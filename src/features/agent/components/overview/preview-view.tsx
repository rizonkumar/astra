"use client";

import {
  GlobeIcon,
  RotateCcwIcon,
  SquareChevronRightIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import {
  ConsoleActions,
  ConsoleView,
} from "@/features/preview/components/console-view";
import { IsolationNotice } from "@/features/preview/components/isolation-notice";
import { PreviewFrame } from "@/features/preview/components/preview-frame";
import {
  startHint,
  StartSteps,
} from "@/features/preview/components/preview-start";
import { PreviewSourceMenu } from "@/features/preview/components/preview-source-menu";
import {
  DeviceMenu,
  OpenInNewTab,
  PickElementButton,
  PreviewAddress,
  PreviewNavigation,
} from "@/features/preview/components/preview-toolbar";
import { useCrossOriginIsolated } from "@/features/preview/hooks/use-cross-origin-isolated";
import { usePreviewFrame } from "@/features/preview/hooks/use-preview-frame";
import { useProjectPicture } from "@/features/preview/hooks/use-project-picture";
import { useWebContainer } from "@/features/preview/hooks/use-webcontainer";
import type { PreviewDevice } from "@/features/preview/lib/preview-devices";
import { useConsoleErrorCount } from "@/features/preview/store/use-console-store";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useFiles } from "@/features/projects/hooks/use-files";
import { VisualEditButton } from "@/features/visual-edit/components/visual-edit-button";
import { VisualEditLayout } from "@/features/visual-edit/components/visual-edit-layout";
import { useVisualEdit } from "@/features/visual-edit/hooks/use-visual-edit";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../../convex/_generated/dataModel";

/**
 * The project's app beside a thread: the thread's branch when it has one, or
 * main. It starts on request, since a first run installs every package.
 */
export const PreviewView = ({
  projectId,
  branch,
  loaded,
  onLoad,
}: {
  projectId: Id<"projects">;
  /** The thread's open branch. */
  branch: { _id: Id<"branches">; name: string } | null;
  /** The tab keeps the container alive, also while this view is closed. */
  loaded: boolean;
  onLoad: () => void;
}) => {
  const isIsolated = useCrossOriginIsolated();
  const files = useFiles(projectId);
  const [showMain, setShowMain] = useState(false);
  const shown = showMain ? null : branch;
  const [wanted, setWanted] = useState(false);
  const { status, previewUrl, error, issue, hasPackageJson, started, restart } =
    useWebContainer({
      projectId,
      files,
      branch: shown,
      enabled: wanted && loaded && isIsolated,
    });
  const frame = usePreviewFrame(previewUrl);
  const edit = useVisualEdit({
    projectId,
    branchId: shown?._id ?? null,
    frame,
    running: previewUrl !== null,
    canOpenFiles: false,
  });
  useProjectPicture({
    projectId,
    url: shown ? null : previewUrl,
    files,
    calm: frame.ready && !frame.picking && !edit.state.on && !issue,
  });
  const [device, setDevice] = useState<PreviewDevice>("responsive");
  const [showConsole, setShowConsole] = useState(false);
  const consoleErrors = useConsoleErrorCount();
  // One that already runs, e.g. from before this tab was opened again.
  if (started && !wanted) setWanted(true);

  const start = () => {
    onLoad();
    setWanted(true);
  };
  const source = (
    <PreviewSourceMenu
      branch={shown}
      branches={branch ? [branch] : []}
      onShow={(branchId) => setShowMain(branchId === null)}
    />
  );

  if (!isIsolated) return <IsolationNotice />;

  if (!previewUrl) {
    const waiting = wanted && hasPackageJson && status !== "error";
    return (
      <div className="flex h-full min-h-0 flex-col">
        {branch && (
          <div className="flex h-9 shrink-0 items-center border-b px-1 pointer-coarse:h-11">
            {source}
          </div>
        )}
        {waiting ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-6 text-center">
            <p className="text-muted-foreground max-w-xs text-[13px] leading-5 text-balance">
              {startHint(status, false).replace("Output", "the Terminal tab")}
            </p>
            <StartSteps status={status} />
          </div>
        ) : wanted && status === "error" ? (
          <EmptyState
            icon={TriangleAlertIcon}
            title="Preview stopped"
            className="flex-1"
            action={
              <Button variant="outline" size="sm" onClick={restart}>
                <RotateCcwIcon strokeWidth={1.5} />
                Restart
              </Button>
            }
          >
            <span className="font-mono text-xs break-words">{error}</span>
          </EmptyState>
        ) : (
          <EmptyState
            icon={GlobeIcon}
            title={
              files && !hasPackageJson
                ? "Nothing to run yet"
                : "Preview isn't running"
            }
            className="flex-1"
            action={
              <Button
                variant="outline"
                size="sm"
                disabled={!files || !hasPackageJson}
                onClick={start}
              >
                Start preview
              </Button>
            }
          >
            {files && !hasPackageJson
              ? "The app needs a package.json with a dev script at the project root."
              : `Runs ${shown ? "this thread's branch" : "the main files"} in your browser.`}
          </EmptyState>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="@container flex h-9 shrink-0 items-center gap-1 border-b px-1 pointer-coarse:h-11">
        {source}
        <PreviewNavigation state={frame} running />
        <PreviewAddress state={frame} />
        <PickElementButton state={frame} running />
        <VisualEditButton edit={edit} frame={frame} running />
        <DeviceMenu device={device} onChange={setDevice} />
        <IconButton
          label={showConsole ? "Hide console" : "Show console"}
          aria-pressed={showConsole}
          onClick={() => setShowConsole(!showConsole)}
          className={cn("relative", showConsole && "bg-muted text-foreground")}
        >
          <SquareChevronRightIcon strokeWidth={1.5} />
          {consoleErrors > 0 && (
            <span className="bg-destructive absolute top-1 right-1 size-1.5 rounded-full">
              <span className="sr-only">, {consoleErrors} errors</span>
            </span>
          )}
        </IconButton>
        <OpenInNewTab state={frame} running />
      </div>
      <div className="min-h-0 flex-1">
        <VisualEditLayout edit={edit}>
          <PreviewFrame
            state={frame}
            device={device}
            // The app is untrusted user code on another origin: scripts, forms,
            // popups and downloads work; top navigation and the parent page don't.
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
          />
        </VisualEditLayout>
      </div>
      {showConsole && (
        <section
          aria-label="Preview console"
          className="flex h-2/5 min-h-0 shrink-0 flex-col border-t"
        >
          <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b pr-1 pl-3 text-[12px]">
            Console
            <div className="flex items-center gap-0.5">
              <ConsoleActions />
            </div>
          </div>
          <div className="min-h-0 flex-1">
            <ConsoleView />
          </div>
        </section>
      )}
    </div>
  );
};
