"use client";

import { TerminalIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useRef, useSyncExternalStore } from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  OutputTabs,
  useOutputChoice,
} from "@/features/preview/components/output-tabs";
import {
  TerminalActions,
  type TerminalControls,
} from "@/features/preview/components/terminal-actions";
import { useTerminalLinks } from "@/features/preview/hooks/use-terminal-links";
import type { PreviewRuntime } from "@/features/preview/lib/preview-runtime";

import type { Id } from "../../../../../convex/_generated/dataModel";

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
  projectId,
  runtime,
  branchId,
  previewBranchId,
  onPreview,
}: {
  projectId: Id<"projects">;
  runtime: PreviewRuntime | null;
  /** The thread's branch, shown first when it has output. */
  branchId: Id<"branches"> | null;
  /** What the Preview tab shows; null: main. */
  previewBranchId: Id<"branches"> | null;
  /** Opens the Preview tab. */
  onPreview: () => void;
}) => {
  const state = useRuntimeState(runtime);
  const output = useOutputChoice(runtime, state, branchId);
  const { selected, select, source } = output;
  const controls = useRef<TerminalControls | null>(null);
  const setControls = useCallback((next: TerminalControls | null) => {
    controls.current = next;
  }, []);
  const links = useTerminalLinks({
    projectId,
    runtime,
    branchId: output.branchId,
    canPreview: (id) => id === previewBranchId,
    onPreview,
  });
  if (!runtime || !source) {
    return (
      <EmptyState
        icon={TerminalIcon}
        title="No commands yet"
        className="h-full"
      >
        Commands the agent runs in your browser stream here live.
      </EmptyState>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 text-[12px] pointer-coarse:h-12 pointer-coarse:pr-1">
        {state?.agentCommand ? (
          <Spinner className="text-muted-foreground size-3.5" />
        ) : (
          <TerminalIcon className="text-faint-foreground size-3.5" />
        )}
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono">
          {state?.agentCommand ?? "Agent terminal"}
        </span>
        <div className="flex shrink-0 items-center">
          <TerminalActions
            getControls={() => controls.current}
            className="pointer-coarse:size-9"
          />
        </div>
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
        <PreviewTerminal
          source={source}
          links={links}
          onControls={setControls}
        />
      </div>
    </div>
  );
};
