import { toast } from "sonner";

import {
  clearBookmarks,
  goToBookmark,
  hasBookmarks,
} from "@/features/bookmarks/lib/navigate";
import {
  branchFileKey,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import { focusAgent, requestStopRun } from "@/features/editor/lib/agent-bridge";
import {
  withoutAiWhenOff,
  type MaybeAi,
} from "@/features/editor/lib/ai-features";
import { moveActiveTab } from "@/features/editor/lib/move-tab";
import {
  getActiveEditorView,
  editColorInEditor,
  revealInEditor,
  runEditorCommand,
  selectAllInEditor,
  transformInEditor,
} from "@/features/editor/lib/editor-bridge";
import {
  isLineTransform,
  type TextTransform,
} from "@/features/editor/lib/text-transforms";
import {
  aiFeaturesOn,
  setAiFeatures,
  useEditorPreferences,
} from "@/features/editor/store/use-editor-preferences";
import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { canStepPlace } from "@/features/editor/store/use-place-history";
import {
  canNavigateCode,
  canRefactorCode,
  findReferences,
  goToDefinition,
  peekDefinition,
  peekReferences,
} from "@/features/intellisense/lib/navigation";
import {
  addMissingImports,
  organizeImports,
  showQuickFixes,
  startRename,
} from "@/features/intellisense/lib/refactor";
import {
  hasFileView,
  useFileViewStore,
} from "@/features/file-view/store/use-file-view";
import type { Keybinding } from "@/features/keybindings/core";
import { revealAgent } from "@/features/projects/components/workspace/use-workspace-shortcuts";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";
import { useProjectCheckStore } from "@/features/intellisense/store/use-project-check";
import { requestPullPicker } from "@/features/pull-review/store/use-pull-picker";
import {
  openThemePicker,
  toggleColorScheme,
  useAppearance,
} from "@/features/settings/store/use-appearance";
import { openDeployDialog } from "@/features/deploy/store/use-deploy-dialog";
import { openDatabaseDialog } from "@/features/database/store/use-database-dialog";
import { openEnvDialog } from "@/features/env/store/use-env-dialog";
import { openPackagesDialog } from "@/features/packages/store/use-packages-dialog";
import { openSchedulesDialog } from "@/features/schedules/store/use-schedules-dialog";
import {
  findFolderSyncEngine,
  useFolderSyncStore,
} from "@/features/folder-sync/lib/engine";
import { openPeopleDialog } from "@/features/members/store/use-people-dialog";
import { openSettings } from "@/features/settings/store/use-settings-dialog";

import { useTestStore } from "@/features/test-runner/store/use-test-store";

import type { Id } from "../../../convex/_generated/dataModel";
import type { ProjectRole } from "../../../convex/lib/guards";
import {
  goToPlace,
  revealInExplorer,
  showMainView,
  showSidebar,
} from "./lib/workspace";
import {
  useWorkbenchStore,
  type SidebarView,
} from "./store/use-workbench-store";

/** What an action may touch beyond the global stores. */
export interface ActionContext {
  projectId: Id<"projects">;
  isDesktop: boolean;
  /** What the user is in this project; null while it loads. */
  role: ProjectRole | null;
  /** They own it and it is connected to GitHub. */
  canReviewPulls: boolean;
  navigate: (href: string) => void;
  /** Writes unsaved edits, formatting the open file first when that's on. */
  saveAll: () => Promise<unknown>;
  /** Runs Prettier on the focused editor. */
  format: () => Promise<void>;
  /** Asks the agent for tests of a file. */
  writeTests: (fileId: Id<"files">) => Promise<void>;
  /** Creates (or opens) the project's agent rules file. */
  createRulesFile: () => Promise<void>;
}

export type ActionCategory =
  "General" | "File" | "View" | "Editor" | "Agent" | "Theme";

export interface WorkbenchAction extends MaybeAi {
  id: string;
  label: string;
  category: ActionCategory;
  keybinding?: Keybinding;
  /** Extra words the palette matches on. */
  keywords?: string[];
  /**
   * The key is handled by someone else (CodeMirror, the settings button); it
   * is listed in the palette and shortcuts sheet but not dispatched here.
   */
  keyHandledElsewhere?: boolean;
  /** Leave the key to the code editor while it has focus (e.g. ⌘/ comments there). */
  outsideEditorOnly?: boolean;
  /** Only while the code editor has focus (F2 renames a file in the explorer). */
  insideEditorOnly?: boolean;
  /** Let other listeners see the key too (⌘L also focuses the agent composer). */
  propagate?: boolean;
  /** Not offered to people who only view ("edit") or don't own ("own") the project. */
  needs?: "edit" | "own";
  isEnabled?: (context: ActionContext) => boolean;
  /** Omitted for keys that only exist as documentation (e.g. quick edit's ⌘K). */
  run?: (context: ActionContext) => void;
}

const workspace = () => useWorkspaceStore.getState();
const folderSyncView = (projectId: string) =>
  useFolderSyncStore.getState().views[projectId];
const workbench = () => useWorkbenchStore.getState();
const editor = () => useEditorStore.getState();
const preferences = () => useEditorPreferences.getState();
const tabsOf = ({ projectId }: ActionContext) =>
  getTabState(editor().tabs, projectId);
const hasEditor = () => getActiveEditorView() !== null;
const hasActiveFile = (context: ActionContext) =>
  tabsOf(context).activeTabId !== null;

/** The active tab is in view, not under a file only the branch has. */
const showsActiveTab = (context: ActionContext) => {
  const { byProject, pathByProject } = useEditorBranchStore.getState();
  const { projectId } = context;
  const covered =
    tabsOf(context).activeGroup === 0 &&
    Boolean(byProject[projectId] && pathByProject[projectId]);
  return hasActiveFile(context) && !covered;
};

/** The file on screen in the focused group, also one only the branch has. */
const shownFileId = (context: ActionContext) => {
  const { byProject, pathByProject } = useEditorBranchStore.getState();
  const branchId = byProject[context.projectId];
  const path = pathByProject[context.projectId];
  const { activeGroup, activeTabId } = tabsOf(context);
  return branchId && path && activeGroup === 0
    ? branchFileKey(branchId, path)
    : activeTabId;
};

/** Shows a sidebar view (the Files pane on mobile). */
const showView = (context: ActionContext, view: SidebarView) => {
  showSidebar(context.isDesktop);
  workbench().setSidebarView(view);
};

const transform = (change: TextTransform) => {
  if (transformInEditor(change)) return;
  toast(
    isLineTransform(change)
      ? "Select the lines to change first"
      : "Select some text, or put the cursor in a word",
    { id: "transform-text" },
  );
};

const selectAllOccurrences = () => {
  const problem = selectAllInEditor();
  if (!problem) return;
  toast(
    problem === "tooMany"
      ? "There are too many places to select at once"
      : "Select some text, or put the cursor in a word",
    { id: "select-occurrences" },
  );
};

const editColor = () => {
  if (editColorInEditor()) return;
  toast("Put the cursor on a line with a colour first", { id: "edit-color" });
};

/** A short single-line editor selection, used to seed project search. */
const selectedText = () => {
  const view = getActiveEditorView();
  if (!view) return undefined;
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to);
  return text && text.length <= 200 && !text.includes("\n") ? text : undefined;
};

