"use client";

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
import { useEditorBranch } from "@/features/branches/store/use-editor-branch";
import { DatabaseView } from "@/features/database/components/database-view";
import { askAgentToFix } from "@/features/editor/lib/agent-bridge";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import {
  ConsoleActions,
  ConsoleView,
} from "@/features/preview/components/console-view";
import {
  ChecksActions,
  ChecksView,
} from "@/features/preview/components/checks-view";
import { usePageCheckStore } from "@/features/preview/store/use-page-check-store";
import { useConsoleErrorCount } from "@/features/preview/store/use-console-store";
import { IsolationNotice } from "@/features/preview/components/isolation-notice";
import {
  OutputTabs,
  useOutputChoice,
} from "@/features/preview/components/output-tabs";
import { PreviewTerminal } from "@/features/preview/components/preview-terminal";
import {
  ShellTerminal,
  type ShellControls,
} from "@/features/preview/components/shell-terminal";
import {
  TerminalActions,
  type TerminalControls,
} from "@/features/preview/components/terminal-actions";
import { useBackgroundRuntime } from "@/features/preview/hooks/use-background-runtime";
import {
  useTerminalLinks,
  type TerminalLinks,
} from "@/features/preview/hooks/use-terminal-links";
import type { TerminalSource } from "@/features/preview/lib/output-log";
import { getSharedRuntime } from "@/features/preview/lib/shared-runtime";
import { usePreviewBranch } from "@/features/preview/store/use-preview-branch";
import { useIntelStore } from "@/features/intellisense/store/use-intel-store";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { useProjectPaths } from "@/features/workbench/hooks/use-project-paths";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import {
  isDesktopViewport,
  openFileAt,
  showMainView,
} from "@/features/workbench/lib/workspace";
import { useReturnFocus } from "@/hooks/use-return-focus";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { IconButton } from "../workspace/icon-button";
import { handleTablistKeyDown } from "@/lib/tablist";
import { DESKTOP_QUERY } from "../workspace/use-is-desktop";
import {
  useWorkspaceStore,
  type PanelTab,
} from "../workspace/use-workspace-store";
import { closeTerminal, type Session, type Terminals } from "./terminals";
import { useProblemCounts, useProblems, type Problem } from "./problems";

const tabId = (tab: PanelTab) => `panel-tab-${tab}`;
const panelId = (tab: PanelTab) => `panel-view-${tab}`;

const TABS: { id: PanelTab; label: string }[] = [
  { id: "terminal", label: "Terminal" },
  { id: "output", label: "Output" },
  { id: "console", label: "Console" },
  { id: "problems", label: "Problems" },
  { id: "checks", label: "Checks" },
  { id: "database", label: "Database" },
];

/** The container for the panel's shells, booted once one is wanted. */
const useShellRuntime = (projectId: Id<"projects">) => {
  const { runtime, isolated } = useBackgroundRuntime(projectId, true);
  const { status } = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );
  // Shells attach once the runtime started booting, so they share its container.
  return { isolated, ready: isolated && status !== "idle" };
};

/** The links of main's or a branch's terminal, as the Editor opens them. */
const useEditorLinks = (projectId: Id<"projects">, branchId: string | null) => {
  const { branches, show } = usePreviewBranch(projectId);
  const openBranch = (id: string) => branches.find(({ _id }) => _id === id);
  return useTerminalLinks({
    projectId,
    runtime: getSharedRuntime(projectId),
    branchId,
    canPreview: (id) => id === null || openBranch(id) !== undefined,
    onPreview: (id) => {
      show(id === null ? null : (openBranch(id)?._id ?? null));
      showMainView(isDesktopViewport(), "preview");
    },
  });
};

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
  const { isolated, ready } = useShellRuntime(projectId);
  const links = useEditorLinks(projectId, null);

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
            getEnv={getSharedRuntime(projectId).getEnv}
            links={links}
          />
        </div>
      ))}
    </div>
  );
};

