"use client";

import { useQuery } from "convex/react";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  EraserIcon,
  PlusIcon,
  SquareTerminalIcon,
  TrashIcon,
  TriangleAlertIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useShallow } from "zustand/react/shallow";

import { EmptyState } from "@/components/empty-state";
import { SectionErrorBoundary } from "@/components/section-error-boundary";
import { FileTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { askAgentToFix } from "@/features/editor/lib/agent-bridge";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { IsolationNotice } from "@/features/preview/components/isolation-notice";
import { PreviewTerminal } from "@/features/preview/components/preview-terminal";
import {
  ShellTerminal,
  type ShellControls,
} from "@/features/preview/components/shell-terminal";
import { useCrossOriginIsolated } from "@/features/preview/hooks/use-cross-origin-isolated";
import {
  getSharedRuntime,
  retainSharedRuntime,
} from "@/features/preview/lib/shared-runtime";
import { useProjectPaths } from "@/features/workbench/hooks/use-project-paths";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import { openFileAt } from "@/features/workbench/lib/workspace";
import { cn } from "@/lib/utils";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { IconButton } from "../workspace/icon-button";
import {
  useWorkspaceStore,
  type PanelTab,
} from "../workspace/use-workspace-store";
import { useProblemCounts, useProblemsStore, type Problem } from "./problems";

const TABS: { id: PanelTab; label: string }[] = [
  { id: "terminal", label: "Terminal" },
  { id: "output", label: "Output" },
  { id: "problems", label: "Problems" },
];

/**
 * Boots the project's shared runtime in the background (mount + install, no
 * dev server) once a shell is wanted, and keeps it alive while the panel is.
 */
const useShellRuntime = (projectId: Id<"projects">, wanted: boolean) => {
  const isolated = useCrossOriginIsolated();
  const enabled = wanted && isolated;
  const runtime = getSharedRuntime(projectId);
  const files = useQuery(api.files.getFiles, enabled ? { projectId } : "skip");
  const project = useQuery(
    api.projects.getById,
    enabled ? { id: projectId } : "skip",
  );
  const { status } = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );
  // Shells attach once the runtime started booting, so they share its container.
  const ready = enabled && status !== "idle";

  useEffect(
    () => (enabled ? retainSharedRuntime(projectId) : undefined),
    [enabled, projectId],
  );

  const installCommand = project?.settings?.installCommand;
  const devCommand = project?.settings?.devCommand;
  const projectLoaded = project !== undefined;

  useEffect(() => {
    if (!enabled || !files || !projectLoaded) return;
    runtime.configure({ installCommand, devCommand });
    runtime.prepare(files);
  }, [enabled, files, projectLoaded, runtime, installCommand, devCommand]);

  return { isolated, ready };
};

interface Session {
  id: number;
  exited: boolean;
}