const AI_SWITCH_KEYWORDS = [
  "ai",
  "disable",
  "enable",
  "copilot",
  "agent",
  "autocomplete",
  "plain editor",
];

const GENERAL_ACTIONS = [
  {
    id: "workbench.commandPalette",
    label: "Show all commands",
    category: "General",
    keybinding: { key: "P", mod: true, shift: true },
    keywords: ["command palette"],
    run: () => workbench().openOverlay("commandPalette"),
  },
  {
    id: "workbench.quickOpen",
    label: "Go to file…",
    category: "General",
    keybinding: { key: "P", mod: true },
    keywords: ["quick open", "find file"],
    run: () => workbench().openOverlay("quickOpen"),
  },
  {
    id: "workbench.shortcuts",
    label: "Keyboard shortcuts",
    category: "General",
    keybinding: { key: "/", mod: true },
    outsideEditorOnly: true,
    keywords: ["keybindings", "help"],
    run: () => workbench().openOverlay("shortcuts"),
  },
  {
    id: "workbench.settings",
    label: "Open settings",
    category: "General",
    keybinding: { key: ",", mod: true },
    keyHandledElsewhere: true,
    keywords: ["models", "api keys", "providers"],
    run: () => openSettings(),
  },
  {
    id: "workbench.agentLayout",
    label: "Switch to Agent layout",
    category: "General",
    ai: true,
    keywords: ["agent workspace", "threads"],
    run: ({ projectId, navigate }) => navigate(`/agent/${projectId}`),
  },
  {
    id: "workbench.deploy",
    needs: "own",
    label: "Deploy…",
    category: "General",
    keywords: ["publish", "vercel", "netlify", "hosting", "ship"],
    run: ({ projectId }) => openDeployDialog(projectId),
  },
  {
    id: "workbench.environment",
    needs: "own",
    label: "Environment variables…",
    category: "General",
    keywords: ["env", ".env", "secrets", "api keys", "config"],
    run: ({ projectId }) => openEnvDialog(projectId),
  },
  {
    id: "workbench.database",
    needs: "own",
    label: "Database…",
    category: "General",
    keywords: ["supabase", "neon", "postgres", "sql", "tables", "data"],
    run: ({ projectId }) => openDatabaseDialog(projectId),
  },
  {
    id: "workbench.packages",
    label: "Packages…",
    category: "General",
    keywords: ["npm", "dependencies", "package.json", "install", "update"],
    run: ({ projectId }) => openPackagesDialog(projectId),
  },
  {
    id: "workbench.people",
    label: "People…",
    category: "General",
    keywords: ["invite", "share", "members", "team", "collaborate", "leave"],
    run: ({ projectId }) => openPeopleDialog(projectId),
  },
  {
    id: "workbench.schedules",
    needs: "own",
    label: "Scheduled tasks…",
    category: "General",
    ai: true,
    keywords: ["cron", "automation", "weekly", "dependencies", "routine"],
    run: ({ projectId }) => openSchedulesDialog(projectId),
  },
  {
    id: "workbench.turnOffAi",
    label: "Turn off AI features",
    category: "General",
    keywords: AI_SWITCH_KEYWORDS,
    isEnabled: () => aiFeaturesOn(),
    run: () => {
      setAiFeatures(false);
      toast("AI features are off", {
        description:
          "Turn them on in the command palette or Settings → Editor.",
      });
    },
  },
  {
    id: "workbench.turnOnAi",
    label: "Turn on AI features",
    category: "General",
    keywords: AI_SWITCH_KEYWORDS,
    isEnabled: () => !aiFeaturesOn(),
    run: () => setAiFeatures(true),
  },
] as const satisfies readonly WorkbenchAction[];

/** ⌘S and Vim's ":w". */
export const saveNow = (saveAll: ActionContext["saveAll"]) =>
  void saveAll().then(
    () => toast.success("All changes saved", { id: "save" }),
    () =>
      toast.error("Couldn't save. Check your connection and try again.", {
        id: "save",
      }),
  );