const OutputView = ({
  projectId,
  source,
  links,
  onControls,
}: {
  projectId: Id<"projects">;
  source: TerminalSource;
  links: TerminalLinks;
  onControls: (controls: TerminalControls | null) => void;
}) => {
  const runtime = getSharedRuntime(projectId);
  const { status } = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );
  return (
    <div className="relative flex size-full flex-col">
      <PreviewTerminal source={source} links={links} onControls={onControls} />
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
  const problems = useProblems();
  const typesPending = useIntelStore(
    (store) => store.session !== null && !store.packagesLoaded,
  );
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
        {typesPending
          ? "No problems found. Start the preview or a terminal to check your code against its packages' types too."
          : "No problems in the open files or the dev server's output."}
      </EmptyState>
    );
  }

  const open = (problem: Problem) => {
    const fileId = byPath.get(problem.path);
    if (!fileId) return;
    openFileAt(projectId, fileId, {
      isDesktop: window.matchMedia(DESKTOP_QUERY).matches,
      // Problems count columns from 1, the editor from 0.
      target: { line: problem.line, column: problem.column - 1 },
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
            {items.map((problem) => (
              <li
                key={`${problem.line}:${problem.column}:${problem.source ?? ""}:${problem.message}`}
              >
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

const FixIssueButton = ({
  projectId,
  compact,
}: {
  projectId: Id<"projects">;
  /** Only the icon while the panel is narrow, to leave room for branch tabs. */
  compact: boolean;
}) => {
  const aiFeatures = useAiFeatures();
  const runtime = getSharedRuntime(projectId);
  const { issue } = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );
  if (!issue || !aiFeatures) return null;
  return (
    <Button
      variant="outline"
      size="xs"
      title="Fix with agent"
      onClick={() => askAgentToFix(issue)}
    >
      <WrenchIcon strokeWidth={1.5} />
      <span className={cn(compact && "@max-3xl/panel:sr-only")}>
        Fix with agent
      </span>
    </Button>
  );
};

/** Keeps a tab's view mounted after its first activation (shells keep running). */
const Lazy = ({
  tab,
  active,
  children,
}: {
  tab: PanelTab;
  active: boolean;
  children: ReactNode;
}) => {
  const [mounted, setMounted] = useState(active);
  if (active && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <div
      id={panelId(tab)}
      role="tabpanel"
      aria-labelledby={tabId(tab)}
      inert={!active}
      className={cn("absolute inset-0", !active && "invisible")}
    >
      {children}
    </div>
  );
};

/** VS Code style bottom panel: Terminal · Output · Console · Problems · Checks · Database (⌘J). */
export const BottomPanel = ({ projectId }: { projectId: Id<"projects"> }) => {
  const {
    panelTab: chosenTab,
    panelMaximized,
    openPanel,
    setShowPanel,
    setMaximized,
  } = useWorkspaceStore(
    useShallow((store) => ({
      panelTab: store.panelTab,
      panelMaximized: store.panelMaximized,
      openPanel: store.openPanel,
      setShowPanel: store.setShowPanel,
      setMaximized: store.setPanelMaximized,
    })),
  );
  // The database is the owner's; the tab may still be chosen from their own.
  const { isOwner } = useProjectAccess(projectId);
  const panelTab =
    chosenTab === "database" && !isOwner ? "terminal" : chosenTab;
  const { errors, warnings } = useProblemCounts();
  const consoleErrors = useConsoleErrorCount();
  const pageIssues = usePageCheckStore((store) => store.issues.length);
  const toggleShortcut = useShortcutText("view.togglePanel");

  const panelRef = useReturnFocus<HTMLElement>(".cm-content");

  const nextId = useRef(2);
  // One state object, so closing a tab picks its successor from the same
  // snapshot the list changes in (no setState inside another updater).
  const [{ sessions, activeSession }, setTerminals] = useState<Terminals>({
    sessions: [{ id: 1, exited: false }],
    activeSession: 1,
  });
  const [controls] = useState(() => new Map<number, ShellControls>());

  const setActiveSession = useCallback(
    (id: number) =>
      setTerminals((current) => ({ ...current, activeSession: id })),
    [],
  );

  const addSession = useCallback(() => {
    const id = nextId.current++;
    setTerminals((current) => ({
      sessions: [...current.sessions, { id, exited: false }],
      activeSession: id,
    }));
    openPanel("terminal");
  }, [openPanel]);

  const closeSession = useCallback(
    (id: number) => setTerminals((current) => closeTerminal(current, id)),
    [],
  );

  const markExited = useCallback(
    (id: number) =>
      setTerminals((current) => ({
        ...current,
        sessions: current.sessions.map((session) =>
          session.id === id ? { ...session, exited: true } : session,
        ),
      })),
    [],
  );

  const runtime = getSharedRuntime(projectId);
  const runtimeState = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );
  const output = useOutputChoice(
    runtime,
    runtimeState,
    useEditorBranch(projectId),
  );
  const outputSource = output.source ?? runtime.output;
  const outputLinks = useEditorLinks(projectId, output.branchId);
  const outputControls = useRef<TerminalControls | null>(null);
  const setOutputControls = useCallback((next: TerminalControls | null) => {
    outputControls.current = next;
  }, []);

  // A narrow panel scrolls its tabs; keep the chosen one in sight.
  useEffect(() => {
    document
      .getElementById(tabId(panelTab))
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [panelTab, isOwner]);

  return (
    <section
      ref={panelRef}
      aria-label="Panel"
      className="bg-background @container/panel flex size-full flex-col border-t"
    >
      <header className="bg-sidebar flex h-8 shrink-0 items-center gap-2 pr-1 pl-1.5">
        <div
          role="tablist"
          aria-label="Panel views"
          onKeyDown={handleTablistKeyDown}
          className="flex min-w-0 gap-0.5 overflow-x-auto [scrollbar-width:none]"
        >
          {TABS.filter(({ id }) => id !== "database" || isOwner).map(
            ({ id, label }) => {
              const selected = panelTab === id;
              let count = 0;
              if (id === "problems") count = errors + warnings;
              if (id === "console") count = consoleErrors;
              if (id === "checks") count = pageIssues;
              return (
                <button
                  key={id}
                  id={tabId(id)}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={panelId(id)}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => openPanel(id)}
                  className={cn(
                    "focus-visible:outline-ring flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2 text-[12px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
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
            },
          )}
        </div>

        <div className="ml-auto flex max-w-1/2 shrink-0 items-center justify-end gap-0.5 @max-lg/panel:max-w-3/5">
          {panelTab === "output" && (
            <>
              {runtimeState.branchOutputs.length > 0 ? (
                <OutputTabs
                  state={runtimeState}
                  selected={output.selected}
                  onSelect={output.select}
                />
              ) : (
                <AgentCommandIndicator projectId={projectId} />
              )}
              <FixIssueButton
                projectId={projectId}
                compact={runtimeState.branchOutputs.length > 0}
              />
              <TerminalActions
                getControls={() => outputControls.current}
                className="size-6"
                disabled={runtimeState.status === "idle"}
              />
              <IconButton
                label="Clear output"
                className="size-6"
                onClick={outputSource.clearOutput}
              >
                <EraserIcon className="size-3.5 stroke-[1.5]" />
              </IconButton>
            </>
          )}
          {panelTab === "console" && <ConsoleActions />}
          {panelTab === "checks" && <ChecksActions />}
          {panelTab === "terminal" && (
            <>
              {sessions.length > 1 && (
                <div
                  role="tablist"
                  aria-label="Terminals"
                  onKeyDown={handleTablistKeyDown}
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
                        tabIndex={id === activeSession ? 0 : -1}
                        onClick={() => setActiveSession(id)}
                        className="focus-visible:outline-ring flex items-center gap-1 rounded-xs outline-none focus-visible:outline-2"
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
              <TerminalActions
                getControls={() =>
                  activeSession === null ? null : controls.get(activeSession)
                }
                className="size-6"
                disabled={activeSession === null}
              />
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
        <Lazy tab="terminal" active={panelTab === "terminal"}>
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
        <Lazy tab="output" active={panelTab === "output"}>
          <OutputView
            projectId={projectId}
            source={outputSource}
            links={outputLinks}
            onControls={setOutputControls}
          />
        </Lazy>
        <Lazy tab="console" active={panelTab === "console"}>
          <ConsoleView />
        </Lazy>
        <Lazy tab="checks" active={panelTab === "checks"}>
          <ChecksView projectId={projectId} />
        </Lazy>
        <Lazy tab="problems" active={panelTab === "problems"}>
          <SectionErrorBoundary label="problems" className="size-full py-4">
            <ProblemsView projectId={projectId} />
          </SectionErrorBoundary>
        </Lazy>
        {isOwner && (
          <Lazy tab="database" active={panelTab === "database"}>
            <SectionErrorBoundary label="database" className="size-full py-4">
              <DatabaseView projectId={projectId} />
            </SectionErrorBoundary>
          </Lazy>
        )}
      </div>
    </section>
  );
};
