"use client";

import { Allotment, LayoutPriority } from "allotment";
import {
  BotIcon,
  CodeIcon,
  CommandIcon,
  ExpandIcon,
  FileSearchIcon,
  FolderTreeIcon,
  GitBranchIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  PlayIcon,
  ShrinkIcon,
  type LucideIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";

import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ConversationSidebar } from "@/features/conversations/components/conversation-sidebar";
import { EditorPane } from "@/features/editor/components/editor-pane";
import { useEditor } from "@/features/editor/hooks/use-editor";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { useCommandRunner } from "@/features/preview/hooks/use-command-runner";
import { getAction } from "@/features/workbench/actions";
import { ActivityBar } from "@/features/workbench/components/activity-bar";
import { Workbench } from "@/features/workbench/components/workbench";
import { WorkbenchSidebar } from "@/features/workbench/components/workbench-sidebar";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { IconButton } from "./workspace/icon-button";
import { MainViewSwitch } from "./workspace/main-view-switch";
import { handleTablistKeyDown } from "@/lib/tablist";
import { useIsDesktop } from "./workspace/use-is-desktop";
import { useAskAgentReveal } from "./workspace/use-workspace-shortcuts";
import {
  useWorkspaceStore,
  type MobilePane,
} from "./workspace/use-workspace-store";

import "allotment/dist/style.css";

interface ProjectIdViewProps {
  projectId: Id<"projects">;
}

const BottomPanel = dynamic(
  () => import("./panel/bottom-panel").then((module) => module.BottomPanel),
  { ssr: false },
);

/** Keeps the Problems count current; loads with the WebContainer runtime. */
const CodeIntelligence = dynamic(
  () =>
    import("@/features/intellisense/components/code-intelligence").then(
      (module) => module.CodeIntelligence,
    ),
  { ssr: false },
);

/** The same for CSS and Tailwind classes. */
const StyleIntelligence = dynamic(
  () =>
    import("@/features/styles/components/style-intelligence").then(
      (module) => module.StyleIntelligence,
    ),
  { ssr: false },
);

const ProblemsTracker = dynamic(
  () =>
    import("./panel/problems-tracker").then((module) => module.ProblemsTracker),
  { ssr: false },
);

const PreviewView = dynamic(
  () => import("./preview-view").then((module) => module.PreviewView),
  {
    ssr: false,
    loading: () => (
      <div className="flex size-full items-center justify-center">
        <Spinner className="text-muted-foreground" />
      </div>
    ),
  },
);

/**
 * The preview (WebContainer runtime, terminal) is loaded the first time it is
 * shown, then stays mounted so the container keeps running while hidden.
 */
const DeferredPreview = ({
  projectId,
  active,
  trailing,
}: {
  projectId: Id<"projects">;
  active: boolean;
  trailing?: ReactNode;
}) => {
  const [activated, setActivated] = useState(active);
  if (active && !activated) {
    setActivated(true);
  }
  return activated ? (
    <PreviewView projectId={projectId} active={active} trailing={trailing} />
  ) : null;
};

/**
 * Runs the agent's commands from this tab, booting the container in the
 * background on the first one even if the Preview was never opened.
 */
const CommandRunner = ({ projectId }: { projectId: Id<"projects"> }) => {
  useCommandRunner(projectId);
  return null;
};

/** Keeps a pane mounted (editor state, running preview) while it is hidden. */
const Layer = ({
  id,
  labelledBy,
  active,
  children,
}: {
  id?: string;
  /** The tab that controls this pane. */
  labelledBy?: string;
  active: boolean;
  children: ReactNode;
}) => (
  <div
    id={id}
    role={id ? "tabpanel" : undefined}
    aria-labelledby={labelledBy}
    inert={!active}
    className={cn("absolute inset-0", !active && "invisible")}
  >
    {children}
  </div>
);