const FILE_ACTIONS = [
  {
    id: "explorer.moveTo",
    needs: "edit",
    label: "Explorer: Move to folder…",
    category: "File",
    keybinding: { key: "M", alt: true },
    // The file tree listens: it knows which rows are meant.
    keyHandledElsewhere: true,
    keywords: ["selected", "files", "tree"],
  },
  {
    id: "explorer.filter",
    label: "Explorer: Filter files by name",
    category: "File",
    keybinding: { key: "F", alt: true },
    // The key is the file tree's; elsewhere it types a letter.
    keyHandledElsewhere: true,
    keywords: ["find", "search", "tree"],
    run: (context) => {
      showSidebar(context.isDesktop);
      workbench().requestFilter();
    },
  },
  {
    id: "explorer.addToAgent",
    needs: "edit",
    label: "Explorer: Add to agent context",
    category: "File",
    ai: true,
    keybinding: { key: "A", alt: true },
    keyHandledElsewhere: true,
    keywords: ["selected", "files", "tree", "message", "attach"],
  },
  {
    id: "file.syncToFolder",
    needs: "edit",
    label: "Sync to folder…",
    category: "File",
    keywords: ["local", "disk", "folder sync", "reconnect", "write back"],
    isEnabled: ({ projectId }) =>
      folderSyncView(projectId)?.status !== "unsupported",
    run: ({ projectId }) => {
      const engine = findFolderSyncEngine(projectId);
      const view = folderSyncView(projectId);
      if (!engine || !view) return;
      const action =
        view.status === "off" && !view.folderName
          ? engine.chooseFolder()
          : engine.turnOn();
      void action.catch(() =>
        toast.error("Couldn't open the folder. Try again."),
      );
    },
  },
  {
    id: "file.pullFromDisk",
    needs: "edit",
    label: "Pull from disk",
    category: "File",
    keywords: ["local", "folder", "sync", "refresh"],
    isEnabled: ({ projectId }) =>
      Boolean(folderSyncView(projectId)?.folderName),
    run: ({ projectId }) =>
      void findFolderSyncEngine(projectId)
        ?.pullNow()
        .catch(() => toast.error("Couldn't read the folder. Try again.")),
  },
  {
    id: "file.newFile",
    needs: "edit",
    label: "New file…",
    category: "File",
    keywords: ["create"],
    run: (context) => {
      showSidebar(context.isDesktop);
      workbench().requestCreate("file");
    },
  },
  {
    id: "file.newFolder",
    needs: "edit",
    label: "New folder…",
    category: "File",
    keywords: ["create", "directory"],
    run: (context) => {
      showSidebar(context.isDesktop);
      workbench().requestCreate("folder");
    },
  },
  {
    id: "file.save",
    needs: "edit",
    label: "Save all",
    category: "File",
    keybinding: { key: "S", mod: true },
    run: ({ saveAll }) => saveNow(saveAll),
  },
  {
    id: "file.closeTab",
    label: "Close tab",
    category: "File",
    keybinding: { key: "W", alt: true },
    isEnabled: (context) => tabsOf(context).activeTabId !== null,
    run: (context) => {
      const { activeTabId } = tabsOf(context);
      if (activeTabId) editor().closeTab(context.projectId, activeTabId);
    },
  },
  {
    id: "file.closeOtherTabs",
    label: "Close other tabs",
    category: "File",
    isEnabled: (context) => tabsOf(context).openTabs.length > 1,
    run: (context) => {
      const { activeTabId } = tabsOf(context);
      if (activeTabId) editor().closeOtherTabs(context.projectId, activeTabId);
    },
  },
  {
    id: "file.closeAllTabs",
    label: "Close all tabs",
    category: "File",
    isEnabled: (context) => tabsOf(context).openTabs.length > 0,
    run: ({ projectId }) => editor().closeAllTabs(projectId),
  },
  {
    id: "file.reopenClosedTab",
    label: "Reopen closed tab",
    category: "File",
    // Browsers keep ⌘⇧T for their own tabs.
    keybinding: { key: "T", alt: true, shift: true },
    run: (context) => {
      showMainView(context.isDesktop, "code");
      editor().reopenClosedTab(context.projectId);
    },
  },
] as const satisfies readonly WorkbenchAction[];