const TerminalView = ({
  projectId,
  active,
  sessions,
  activeSession,
  controls,
  onExit,
  onNew,
}: {
  projectId: Id<"projects">;
  active: boolean;
  sessions: Session[];
  activeSession: number | null;
  controls: Map<number, ShellControls>;
  onExit: (id: number) => void;
  onNew: () => void;
}) => {
  const { isolated, ready } = useShellRuntime(projectId, true);

  useEffect(() => {
    if (!active || activeSession === null) return;
    const frame = requestAnimationFrame(() =>
      controls.get(activeSession)?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [active, activeSession, controls]);

  if (!isolated) return <IsolationNotice />;
  if (!ready) {
    return (
      <EmptyState media={<Spinner />} className="size-full py-4">
        Starting the container…
      </EmptyState>
    );
  }
  if (sessions.length === 0) {
    return (
      <EmptyState
        icon={SquareTerminalIcon}
        className="size-full py-4"
        action={
          <Button variant="outline" size="sm" onClick={onNew}>
            New terminal
          </Button>
        }
      >
        No terminal open.
      </EmptyState>
    );
  }
  return (
    <div className="relative size-full">
      {sessions.map(({ id }) => (
        <div
          key={id}
          className={cn(
            "absolute inset-0",
            id !== activeSession && "invisible",
          )}
        >
          <ShellTerminal
            onControls={(value) => {
              if (value) controls.set(id, value);
              else controls.delete(id);
            }}
            onExit={() => onExit(id)}
          />
        </div>
      ))}
    </div>
  );
};

const OutputView = ({ projectId }: { projectId: Id<"projects"> }) => {
  const runtime = getSharedRuntime(projectId);
  const { status } = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );
  return (
    <div className="relative flex size-full flex-col">
      <PreviewTerminal source={runtime} />
      {status === "idle" && (
        <EmptyState
          icon={SquareTerminalIcon}
          className="bg-background absolute inset-0 py-4"
        >
          No output yet. The dev server and agent commands write here once the
          preview starts.
        </EmptyState>
      )}
    </div>
  );
};

const ProblemsView = ({ projectId }: { projectId: Id<"projects"> }) => {
  const problems = useProblemsStore((store) => store.problems);
  const { files } = useProjectPaths(projectId, problems.length > 0);
  const byPath = useMemo(
    () => new Map(files.map((file) => [file.path, file.id])),
    [files],
  );

  const groups = useMemo(() => {
    const map = new Map<string, Problem[]>();
    for (const problem of problems) {
      map.set(problem.path, [...(map.get(problem.path) ?? []), problem]);
    }
    return [...map.entries()];
  }, [problems]);

  if (problems.length === 0) {
    return (
      <EmptyState icon={CircleCheckIcon} className="size-full py-4">
        No problems in the dev server or command output.
      </EmptyState>
    );
  }

  const open = (problem: Problem) => {
    const fileId = byPath.get(problem.path);
    if (!fileId) return;
    openFileAt(projectId, fileId, {
      isDesktop: window.matchMedia("(min-width: 768px)").matches,
      target: { line: problem.line, column: problem.column },
    });
  };

  return (
    <ul className="size-full overflow-y-auto py-1 text-[13px]">
      {groups.map(([path, items]) => (
        <li key={path}>
          <div className="flex h-7 items-center gap-1.5 px-3">
            <FileTypeIcon
              fileName={path.split("/").pop() ?? path}
              className="size-4 shrink-0"
            />
            <span className="truncate">{path.split("/").pop()}</span>
            <span className="text-faint-foreground truncate font-mono text-[11px]">
              {path}
            </span>
            <span className="bg-muted text-muted-foreground ml-1 rounded-full px-1.5 text-[11px] tabular-nums">
              {items.length}
            </span>
          </div>
          <ul>
            {items.map((problem, index) => (
              <li key={index}>
                <button
                  type="button"
                  disabled={!byPath.has(path)}
                  onClick={() => open(problem)}
                  className="hover:bg-muted/60 focus-visible:outline-ring flex min-h-7 w-full items-start gap-2 py-1 pr-3 pl-8 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:cursor-default"
                >
                  {problem.severity === "error" ? (
                    <CircleAlertIcon className="text-destructive mt-0.5 size-3.5 shrink-0 stroke-[1.5]" />
                  ) : (
                    <TriangleAlertIcon className="text-warning mt-0.5 size-3.5 shrink-0 stroke-[1.5]" />
                  )}
                  <span className="min-w-0 flex-1 break-words">
                    {problem.message}
                    {problem.source && (
                      <span className="text-faint-foreground ml-1.5 font-mono text-[11px]">
                        {problem.source}
                      </span>
                    )}
                  </span>
                  <span className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums">
                    [Ln {problem.line}, Col {problem.column}]
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
};

const AgentCommandIndicator = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const runtime = getSharedRuntime(projectId);
  const { agentCommand } = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );
  if (!agentCommand) return null;
  return (
    <span
      role="status"
      className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-[11px]"
    >
      <Spinner className="text-ai size-3 shrink-0" />
      <span className="truncate">
        Agent is running{" "}
        <code className="text-ai font-mono">{agentCommand}</code>
      </span>
    </span>
  );
};

const FixIssueButton = ({ projectId }: { projectId: Id<"projects"> }) => {
  const aiFeatures = useAiFeatures();
  const runtime = getSharedRuntime(projectId);
  const { issue } = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );
  if (!issue || !aiFeatures) return null;
  return (
    <Button variant="outline" size="xs" onClick={() => askAgentToFix(issue)}>
      <WrenchIcon strokeWidth={1.5} />
      Fix with agent
    </Button>
  );
};

/** Keeps a tab's view mounted after its first activation (shells keep running). */
const Lazy = ({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) => {
  const [mounted, setMounted] = useState(active);
  if (active && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <div
      role="tabpanel"
      inert={!active}
      className={cn("absolute inset-0", !active && "invisible")}
    >
      {children}
    </div>
  );
};

/** VS Code style bottom panel: Terminal · Output · Problems (⌘J). */
export const BottomPanel = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { panelTab, panelMaximized, openPanel, setShowPanel, setMaximized } =
    useWorkspaceStore(
      useShallow((store) => ({
        panelTab: store.panelTab,
        panelMaximized: store.panelMaximized,
        openPanel: store.openPanel,
        setShowPanel: store.setShowPanel,
        setMaximized: store.setPanelMaximized,
      })),
    );
  const { errors, warnings } = useProblemCounts();
  const toggleShortcut = useShortcutText("view.togglePanel");

  const nextId = useRef(2);
  const [sessions, setSessions] = useState<Session[]>([
    { id: 1, exited: false },
  ]);
  const [activeSession, setActiveSession] = useState<number | null>(1);
  const [controls] = useState(() => new Map<number, ShellControls>());

  const addSession = useCallback(() => {
    const id = nextId.current++;
    setSessions((current) => [...current, { id, exited: false }]);
    setActiveSession(id);
    openPanel("terminal");
  }, [openPanel]);

  const closeSession = (id: number) => {
    setSessions((current) => {
      const next = current.filter((session) => session.id !== id);
      if (id === activeSession) setActiveSession(next.at(-1)?.id ?? null);
      return next;
    });
  };

  const markExited = useCallback(
    (id: number) =>
      setSessions((current) =>
        current.map((session) =>
          session.id === id ? { ...session, exited: true } : session,
        ),
      ),
    [],
  );

  const runtimeClear = () => getSharedRuntime(projectId).clearOutput();

  return (
    <section
      aria-label="Panel"
      className="bg-background flex size-full flex-col border-t"
    >
      <header className="bg-sidebar flex h-8 shrink-0 items-center gap-2 pr-1 pl-1.5">
        <div role="tablist" aria-label="Panel views" className="flex gap-0.5">
          {TABS.map(({ id, label }) => {
            const selected = panelTab === id;
            const count = id === "problems" ? errors + warnings : 0;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => openPanel(id)}
                className={cn(
                  "focus-visible:outline-ring flex h-6 items-center gap-1.5 rounded-sm px-2 text-[12px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
                  selected
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                )}
              >
                {label}
                {count > 0 && (
                  <span className="bg-background text-muted-foreground rounded-full px-1.5 text-[10.5px] tabular-nums">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-0.5">
          {panelTab === "output" && (
            <>
              <AgentCommandIndicator projectId={projectId} />
              <FixIssueButton projectId={projectId} />
              <IconButton
                label="Clear output"
                className="size-6"
                onClick={runtimeClear}
              >
                <EraserIcon className="size-3.5 stroke-[1.5]" />
              </IconButton>
            </>
          )}
          {panelTab === "terminal" && (
            <>
              {sessions.length > 1 && (
                <div
                  role="tablist"
                  aria-label="Terminals"
                  className="flex min-w-0 gap-0.5 overflow-x-auto [scrollbar-width:none]"
                >
                  {sessions.map(({ id, exited }, index) => (
                    <span
                      key={id}
                      className={cn(
                        "group flex h-6 shrink-0 items-center rounded-sm pl-1.5 font-mono text-[11px]",
                        id === activeSession
                          ? "bg-muted text-foreground"
                          : "text-muted-foreground hover:bg-muted/60",
                      )}
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={id === activeSession}
                        onClick={() => setActiveSession(id)}
                        className="flex items-center gap-1 outline-none"
                      >
                        <SquareTerminalIcon className="size-3 stroke-[1.5]" />
                        jsh {index + 1}
                        {exited && (
                          <span className="text-faint-foreground">·exited</span>
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`Close terminal ${index + 1}`}
                        onClick={() => closeSession(id)}
                        className="hover:bg-background ml-0.5 flex size-5 items-center justify-center rounded-xs opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <XIcon className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <IconButton
                label="New terminal"
                className="size-6"
                onClick={addSession}
              >
                <PlusIcon className="size-3.5 stroke-[1.5]" />
              </IconButton>
              <IconButton
                label="Clear terminal"
                className="size-6"
                disabled={activeSession === null}
                onClick={() =>
                  activeSession !== null && controls.get(activeSession)?.clear()
                }
              >
                <EraserIcon className="size-3.5 stroke-[1.5]" />
              </IconButton>
              <IconButton
                label="Kill terminal"
                className="size-6"
                disabled={activeSession === null}
                onClick={() => {
                  if (activeSession === null) return;
                  controls.get(activeSession)?.kill();
                  closeSession(activeSession);
                }}
              >
                <TrashIcon className="size-3.5 stroke-[1.5]" />
              </IconButton>
            </>
          )}
          {panelTab === "problems" && (
            <span className="text-muted-foreground flex items-center gap-2 px-1 text-[11px] tabular-nums">
              <span className="flex items-center gap-1">
                <CircleAlertIcon className="size-3 stroke-[1.5]" />
                {errors}
              </span>
              <span className="flex items-center gap-1">
                <TriangleAlertIcon className="size-3 stroke-[1.5]" />
                {warnings}
              </span>
            </span>
          )}
          <span aria-hidden className="bg-border mx-1 h-4 w-px" />
          <IconButton
            label={panelMaximized ? "Restore panel size" : "Maximize panel"}
            className="size-6"
            aria-pressed={panelMaximized}
            onClick={() => setMaximized(!panelMaximized)}
          >
            {panelMaximized ? (
              <ChevronDownIcon className="size-3.5 stroke-[1.5]" />
            ) : (
              <ChevronUpIcon className="size-3.5 stroke-[1.5]" />
            )}
          </IconButton>
          <IconButton
            label="Close panel"
            shortcut={toggleShortcut}
            className="size-6"
            onClick={() => setShowPanel(false)}
          >
            <XIcon className="size-3.5 stroke-[1.5]" />
          </IconButton>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <Lazy active={panelTab === "terminal"}>
          <TerminalView
            projectId={projectId}
            active={panelTab === "terminal"}
            sessions={sessions}
            activeSession={activeSession}
            controls={controls}
            onExit={markExited}
            onNew={addSession}
          />
        </Lazy>
        <Lazy active={panelTab === "output"}>
          <OutputView projectId={projectId} />
        </Lazy>
        <Lazy active={panelTab === "problems"}>
          <SectionErrorBoundary label="problems" className="size-full py-4">
            <ProblemsView projectId={projectId} />
          </SectionErrorBoundary>
        </Lazy>
      </div>
    </section>
  );
};