const WorkspaceSkeleton = () => (
  <div
    className="flex size-full"
    aria-busy="true"
    aria-label="Loading workspace"
  >
    <div className="bg-sidebar hidden w-11 border-r md:block" />
    <div className="bg-sidebar hidden w-60 flex-col gap-2 border-r p-3 md:flex">
      {[60, 75, 50, 66, 40].map((width, index) => (
        <Skeleton key={index} className="h-3" style={{ width: `${width}%` }} />
      ))}
    </div>
    <div className="flex-1" />
    <div className="bg-sidebar hidden w-80 flex-col gap-3 border-l p-4 md:flex">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-16 w-full" />
    </div>
  </div>
);

/** Tooltip text for a registry action's key, e.g. "⌘B" / "Ctrl+B". */
const useShortcutLabel = (id: Parameters<typeof getAction>[0]) =>
  useShortcutText(id);

/**
 * Code / Preview switch plus the zen and agent toggles. They sit at the right
 * end of the tab bar (Code) or the preview toolbar, not in a row of their own.
 */
const WorkspaceControls = () => {
  const aiFeatures = useAiFeatures();
  const zenShortcut = useShortcutLabel("view.zen");
  const agentShortcut = useShortcutLabel("view.toggleAgent");
  const { showAgent, zen, setShowAgent, setZen, setMainView } =
    useWorkspaceStore(
      useShallow((store) => ({
        showAgent: store.showAgent,
        zen: store.zen,
        setShowAgent: store.setShowAgent,
        setZen: store.setZen,
        setMainView: store.setMainView,
      })),
    );

  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <MainViewSwitch />
      <div className="flex items-center gap-0.5 pl-1">
        <IconButton
          label={zen ? "Exit zen mode" : "Zen mode"}
          shortcut={zenShortcut}
          aria-pressed={zen}
          onClick={() => {
            if (!zen) setMainView("code");
            setZen(!zen);
          }}
        >
          {zen ? <ShrinkIcon /> : <ExpandIcon />}
        </IconButton>
        {!zen && aiFeatures && (
          <IconButton
            label={showAgent ? "Hide agent" : "Show agent"}
            shortcut={agentShortcut}
            aria-pressed={showAgent}
            onClick={() => setShowAgent(!showAgent)}
          >
            {showAgent ? <PanelRightCloseIcon /> : <PanelRightOpenIcon />}
          </IconButton>
        )}
      </div>
    </div>
  );
};

/**
 * Activity bar · sidebar · editor/preview · agent. Zen mode hides everything
 * but the editor without touching the remembered panel sizes.
 */