const VIEW_ACTIONS = [
  {
    id: "view.explorer",
    label: "Show explorer",
    category: "View",
    keybinding: { key: "E", mod: true, shift: true },
    keywords: ["files", "tree"],
    run: (context) => showView(context, "explorer"),
  },
  {
    id: "view.sourceControl",
    label: "Source control: Focus",
    category: "View",
    keybinding: { key: "G", ctrl: true, shift: true },
    keywords: ["git", "github", "commit", "branch", "changes"],
    run: (context) => showView(context, "sourceControl"),
  },
  {
    id: "view.tests",
    label: "Show tests",
    category: "View",
    keywords: ["testing", "vitest", "jest"],
    run: (context) => showView(context, "tests"),
  },
  {
    id: "tests.runAll",
    label: "Run all tests",
    category: "View",
    keywords: ["testing", "vitest", "jest", "check"],
    run: (context) => {
      showView(context, "tests");
      useTestStore.getState().requestRun(context.projectId, { kind: "all" });
    },
  },
  {
    id: "tests.runWithCoverage",
    label: "Run all tests with coverage",
    category: "View",
    keywords: ["testing", "vitest", "jest", "covered", "uncovered", "lines"],
    run: (context) => {
      showView(context, "tests");
      useTestStore
        .getState()
        .requestRun(context.projectId, { kind: "all" }, { coverage: true });
    },
  },
  {
    id: "view.history",
    label: "Show file history",
    category: "View",
    keywords: ["timeline", "versions", "restore"],
    run: (context) => showView(context, "history"),
  },
  {
    id: "view.outline",
    label: "Show outline",
    category: "View",
    keywords: ["symbols", "functions", "headings", "structure"],
    run: (context) => showView(context, "outline"),
  },
  {
    id: "view.revealActiveFile",
    label: "Reveal active file in explorer",
    category: "View",
    keywords: ["locate", "find in tree"],
    isEnabled: hasActiveFile,
    run: (context) => {
      const { activeTabId } = tabsOf(context);
      if (activeTabId) revealInExplorer(activeTabId);
    },
  },
  {
    id: "view.search",
    label: "Search in files",
    category: "View",
    keybinding: { key: "F", mod: true, shift: true },
    keywords: ["find", "replace", "grep"],
    run: (context) => {
      showSidebar(context.isDesktop);
      workbench().requestSearch(selectedText());
    },
  },
  {
    id: "view.toggleFiles",
    label: "Toggle sidebar",
    category: "View",
    keybinding: { key: "B", mod: true },
    keywords: ["file tree", "explorer", "collapse"],
    run: ({ isDesktop }) => {
      const store = workspace();
      if (isDesktop) store.setShowFiles(!store.showFiles);
      else store.setMobilePane(store.mobilePane === "files" ? "code" : "files");
    },
  },
  {
    id: "view.toggleAgent",
    label: "Toggle agent panel",
    category: "View",
    ai: true,
    keybinding: { key: "B", mod: true, alt: true },
    run: ({ isDesktop }) => {
      const store = workspace();
      if (isDesktop) store.setShowAgent(!store.showAgent);
      else store.setMobilePane(store.mobilePane === "agent" ? "code" : "agent");
    },
  },
  {
    id: "view.togglePanel",
    label: "Toggle panel",
    category: "View",
    keybinding: { key: "J", mod: true },
    keywords: ["terminal", "output", "problems", "bottom"],
    run: ({ isDesktop }) => {
      const store = workspace();
      if (!isDesktop && !store.showPanel) store.setMobilePane("preview");
      store.setShowPanel(!store.showPanel);
    },
  },
  {
    id: "view.terminal",
    label: "Show terminal",
    category: "View",
    keywords: ["shell", "jsh", "console", "command line"],
    run: ({ isDesktop }) => {
      if (!isDesktop) workspace().setMobilePane("preview");
      workspace().openPanel("terminal");
    },
  },
  {
    id: "view.output",
    label: "Show output",
    category: "View",
    keywords: ["logs", "dev server", "agent commands"],
    run: ({ isDesktop }) => {
      if (!isDesktop) workspace().setMobilePane("preview");
      workspace().openPanel("output");
    },
  },
  {
    id: "view.console",
    label: "Show preview console",
    category: "View",
    keywords: ["console.log", "browser errors", "failed requests", "logs"],
    run: ({ isDesktop }) => {
      if (!isDesktop) workspace().setMobilePane("preview");
      workspace().openPanel("console");
    },
  },
  {
    id: "view.network",
    label: "Show network requests",
    category: "View",
    keywords: ["fetch", "xhr", "api", "http", "failed requests", "curl"],
    run: ({ isDesktop }) => {
      if (!isDesktop) workspace().setMobilePane("preview");
      workspace().openPanel("network");
    },
  },
  {
    id: "view.storage",
    label: "Show app storage",
    category: "View",
    keywords: ["localstorage", "sessionstorage", "cookies", "browser data"],
    run: ({ isDesktop }) => {
      if (!isDesktop) workspace().setMobilePane("preview");
      workspace().openPanel("storage");
    },
  },
  {
    id: "view.problems",
    label: "Show problems",
    category: "View",
    keywords: ["errors", "warnings", "diagnostics", "build"],
    run: ({ isDesktop }) => {
      if (!isDesktop) workspace().setMobilePane("preview");
      workspace().openPanel("problems");
    },
  },
  {
    id: "problems.checkAll",
    label: "Check all files for problems",
    category: "View",
    keywords: ["errors", "types", "typescript", "diagnostics", "whole project"],
    isEnabled: () => preferences().codeIntelligence,
    run: ({ projectId, isDesktop }) => {
      if (!isDesktop) workspace().setMobilePane("preview");
      workspace().openPanel("problems");
      useProjectCheckStore.getState().check(projectId);
    },
  },
  {
    id: "view.zen",
    label: "Toggle zen mode",
    category: "View",
    keybinding: { key: "K", mod: true, then: { key: "Z" } },
    keywords: ["focus", "distraction free", "fullscreen"],
    isEnabled: ({ isDesktop }) => isDesktop,
    run: () => {
      const store = workspace();
      if (!store.zen) store.setMainView("code");
      store.setZen(!store.zen);
    },
  },
  {
    id: "view.code",
    label: "Show code",
    category: "View",
    keywords: ["editor"],
    run: ({ isDesktop }) => showMainView(isDesktop, "code"),
  },
  {
    id: "view.preview",
    label: "Show preview",
    category: "View",
    keywords: ["run", "browser"],
    run: ({ isDesktop }) => showMainView(isDesktop, "preview"),
  },
] as const satisfies readonly WorkbenchAction[];

