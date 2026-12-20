"use client";

import { Allotment } from "allotment";
import {
  BotIcon,
  CodeIcon,
  CommandIcon,
  FileSearchIcon,
  FolderTreeIcon,
  PanelLeftIcon,
  PlayIcon,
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
import { getAction } from "@/features/workbench/actions";
import { Workbench } from "@/features/workbench/components/workbench";
import { WorkbenchSidebar } from "@/features/workbench/components/workbench-sidebar";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";
import { formatKeybinding } from "@/features/workbench/keybindings";
import { useModifierKey } from "@/hooks/use-modifier-key";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { ExportPopover } from "./export-popover";
import { IconButton } from "./workspace/icon-button";
import { MainViewSwitch } from "./workspace/main-view-switch";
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
}: {
  projectId: Id<"projects">;
  active: boolean;
}) => {
  const [activated, setActivated] = useState(active);
  if (active && !activated) {
    setActivated(true);
  }
  return activated ? (
    <PreviewView projectId={projectId} active={active} />
  ) : null;
};

/** Keeps a pane mounted (editor state, running preview) while it is hidden. */
const Layer = ({
  id,
  active,
  children,
}: {
  id?: string;
  active: boolean;
  children: ReactNode;
}) => (
  <div
    id={id}
    role={id ? "tabpanel" : undefined}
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
    <div className="bg-sidebar hidden w-80 flex-col gap-3 border-r p-4 md:flex">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-16 w-full" />
    </div>
    <div className="bg-sidebar hidden w-60 flex-col gap-2 border-r p-3 md:flex">
      {[60, 75, 50, 66, 40].map((width, index) => (
        <Skeleton key={index} className="h-3" style={{ width: `${width}%` }} />
      ))}
    </div>
    <div className="flex-1" />
  </div>
);

/** Tooltip text for a registry action's key, e.g. "⌘B" / "Ctrl+B". */
const useShortcutLabel = (id: Parameters<typeof getAction>[0]) => {
  const apple = useModifierKey() === "⌘";
  const { keybinding } = getAction(id);
  return keybinding && formatKeybinding(keybinding, apple);
};

const DesktopWorkspace = ({ projectId }: ProjectIdViewProps) => {
  const toggleAgentShortcut = useShortcutLabel("view.toggleAgent");
  const toggleFilesShortcut = useShortcutLabel("view.toggleFiles");
  const {
    showAgent,
    showFiles,
    agentSize,
    filesSize,
    mainView,
    setShowAgent,
    setShowFiles,
    setPaneSizes,
  } = useWorkspaceStore(
    useShallow((store) => ({
      showAgent: store.showAgent,
      showFiles: store.showFiles,
      agentSize: store.agentSize,
      filesSize: store.filesSize,
      mainView: store.mainView,
      setShowAgent: store.setShowAgent,
      setShowFiles: store.setShowFiles,
      setPaneSizes: store.setPaneSizes,
    })),
  );

  return (
    <Allotment
      proportionalLayout={false}
      onChange={([agent, files]) =>
        setPaneSizes({
          ...(showAgent && agent > 0 ? { agentSize: agent } : {}),
          ...(showFiles && files > 0 ? { filesSize: files } : {}),
        })
      }
      onVisibleChange={(index, visible) => {
        if (index === 0) setShowAgent(visible);
        if (index === 1) setShowFiles(visible);
      }}
    >
      <Allotment.Pane
        visible={showAgent}
        snap
        minSize={280}
        maxSize={640}
        preferredSize={agentSize}
      >
        <aside aria-label="Agent" className="bg-sidebar size-full">
          <ConversationSidebar projectId={projectId} />
        </aside>
      </Allotment.Pane>
      <Allotment.Pane
        visible={showFiles}
        snap
        minSize={220}
        maxSize={520}
        preferredSize={filesSize}
      >
        <WorkbenchSidebar projectId={projectId} isDesktop />
      </Allotment.Pane>
      <Allotment.Pane minSize={360}>
        <div className="flex size-full flex-col">
          <div className="bg-sidebar flex h-9 shrink-0 items-stretch border-b pr-2 pl-1">
            <div className="flex items-center gap-0.5 pr-1">
              <IconButton
                label={showAgent ? "Hide agent" : "Show agent"}
                shortcut={toggleAgentShortcut}
                aria-pressed={showAgent}
                onClick={() => setShowAgent(!showAgent)}
              >
                <BotIcon />
              </IconButton>
              <IconButton
                label={showFiles ? "Hide files" : "Show files"}
                shortcut={toggleFilesShortcut}
                aria-pressed={showFiles}
                onClick={() => setShowFiles(!showFiles)}
              >
                <PanelLeftIcon />
              </IconButton>
            </div>
            <MainViewSwitch />
            <div className="ml-auto flex items-center">
              <ExportPopover projectId={projectId} />
            </div>
          </div>
          <div className="relative min-h-0 flex-1">
            <Layer id="workspace-code" active={mainView === "code"}>
              <EditorPane projectId={projectId} />
            </Layer>
            <Layer id="workspace-preview" active={mainView === "preview"}>
              <DeferredPreview
                projectId={projectId}
                active={mainView === "preview"}
              />
            </Layer>
          </div>
        </div>
      </Allotment.Pane>
    </Allotment>
  );
};

