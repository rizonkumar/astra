"use client";

import { GlobeIcon, SquareChevronRightIcon, TerminalIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useState, useSyncExternalStore } from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  ConsoleActions,
  ConsoleView,
} from "@/features/preview/components/console-view";
import {
  OutputTabs,
  useOutputChoice,
} from "@/features/preview/components/output-tabs";
import { PreviewFrame } from "@/features/preview/components/preview-frame";
import {
  DeviceMenu,
  OpenInNewTab,
  PickElementButton,
  PreviewAddress,
  PreviewNavigation,
} from "@/features/preview/components/preview-toolbar";
import { usePreviewFrame } from "@/features/preview/hooks/use-preview-frame";
import type { PreviewDevice } from "@/features/preview/lib/preview-devices";
import type { PreviewRuntime } from "@/features/preview/lib/preview-runtime";
import { useConsoleErrorCount } from "@/features/preview/store/use-console-store";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { editorHref } from "../../lib/routes";

const PreviewTerminal = dynamic(
  () =>
    import("@/features/preview/components/preview-terminal").then(
      (module) => module.PreviewTerminal,
    ),
  { ssr: false },
);

const noopSubscribe = () => () => {};
const getNull = () => null;

/** The preview runtime's state; stable callbacks keep the subscription alive across renders. */
export const useRuntimeState = (runtime: PreviewRuntime | null) => {
  const getSnapshot = useCallback(
    () => runtime?.getSnapshot() ?? null,
    [runtime],
  );
  return useSyncExternalStore(
    runtime?.subscribe ?? noopSubscribe,
    getSnapshot,
    getNull,
  );
};

export const TerminalView = ({
  runtime,
  branchId,
}: {
  runtime: PreviewRuntime | null;
  /** The thread's branch, shown first when it has output. */
  branchId: Id<"branches"> | null;
}) => {
  const state = useRuntimeState(runtime);
  const { selected, select, source } = useOutputChoice(
    runtime,
    state,
    branchId,
  );
  if (!runtime || !source) {
    return (
      <EmptyState icon={TerminalIcon} title="No commands yet">
        Commands the agent runs in your browser stream here live.
      </EmptyState>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 text-[12px]">
        {state?.agentCommand ? (
          <Spinner className="text-muted-foreground size-3.5" />
        ) : (
          <TerminalIcon className="text-faint-foreground size-3.5" />
        )}
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono">
          {state?.agentCommand ?? "Agent terminal"}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="text-muted-foreground"
          onClick={source.clearOutput}
        >
          Clear
        </Button>
      </div>
      <OutputTabs
        state={state}
        selected={selected}
        onSelect={select}
        className="shrink-0 border-b px-2 py-1.5"
      />
      <div className="flex min-h-0 flex-1 flex-col">
        <PreviewTerminal source={source} />
      </div>
    </div>
  );
};

export const PreviewView = ({
  runtime,
  projectId,
}: {
  runtime: PreviewRuntime | null;
  projectId: Id<"projects">;
}) => {
  const state = useRuntimeState(runtime);
  const frame = usePreviewFrame(state?.previewUrl ?? null);
  const [device, setDevice] = useState<PreviewDevice>("responsive");
  const [showConsole, setShowConsole] = useState(false);
  const consoleErrors = useConsoleErrorCount();
  if (!state?.previewUrl) {
    return (
      <EmptyState
        icon={GlobeIcon}
        title="Preview isn't running"
        action={
          <Button asChild variant="outline" size="sm">
            <Link href={editorHref(projectId)}>Open the Editor</Link>
          </Button>
        }
      >
        The app runs in your browser (WebContainer). Start it from the
        Editor&apos;s Preview; it shows here while it runs.
      </EmptyState>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="@container flex h-9 shrink-0 items-center gap-1 border-b px-1 pointer-coarse:h-11">
        <PreviewNavigation state={frame} running />
        <PreviewAddress state={frame} />
        <PickElementButton state={frame} running />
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
        <PreviewFrame
          state={frame}
          device={device}
          // The app is untrusted user code on another origin: scripts, forms,
          // popups and downloads work; top navigation and the parent page don't.
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
        />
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