const EDITOR_ACTIONS = [
  {
    id: "editor.goToLine",
    label: "Go to line…",
    category: "Editor",
    keybinding: { key: "G", ctrl: true },
    isEnabled: hasEditor,
    run: () => workbench().openOverlay("goToLine"),
  },
  {
    id: "editor.goToSymbol",
    label: "Go to symbol in project…",
    category: "Editor",
    keybinding: { key: "O", mod: true, shift: true },
    keywords: [
      "find",
      "function",
      "class",
      "type",
      "component",
      "outline",
      "typescript",
    ],
    run: () => workbench().openOverlay("goToSymbol"),
  },
  {
    id: "editor.goBack",
    label: "Go back",
    category: "Editor",
    // Browsers keep ⌘[ and ⌥← for their own pages.
    keybinding: { key: "[", alt: true },
    keywords: ["previous", "place", "cursor", "history", "navigate"],
    isEnabled: ({ projectId }) => canStepPlace(projectId, -1),
    run: ({ projectId, isDesktop }) => goToPlace(projectId, isDesktop, -1),
  },
  {
    id: "editor.goForward",
    label: "Go forward",
    category: "Editor",
    keybinding: { key: "]", alt: true },
    keywords: ["next", "place", "cursor", "history", "navigate"],
    isEnabled: ({ projectId }) => canStepPlace(projectId, 1),
    run: ({ projectId, isDesktop }) => goToPlace(projectId, isDesktop, 1),
  },
  {
    id: "editor.goToDefinition",
    label: "Go to definition",
    category: "Editor",
    keybinding: { key: "F12" },
    keywords: ["jump", "declaration", "source", "typescript"],
    isEnabled: canNavigateCode,
    run: () => void goToDefinition(),
  },
  {
    id: "editor.peekDefinition",
    label: "Peek definition",
    category: "Editor",
    keybinding: { key: "F12", alt: true },
    keywords: ["inline", "declaration", "source", "typescript"],
    isEnabled: canNavigateCode,
    run: () => void peekDefinition(),
  },
  {
    id: "editor.peekReferences",
    label: "Peek references",
    category: "Editor",
    keybinding: { key: "F12", shift: true },
    keywords: ["inline", "usages", "uses", "callers", "typescript"],
    isEnabled: canNavigateCode,
    run: () => void peekReferences(),
  },
  {
    id: "editor.findReferences",
    label: "Find references",
    category: "Editor",
    keybinding: { key: "F12", shift: true, alt: true },
    keywords: ["usages", "uses", "callers", "typescript"],
    isEnabled: canNavigateCode,
    run: () => void findReferences(),
  },
  {
    id: "editor.toggleBookmark",
    label: "Add or remove bookmark",
    category: "Editor",
    keybinding: { key: "K", mod: true, then: { key: "B" } },
    keywords: ["mark", "line", "toggle"],
    isEnabled: hasEditor,
    run: () => runEditorCommand("toggleBookmark"),
  },
  {
    id: "editor.nextBookmark",
    label: "Go to next bookmark",
    category: "Editor",
    keybinding: { key: "K", mod: true, then: { key: "↓" } },
    keywords: ["mark", "jump"],
    run: ({ projectId, isDesktop }) => goToBookmark(projectId, isDesktop, 1),
  },
  {
    id: "editor.previousBookmark",
    label: "Go to previous bookmark",
    category: "Editor",
    keybinding: { key: "K", mod: true, then: { key: "↑" } },
    keywords: ["mark", "jump", "back"],
    run: ({ projectId, isDesktop }) => goToBookmark(projectId, isDesktop, -1),
  },
  {
    id: "editor.showBookmarks",
    label: "Show bookmarks…",
    category: "Editor",
    keybinding: { key: "K", mod: true, then: { key: "L" } },
    keywords: ["marks", "list"],
    run: () => workbench().openOverlay("bookmarks"),
  },
  {
    id: "editor.clearBookmarks",
    label: "Remove all bookmarks",
    category: "Editor",
    keywords: ["clear", "marks", "delete"],
    isEnabled: ({ projectId }) => hasBookmarks(projectId),
    run: ({ projectId }) => clearBookmarks(projectId),
  },
  {
    id: "editor.editColor",
    needs: "edit",
    label: "Edit the colour at the cursor…",
    category: "Editor",
    keywords: ["color", "picker", "swatch", "hex", "css"],
    isEnabled: hasEditor,
    run: editColor,
  },
  {
    id: "editor.parameterHints",
    label: "Show parameter hints",
    category: "Editor",
    keybinding: { key: "Space", mod: true, shift: true },
    insideEditorOnly: true,
    keywords: ["signature", "arguments", "function", "overload", "typescript"],
    isEnabled: canRefactorCode,
    run: () => runEditorCommand("showParameterHint"),
  },
  {
    id: "editor.renameSymbol",
    needs: "edit",
    label: "Rename symbol…",
    category: "Editor",
    keybinding: { key: "F2" },
    insideEditorOnly: true,
    keywords: ["refactor", "variable", "function", "typescript"],
    isEnabled: canRefactorCode,
    run: () => void startRename(),
  },
  {
    id: "editor.quickFix",
    needs: "edit",
    label: "Quick fix…",
    category: "Editor",
    keybinding: { key: ".", mod: true, alt: true },
    insideEditorOnly: true,
    keywords: ["error", "import", "suggestion", "refactor", "typescript"],
    isEnabled: canRefactorCode,
    run: () => void showQuickFixes(),
  },
  {
    id: "editor.addMissingImports",
    needs: "edit",
    label: "Add missing imports",
    category: "Editor",
    keywords: ["typescript", "fix"],
    isEnabled: canRefactorCode,
    run: () => void addMissingImports(),
  },
  {
    id: "editor.organizeImports",
    needs: "edit",
    label: "Tidy imports",
    category: "Editor",
    keywords: ["organize", "sort", "unused", "remove", "typescript"],
    isEnabled: canRefactorCode,
    run: () => void organizeImports(),
  },
  {
    id: "editor.nextProblem",
    label: "Go to next problem",
    category: "Editor",
    keybinding: { key: "F8" },
    keywords: ["error", "warning", "diagnostic"],
    isEnabled: hasEditor,
    run: () => runEditorCommand("nextProblem"),
  },
  {
    id: "editor.format",
    needs: "edit",
    label: "Format document",
    category: "Editor",
    keybinding: { key: "F", shift: true, alt: true },
    keywords: ["prettier", "indent", "beautify", "tidy"],
    isEnabled: hasEditor,
    run: ({ format }) => void format(),
  },
  {
    id: "editor.toggleFormatOnSave",
    label: "Toggle format on save",
    category: "Editor",
    keywords: ["prettier"],
    run: () => preferences().togglePreference("formatOnSave"),
  },
  {
    id: "editor.toggleTrimTrailingWhitespace",
    label: "Toggle trimming trailing whitespace on save",
    category: "Editor",
    keywords: ["spaces", "strip", "editorconfig"],
    run: () => preferences().togglePreference("trimTrailingWhitespace"),
  },
  {
    id: "editor.toggleFinalNewline",
    label: "Toggle ending files with a new line",
    category: "Editor",
    keywords: ["final newline", "eof", "editorconfig"],
    run: () => preferences().togglePreference("insertFinalNewline"),
  },
  {
    id: "editor.toggleEmmet",
    label: "Toggle Emmet abbreviations",
    category: "Editor",
    keywords: ["expand", "tab", "html", "css", "snippet"],
    run: () => preferences().togglePreference("emmet"),
  },
  {
    id: "editor.toggleVimMode",
    label: "Toggle Vim mode",
    category: "Editor",
    keywords: ["vi", "modal", "keys"],
    run: () => preferences().togglePreference("vimMode"),
  },
  {
    id: "editor.toggleCodeIntelligence",
    label: "Toggle code intelligence",
    category: "Editor",
    keywords: [
      "typescript",
      "errors",
      "squiggles",
      "completions",
      "intellisense",
      "css",
      "tailwind",
    ],
    run: () =>
      useEditorPreferences.getState().togglePreference("codeIntelligence"),
  },
  {
    id: "editor.find",
    label: "Find in file",
    category: "Editor",
    keybinding: { key: "F", mod: true },
    keyHandledElsewhere: true,
    isEnabled: hasEditor,
    run: () => runEditorCommand("openSearchPanel"),
  },
  {
    id: "editor.replace",
    needs: "edit",
    label: "Replace in file",
    category: "Editor",
    keybinding: { key: "F", mod: true, alt: true },
    keyHandledElsewhere: true,
    keywords: ["find", "substitute"],
    isEnabled: hasEditor,
    run: () => runEditorCommand("openReplacePanel"),
  },
  {
    id: "editor.toggleComment",
    needs: "edit",
    label: "Toggle line comment",
    category: "Editor",
    keybinding: { key: "/", mod: true },
    keyHandledElsewhere: true,
    isEnabled: hasEditor,
    run: () => runEditorCommand("toggleComment"),
  },
  {
    id: "editor.duplicateLine",
    needs: "edit",
    label: "Duplicate line",
    category: "Editor",
    keybinding: { key: "↓", alt: true, shift: true },
    insideEditorOnly: true,
    keywords: ["copy", "down", "repeat", "selection"],
    isEnabled: hasEditor,
    run: () => runEditorCommand("duplicateLine"),
  },
  {
    id: "editor.selectAllOccurrences",
    label: "Select all occurrences",
    category: "Editor",
    keybinding: { key: "L", mod: true, shift: true },
    insideEditorOnly: true,
    keywords: ["multiple cursors", "matches", "word", "change all"],
    isEnabled: hasEditor,
    run: selectAllOccurrences,
  },
  {
    id: "editor.addCursorAbove",
    label: "Add cursor above",
    category: "Editor",
    keybinding: { key: "↑", mod: true, alt: true },
    insideEditorOnly: true,
    keywords: ["multiple cursors", "column", "line"],
    isEnabled: hasEditor,
    run: () => runEditorCommand("addCursorAbove"),
  },
  {
    id: "editor.addCursorBelow",
    label: "Add cursor below",
    category: "Editor",
    keybinding: { key: "↓", mod: true, alt: true },
    insideEditorOnly: true,
    keywords: ["multiple cursors", "column", "line"],
    isEnabled: hasEditor,
    run: () => runEditorCommand("addCursorBelow"),
  },
  {
    id: "editor.expandSelection",
    label: "Expand selection",
    category: "Editor",
    keybinding: { key: "I", mod: true },
    insideEditorOnly: true,
    keywords: ["grow", "smart select", "parent", "syntax"],
    isEnabled: hasEditor,
    run: () => runEditorCommand("expandSelection"),
  },
  {
    id: "editor.shrinkSelection",
    label: "Shrink selection",
    category: "Editor",
    // Browsers keep ⇧⌘I for their developer tools.
    keybinding: { key: "I", mod: true, alt: true, shift: true },
    insideEditorOnly: true,
    keywords: ["smaller", "smart select", "syntax"],
    isEnabled: hasEditor,
    run: () => runEditorCommand("shrinkSelection"),
  },
  {
    id: "editor.foldAll",
    label: "Fold all",
    category: "Editor",
    // ⌘K is quick edit's with a selection, so no chord for these two.
    keybinding: { key: "[", ctrl: true, alt: true },
    keywords: ["collapse", "code", "blocks", "functions"],
    isEnabled: hasEditor,
    run: () => runEditorCommand("foldAll"),
  },
  {
    id: "editor.unfoldAll",
    label: "Unfold all",
    category: "Editor",
    keybinding: { key: "]", ctrl: true, alt: true },
    keywords: ["expand", "open", "code", "blocks"],
    isEnabled: hasEditor,
    run: () => runEditorCommand("unfoldAll"),
  },
  {
    id: "editor.sortLinesAscending",
    needs: "edit",
    label: "Sort lines A to Z",
    category: "Editor",
    keywords: ["order", "ascending", "alphabetical", "selection"],
    isEnabled: hasEditor,
    run: () => transform("sortAscending"),
  },
  {
    id: "editor.sortLinesDescending",
    needs: "edit",
    label: "Sort lines Z to A",
    category: "Editor",
    keywords: ["order", "descending", "reverse", "selection"],
    isEnabled: hasEditor,
    run: () => transform("sortDescending"),
  },
  {
    id: "editor.removeDuplicateLines",
    needs: "edit",
    label: "Remove duplicate lines",
    category: "Editor",
    keywords: ["unique", "delete", "selection"],
    isEnabled: hasEditor,
    run: () => transform("removeDuplicates"),
  },
  {
    id: "editor.joinLines",
    needs: "edit",
    label: "Join lines",
    category: "Editor",
    keywords: ["merge", "one line", "selection"],
    isEnabled: hasEditor,
    run: () => transform("join"),
  },
  {
    id: "editor.upperCase",
    needs: "edit",
    label: "Change to UPPERCASE",
    category: "Editor",
    keywords: ["case", "transform", "convert", "rename"],
    isEnabled: hasEditor,
    run: () => transform("upper"),
  },
  {
    id: "editor.lowerCase",
    needs: "edit",
    label: "Change to lowercase",
    category: "Editor",
    keywords: ["case", "transform", "convert", "rename"],
    isEnabled: hasEditor,
    run: () => transform("lower"),
  },
  {
    id: "editor.camelCase",
    needs: "edit",
    label: "Change to camelCase",
    category: "Editor",
    keywords: ["case", "transform", "convert", "rename"],
    isEnabled: hasEditor,
    run: () => transform("camel"),
  },
  {
    id: "editor.snakeCase",
    needs: "edit",
    label: "Change to snake_case",
    category: "Editor",
    keywords: ["case", "transform", "convert", "rename"],
    isEnabled: hasEditor,
    run: () => transform("snake"),
  },
  {
    id: "editor.kebabCase",
    needs: "edit",
    label: "Change to kebab-case",
    category: "Editor",
    keywords: ["case", "transform", "convert", "rename"],
    isEnabled: hasEditor,
    run: () => transform("kebab"),
  },
  {
    id: "editor.compareWithClipboard",
    label: "Compare with clipboard…",
    category: "Editor",
    keywords: ["diff", "paste", "difference", "selection"],
    isEnabled: hasEditor,
    run: () => workbench().openOverlay("compareWithClipboard"),
  },
  {
    id: "editor.quickEdit",
    needs: "edit",
    label: "Edit selection with AI",
    category: "Editor",
    ai: true,
    keybinding: { key: "K", mod: true },
    keyHandledElsewhere: true,
  },
  {
    id: "editor.markdownPreview",
    label: "Show or hide preview, picture, table or tree",
    category: "Editor",
    keywords: [
      "markdown",
      "readme",
      "md",
      "render",
      "docs",
      "svg",
      "image",
      "csv",
      "tsv",
      "json",
      "source",
    ],
    isEnabled: (context) => hasFileView(shownFileId(context)),
    run: (context) => {
      const fileId = shownFileId(context);
      if (fileId) useFileViewStore.getState().toggle(fileId);
    },
  },
  {
    id: "editor.split",
    label: "Split editor right",
    category: "Editor",
    keybinding: { key: "\\", mod: true },
    keywords: ["side by side", "group", "columns"],
    isEnabled: (context) => context.isDesktop && hasActiveFile(context),
    run: (context) => {
      showMainView(context.isDesktop, "code");
      editor().splitEditor(context.projectId);
    },
  },
  {
    id: "editor.joinGroups",
    label: "Close split (join editor groups)",
    category: "Editor",
    keywords: ["merge", "single"],
    isEnabled: (context) => tabsOf(context).groups.length > 1,
    run: ({ projectId }) => editor().joinGroups(projectId),
  },
  {
    id: "editor.focusOtherGroup",
    label: "Focus other editor group",
    category: "Editor",
    isEnabled: (context) => tabsOf(context).groups.length > 1,
    run: (context) => {
      const { activeGroup, groups } = tabsOf(context);
      const target = activeGroup === 0 ? 1 : 0;
      editor().focusGroup(context.projectId, target);
      const fileId = groups[target]?.activeTabId;
      if (fileId) revealInEditor(fileId);
    },
  },
  {
    id: "editor.moveTabLeft",
    label: "Move tab left",
    category: "Editor",
    keybinding: { key: "K", mod: true, then: { key: "←" } },
    keywords: ["reorder", "order", "group", "split"],
    isEnabled: showsActiveTab,
    run: ({ projectId, isDesktop }) => moveActiveTab(projectId, isDesktop, -1),
  },
  {
    id: "editor.moveTabRight",
    label: "Move tab right",
    category: "Editor",
    keybinding: { key: "K", mod: true, then: { key: "→" } },
    keywords: ["reorder", "order", "group", "split"],
    isEnabled: showsActiveTab,
    run: ({ projectId, isDesktop }) => moveActiveTab(projectId, isDesktop, 1),
  },
  {
    id: "editor.moveTabAcross",
    label: "Move tab to the other side",
    category: "Editor",
    keywords: ["split", "group", "pane"],
    isEnabled: (context) => {
      const { groups, openTabs } = tabsOf(context);
      return (
        context.isDesktop &&
        showsActiveTab(context) &&
        (groups.length > 1 || openTabs.length > 1)
      );
    },
    run: ({ projectId, isDesktop }) =>
      moveActiveTab(projectId, isDesktop, "other"),
  },
  {
    id: "editor.togglePinTab",
    label: "Pin / unpin tab",
    category: "Editor",
    keywords: ["sticky", "keep"],
    isEnabled: hasActiveFile,
    run: (context) => {
      const { activeTabId } = tabsOf(context);
      if (activeTabId) editor().togglePinnedTab(context.projectId, activeTabId);
    },
  },
  {
    id: "editor.toggleWordWrap",
    label: "Toggle word wrap",
    category: "Editor",
    keybinding: { key: "Z", alt: true },
    run: () => preferences().togglePreference("wordWrap"),
  },
  {
    id: "editor.toggleMinimap",
    label: "Toggle minimap",
    category: "View",
    keywords: ["overview", "scrollbar"],
    run: () => preferences().togglePreference("minimap"),
  },
  {
    id: "editor.toggleLineNumbers",
    label: "Toggle line numbers",
    category: "Editor",
    run: () => preferences().togglePreference("lineNumbers"),
  },
  {
    id: "editor.toggleStickyScroll",
    label: "Toggle sticky scroll",
    category: "Editor",
    keywords: ["scope", "function", "class", "top", "context", "header"],
    run: () => preferences().togglePreference("stickyScroll"),
  },
  {
    id: "editor.toggleBlame",
    label: "Toggle who changed each line",
    category: "Editor",
    keywords: ["blame", "annotate", "author", "git"],
    run: () => preferences().togglePreference("blame"),
  },
  {
    id: "editor.toggleCoverage",
    label: "Toggle test coverage marks",
    category: "Editor",
    keywords: ["covered", "uncovered", "lines", "gutter", "tests"],
    run: () => preferences().togglePreference("coverage"),
  },
  {
    id: "editor.fontSizeUp",
    label: "Increase font size",
    category: "Editor",
    keybinding: { key: "=", mod: true },
    keywords: ["zoom in"],
    run: () => preferences().stepFontSize(1),
  },
  {
    id: "editor.fontSizeDown",
    label: "Decrease font size",
    category: "Editor",
    keybinding: { key: "-", mod: true },
    keywords: ["zoom out"],
    run: () => preferences().stepFontSize(-1),
  },
  {
    id: "editor.fontSizeReset",
    label: "Reset font size",
    category: "Editor",
    keybinding: { key: "0", mod: true },
    keywords: ["zoom reset"],
    run: () => preferences().stepFontSize(0),
  },
  {
    id: "editor.preferences",
    label: "Editor preferences…",
    category: "Editor",
    keywords: [
      "tab size",
      "font",
      "minimap",
      "word wrap",
      "autocomplete delay",
    ],
    run: () => workbench().openOverlay("editorPreferences"),
  },
] as const satisfies readonly WorkbenchAction[];