const MOBILE_PANES: { value: MobilePane; label: string; icon: LucideIcon }[] = [
  { value: "files", label: "Files", icon: FolderTreeIcon },
  { value: "code", label: "Code", icon: CodeIcon },
  { value: "preview", label: "Preview", icon: PlayIcon },
  { value: "agent", label: "Agent", icon: BotIcon },
];

const MobileWorkspace = ({ projectId }: ProjectIdViewProps) => {
  const mobilePane = useWorkspaceStore((store) => store.mobilePane);
  const setMobilePane = useWorkspaceStore((store) => store.setMobilePane);
  const openOverlay = useWorkbenchStore((store) => store.openOverlay);
  const { activeTabId } = useEditor(projectId);

  useEffect(() => {
    if (activeTabId) useWorkspaceStore.getState().setMobilePane("code");
  }, [activeTabId]);

  return (
    <div className="flex size-full flex-col">
      <div className="relative min-h-0 flex-1">
        <Layer id="mobile-files" active={mobilePane === "files"}>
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
              <div className="ml-auto">
                <ExportPopover projectId={projectId} />
              </div>
            </div>
          </div>
        </Layer>
        <Layer id="mobile-code" active={mobilePane === "code"}>
          <EditorPane projectId={projectId} />
        </Layer>
        <Layer id="mobile-preview" active={mobilePane === "preview"}>
          <DeferredPreview
            projectId={projectId}
            active={mobilePane === "preview"}
          />
        </Layer>
        <Layer id="mobile-agent" active={mobilePane === "agent"}>
          <ConversationSidebar projectId={projectId} />
        </Layer>
      </div>
      <nav
        role="tablist"
        aria-label="Workspace panes"
        className="bg-sidebar grid h-12 shrink-0 grid-cols-4 gap-1 border-t p-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]"
      >
        {MOBILE_PANES.map(({ value, label, icon: Icon }) => {
          const isActive = mobilePane === value;
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`mobile-${value}`}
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

/** The IDE: agent · files · editor/preview on desktop, one pane at a time on mobile. */
export const ProjectIdView = ({ projectId }: ProjectIdViewProps) => {
  const isDesktop = useIsDesktop();
  const hydrated = useWorkspaceStore((store) => store.hydrated);

  useAskAgentReveal(isDesktop ?? true);

  if (isDesktop === null || !hydrated) return <WorkspaceSkeleton />;

  return (
    <>
      <Workbench projectId={projectId} isDesktop={isDesktop} />
      {isDesktop ? (
        <DesktopWorkspace projectId={projectId} />
      ) : (
        <MobileWorkspace projectId={projectId} />
      )}
    </>
  );
};
