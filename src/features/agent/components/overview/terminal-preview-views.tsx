"use client";

import { GlobeIcon, ExternalLinkIcon, TerminalIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useSyncExternalStore } from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { PreviewRuntime } from "@/features/preview/lib/preview-runtime";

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
}: {
  runtime: PreviewRuntime | null;
}) => {
  const state = useRuntimeState(runtime);
  if (!runtime) {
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
          onClick={runtime.clearOutput}
        >
          Clear
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        <PreviewTerminal source={runtime} />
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
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-[12px]">
          {state.previewUrl}
        </span>
        <Button
          asChild
          variant="ghost"
          size="icon-xs"
          aria-label="Open in new tab"
        >
          <a href={state.previewUrl} target="_blank" rel="noreferrer">
            <ExternalLinkIcon />
          </a>
        </Button>
      </div>
      <iframe
        title="Preview"
        src={state.previewUrl}
        // The app is untrusted user code on another origin: scripts, forms,
        // popups and downloads work; top navigation and the parent page don't.
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
        className="min-h-0 w-full flex-1 bg-white"
      />
    </div>
  );
};