const AGENT_ACTIONS = [
  {
    id: "agent.focus",
    label: "Ask the agent",
    category: "Agent",
    keybinding: { key: "L", mod: true },
    ai: true,
    propagate: true,
    keywords: ["chat", "ai"],
    run: ({ isDesktop }) => {
      revealAgent(isDesktop);
      focusAgent();
    },
  },
  {
    id: "agent.writeTests",
    needs: "edit",
    label: "Write tests for this file",
    category: "Agent",
    ai: true,
    keywords: ["testing", "coverage", "vitest", "jest", "generate"],
    // The tests are for main's file, not the text of a branch.
    isEnabled: (context) =>
      hasActiveFile(context) &&
      !useEditorBranchStore.getState().byProject[context.projectId],
    run: (context) => {
      const { activeTabId } = tabsOf(context);
      if (activeTabId) void context.writeTests(activeTabId);
    },
  },
  {
    id: "agent.stopRun",
    needs: "edit",
    label: "Stop run",
    category: "Agent",
    keybinding: { key: ".", mod: true, shift: true },
    ai: true,
    // The composer listens: it knows whether a run is going.
    keyHandledElsewhere: true,
    keywords: ["cancel", "interrupt", "agent"],
    run: () => requestStopRun(),
  },
  {
    id: "agent.reviewPull",
    needs: "own",
    label: "Review a pull request…",
    category: "Agent",
    ai: true,
    keywords: ["github", "pr", "comments", "code review"],
    isEnabled: ({ canReviewPulls }) => canReviewPulls,
    // The picker is on the new thread page of the Agent layout.
    run: ({ projectId, navigate }) => {
      requestPullPicker(projectId);
      navigate(`/agent/${projectId}`);
    },
  },
  {
    id: "agent.createRulesFile",
    needs: "edit",
    label: "Create rules file",
    category: "Agent",
    keywords: ["flint rules", "instructions", "agents.md", "conventions"],
    ai: true,
    run: ({ createRulesFile }) => void createRulesFile(),
  },
] as const satisfies readonly WorkbenchAction[];