const DesktopWorkspace = ({ projectId }: ProjectIdViewProps) => {
  const aiFeatures = useAiFeatures();
  const {
    showAgent,
    showFiles,
    agentSize,
    filesSize,
    mainView,
    zen,
    showPanel,
    panelSize,
    panelMaximized,
    setShowAgent,
    setShowFiles,
    setPaneSizes,
    setShowPanel,
    setPanelSize,
  } = useWorkspaceStore(
    useShallow((store) => ({
      showAgent: store.showAgent,
      showFiles: store.showFiles,
      agentSize: store.agentSize,
      filesSize: store.filesSize,
      mainView: store.mainView,
      zen: store.zen,
      showPanel: store.showPanel,
      panelSize: store.panelSize,
      panelMaximized: store.panelMaximized,
      setShowAgent: store.setShowAgent,
      setShowFiles: store.setShowFiles,
      setPaneSizes: store.setPaneSizes,
      setShowPanel: store.setShowPanel,
      setPanelSize: store.setPanelSize,
    })),
  );

  // Between md and ~900px the 44px activity bar, sidebar (200), editor and
  // agent (280) minimums would add up past the window and push the agent
  // off screen, so the editor's floor drops there.
  const roomy = useMediaQuery("(min-width: 960px)", true);

  return (
    <div className="flex size-full">
      {!zen && <ActivityBar projectId={projectId} />}
      <div className="min-w-0 flex-1">
        <Allotment
          proportionalLayout={false}
          onChange={([files, , agent]) =>
            setPaneSizes({
              ...(showFiles && !zen && files > 0 ? { filesSize: files } : {}),
              ...(showAgent && aiFeatures && !zen && agent > 0
                ? { agentSize: agent }
                : {}),
            })
          }
          onVisibleChange={(index, visible) => {
            if (zen) return;
            if (index === 0) setShowFiles(visible);
            // With AI off the agent pane is hidden, not closed by the user.
            if (index === 2 && aiFeatures) setShowAgent(visible);
          }}
        >
          <Allotment.Pane
            visible={showFiles && !zen}
            snap
            minSize={200}
            maxSize={520}
            preferredSize={filesSize}
          >
            <aside aria-label="Sidebar" className="size-full">
              <WorkbenchSidebar projectId={projectId} isDesktop />
            </aside>
          </Allotment.Pane>
          {/* Space freed by a closing side panel goes to the editor. */}
          <Allotment.Pane
            minSize={roomy ? 360 : 240}
            priority={LayoutPriority.High}
          >
            <div className="flex size-full flex-col">
              <div className="min-h-0 flex-1">
                <Allotment
                  vertical
                  proportionalLayout={false}
                  onChange={([, panel]) => {
                    if (showPanel && !panelMaximized && panel && panel > 0)
                      setPanelSize(panel);
                  }}
                  onVisibleChange={(index, visible) => {
                    if (index === 1 && !visible) setShowPanel(false);
                  }}
                >
                  <Allotment.Pane
                    minSize={120}
                    visible={!(showPanel && panelMaximized && !zen)}
                  >
                    <div className="@container/main relative size-full">
                      <Layer
                        id="workspace-code"
                        labelledBy="workspace-tab-code"
                        active={mainView === "code"}
                      >
                        <EditorPane
                          projectId={projectId}
                          trailing={<WorkspaceControls />}
                        />
                      </Layer>
                      <Layer
                        id="workspace-preview"
                        labelledBy="workspace-tab-preview"
                        active={mainView === "preview"}
                      >
                        <DeferredPreview
                          projectId={projectId}
                          active={mainView === "preview"}
                          trailing={<WorkspaceControls />}
                        />
                      </Layer>
                    </div>
                  </Allotment.Pane>
                  <Allotment.Pane
                    visible={showPanel && !zen}
                    snap
                    minSize={120}
                    preferredSize={panelSize}
                  >
                    {showPanel && (
                      <BottomPanel key={projectId} projectId={projectId} />
                    )}
                  </Allotment.Pane>
                </Allotment>
              </div>
            </div>
          </Allotment.Pane>
          <Allotment.Pane
            visible={showAgent && aiFeatures && !zen}
            snap
            minSize={280}
            maxSize={640}
            preferredSize={agentSize}
          >
            {aiFeatures && (
              <aside
                aria-label="Agent"
                className="bg-sidebar size-full border-l"
              >
                <ConversationSidebar projectId={projectId} />
              </aside>
            )}
          </Allotment.Pane>
        </Allotment>
      </div>
    </div>
  );
};

const MOBILE_PANES: { value: MobilePane; label: string; icon: LucideIcon }[] = [
  { value: "files", label: "Files", icon: FolderTreeIcon },
  { value: "code", label: "Code", icon: CodeIcon },
  { value: "preview", label: "Preview", icon: PlayIcon },
  { value: "agent", label: "Agent", icon: BotIcon },
];

