"use client";

import { ChevronDownIcon, EraserIcon, TerminalIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useCommandRunner } from "@/features/preview/hooks/use-command-runner";
import type { PreviewRuntime } from "@/features/preview/lib/preview-runtime";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";

// xterm loads only when the drawer is first opened.
const PreviewTerminal = dynamic(
  () =>
    import("@/features/preview/components/preview-terminal").then(
      (module) => module.PreviewTerminal,
    ),
  { ssr: false },
);

const useRuntimeState = (runtime: PreviewRuntime) =>
  useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );

const statusText = (runtime: ReturnType<typeof useRuntimeState>) => {
  if (runtime.agentCommand) return runtime.agentCommand;
  switch (runtime.status) {
    case "booting":
      return "Booting…";
    case "installing":
      return "Installing dependencies…";
    case "error":
      return "Stopped";
    default:
      return "Idle";
  }
};

const TerminalDrawer = ({ runtime }: { runtime: PreviewRuntime }) => {
  const state = useRuntimeState(runtime);
  const [open, setOpen] = useState(false);
  const busy =
    Boolean(state.agentCommand) ||
    state.status === "booting" ||
    state.status === "installing";

  return (
    <section aria-label="Agent terminal" className="flex flex-col gap-1.5">
      <div className="flex justify-end">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-ring flex h-6 max-w-full min-w-0 items-center gap-1.5 rounded-sm px-2 text-[11px] pointer-coarse:h-10 transition-colors duration-(--duration-fast) focus-visible:outline-2"
        >
          {busy ? (
            <Spinner className="text-ai size-3 shrink-0" />
          ) : (
            <TerminalIcon className="size-3 shrink-0" />
          )}
          <span className="shrink-0">Agent terminal</span>
          <span
            role="status"
            className={cn(
              "truncate",
              state.agentCommand && "text-ai font-mono",
              state.status === "error" && "text-destructive",
            )}
          >
            · {statusText(state)}
          </span>
          <ChevronDownIcon
            className={cn(
              "size-3 shrink-0 transition-transform duration-(--duration-fast)",
              !open && "rotate-180",
            )}
          />
        </button>
      </div>
      {open && (
        <div className="flex h-56 flex-col overflow-hidden rounded-md border">
          <header className="bg-sidebar flex h-7 shrink-0 items-center gap-2 border-b pr-1 pl-3">
            <span className="label-micro">Terminal</span>
            <span className="text-muted-foreground truncate text-[11px]">
              Commands the agent runs in your browser
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Clear terminal"
              className="ml-auto size-6"
              onClick={runtime.clearOutput}
            >
              <EraserIcon className="size-3.5" />
            </Button>
          </header>
          <PreviewTerminal source={runtime} />
        </div>
      )}
    </section>
  );
};

/**
 * Agent layout: runs the agent's commands in this tab and, once the
 * container was started, shows a small "Agent terminal" toggle with its
 * live output. Renders nothing until the agent queues a command.
 */
export const AgentTerminal = ({ projectId }: { projectId: Id<"projects"> }) => {
  const runtime = useCommandRunner(projectId);
  return runtime ? <TerminalDrawer runtime={runtime} /> : null;
};