const THEME_ACTIONS = [
  {
    id: "theme.pick",
    label: "Preferences: Colour theme…",
    category: "Theme",
    keybinding: { key: "K", mod: true, then: { key: "T" } },
    keywords: ["theme", "color scheme", "dark", "light"],
    run: () => openThemePicker(),
  },
  {
    id: "theme.toggle",
    label: "Colour theme: Toggle light and dark",
    category: "Theme",
    keywords: ["color", "dark", "light"],
    run: () => toggleColorScheme(),
  },
  {
    id: "theme.syncWithOs",
    label: "Colour theme: Sync with OS",
    category: "Theme",
    keywords: ["color", "system", "auto", "match"],
    run: () => useAppearance.getState().setPreference("syncWithOs", true),
  },
] as const satisfies readonly WorkbenchAction[];

/**
 * Every IDE command, its label and its key. The command palette, the keyboard
 * shortcut handler and the shortcuts sheet all read this one list.
 */
const ACTION_LIST = [
  ...GENERAL_ACTIONS,
  ...FILE_ACTIONS,
  ...VIEW_ACTIONS,
  ...EDITOR_ACTIONS,
  ...AGENT_ACTIONS,
  ...THEME_ACTIONS,
] as const satisfies readonly WorkbenchAction[];

export type ActionId = (typeof ACTION_LIST)[number]["id"];