const MobileWorkspace = ({ projectId }: ProjectIdViewProps) => {
  const aiFeatures = useAiFeatures();
  const savedPane = useWorkspaceStore((store) => store.mobilePane);
  // With AI off there is no Agent pane: show the code in its place.
  const mobilePane = !aiFeatures && savedPane === "agent" ? "code" : savedPane;
  const panes = aiFeatures
    ? MOBILE_PANES
    : MOBILE_PANES.filter(({ value }) => value !== "agent");
  const showPanel = useWorkspaceStore((store) => store.showPanel);
  const panelMaximized = useWorkspaceStore((store) => store.panelMaximized);
  const setMobilePane = useWorkspaceStore((store) => store.setMobilePane);
  const openOverlay = useWorkbenchStore((store) => store.openOverlay);
  const { activeTabId } = useEditor(projectId);

  useEffect(() => {
    if (activeTabId) useWorkspaceStore.getState().setMobilePane("code");
  }, [activeTabId]);

  return (
    <div className="flex size-full flex-col">
      <div className="relative min-h-0 flex-1">
        <Layer
          id="mobile-files"
          labelledBy="mobile-tab-files"
          active={mobilePane === "files"}
        >
          <div className="flex size-full flex-col">
            <div className="min-h-0 flex-1">
              <WorkbenchSidebar projectId={projectId} isDesktop={false} />
            </div>
            <div className="bg-sidebar flex h-10 shrink-0 items-center gap-1 border-t px-2">
              <IconButton
                label="Go to file"
                className="size-10"
                onClick={() => openOverlay("quickOpen")}
              >
                <FileSearchIcon />
              </IconButton>
              <IconButton
                label="All commands"
                className="size-10"
                onClick={() => openOverlay("commandPalette")}
              >
                <CommandIcon />
              </IconButton>
              <IconButton
                label="Source control"
                className="ml-auto size-10"
                onClick={() =>
                  useWorkbenchStore.getState().setSidebarView("sourceControl")
                }
              >
                <GitBranchIcon />
              </IconButton>
            </div>
          </div>
        </Layer>
        <Layer
          id="mobile-code"
          labelledBy="mobile-tab-code"
          active={mobilePane === "code"}
        >
          <EditorPane projectId={projectId} />
        </Layer>
        <Layer
          id="mobile-preview"
          labelledBy="mobile-tab-preview"
          active={mobilePane === "preview"}
        >
          <div className="flex size-full flex-col">
            <div className="min-h-0 flex-1">
              <DeferredPreview
                projectId={projectId}
                active={mobilePane === "preview"}
              />
            </div>
            {showPanel && (
              <div
                className={cn(
                  "shrink-0",
                  panelMaximized ? "h-full" : "h-[45%]",
                )}
              >
                <BottomPanel key={projectId} projectId={projectId} />
              </div>
            )}
          </div>
        </Layer>
        {aiFeatures && (
          <Layer
            id="mobile-agent"
            labelledBy="mobile-tab-agent"
            active={mobilePane === "agent"}
          >
            <ConversationSidebar projectId={projectId} />
          </Layer>
        )}
      </div>
      <nav
        role="tablist"
        aria-label="Workspace panes"
        onKeyDown={handleTablistKeyDown}
        className={cn(
          "bg-sidebar grid h-12 shrink-0 gap-1 border-t p-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]",
          aiFeatures ? "grid-cols-4" : "grid-cols-3",
        )}
      >
        {panes.map(({ value, label, icon: Icon }) => {
          const isActive = mobilePane === value;
          return (
            <button
              key={value}
              type="button"
              id={`mobile-tab-${value}`}
              role="tab"
              aria-selected={isActive}
              aria-controls={`mobile-${value}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setMobilePane(value)}
              className={cn(
                "text-muted-foreground flex h-10 flex-col items-center justify-center gap-0.5 rounded-sm text-[11px] font-medium outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
                isActive && "bg-muted text-foreground",
              )}
            >
              <Icon
                className={cn(
                  "size-4",
                  isActive && value === "agent" && "text-ai",
                )}
              />
              {label}
            </button>
          );
        })}
      </nav>
    </div>
  );
};

/** The IDE: activity bar · sidebar · editor/preview · agent on desktop, one pane at a time on mobile. */
export const ProjectIdView = ({ projectId }: ProjectIdViewProps) => {
  const isDesktop = useIsDesktop();
  const hydrated = useWorkspaceStore((store) => store.hydrated);
  const aiFeatures = useAiFeatures();

  useAskAgentReveal(isDesktop ?? true, aiFeatures);

  if (isDesktop === null || !hydrated) return <WorkspaceSkeleton />;

  return (
    <>
      <CommandRunner key={projectId} projectId={projectId} />
      <ProblemsTracker key={`problems-${projectId}`} projectId={projectId} />
      <CodeIntelligence key={`intel-${projectId}`} projectId={projectId} />
      <StyleIntelligence key={`styles-${projectId}`} projectId={projectId} />
      <Workbench projectId={projectId} isDesktop={isDesktop} />
      {isDesktop ? (
        <DesktopWorkspace projectId={projectId} />
      ) : (
        <MobileWorkspace projectId={projectId} />
      )}
    </>
  );
};