export const ACTIONS: readonly WorkbenchAction[] = ACTION_LIST;

const ACTIONS_BY_ID = Object.fromEntries(
  ACTIONS.map((action) => [action.id, action]),
) as Record<ActionId, WorkbenchAction>;

export const getAction = (id: ActionId) => ACTIONS_BY_ID[id];

export const ACTION_CATEGORIES: readonly ActionCategory[] = [
  "General",
  "File",
  "View",
  "Editor",
  "Agent",
  "Theme",
];

/** Whether the user may run an action now: their role, then its own check. */
export const isActionEnabled = (
  { needs, isEnabled }: WorkbenchAction,
  context: ActionContext,
) => {
  const { role } = context;
  if (needs === "own" && role !== "owner") return false;
  if (needs === "edit" && role === "viewer") return false;
  return isEnabled?.(context) ?? true;
};

/** Actions the palette can run right now (none that need AI while it is off). */
export const runnableActions = (context: ActionContext): WorkbenchAction[] =>
  withoutAiWhenOff(ACTIONS, aiFeaturesOn()).filter(
    (action) => action.run && isActionEnabled(action, context),
  );

export const runAction = (action: WorkbenchAction, context: ActionContext) => {
  if (!isActionEnabled(action, context)) return;
  if (action.ai && !aiFeaturesOn()) return;
  action.run?.(context);
};
