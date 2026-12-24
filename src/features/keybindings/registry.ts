/**
 * The one list of keyboard commands: every workbench action (palette,
 * editor, panels) plus the shortcuts that live outside the IDE (dashboard,
 * Agent layout, composer, model picker). Default keys live here; the user's
 * changes live in `store.ts`; `use-shortcuts.ts` dispatches both.
 */
import { ACTIONS, type WorkbenchAction } from "@/features/workbench/actions";

import type { ShortcutCommand, ShortcutScope } from "./conflicts";

const workbenchScope = (action: WorkbenchAction): ShortcutScope => {
  if (action.id === "workbench.settings") return "global";
  if (action.id === "agent.focus" || action.id === "agent.stopRun") {
    return "workspace";
  }
  if (action.keyHandledElsewhere && action.category === "Editor") {
    return "codeEditor";
  }
  if (action.outsideEditorOnly) return "editorChrome";
  return "editor";
};

/** CodeMirror's own keymap handles these; they are listed but can't be changed. */
const CODE_EDITOR_KEYMAP = new Set([
  "editor.find",
  "editor.replace",
  "editor.toggleComment",
]);

const fromAction = (action: WorkbenchAction): ShortcutCommand => ({
  id: action.id,
  label: action.label,
  category: action.category,
  scope: workbenchScope(action),
  keybinding: action.keybinding,
  keywords: action.keywords,
  ...(CODE_EDITOR_KEYMAP.has(action.id) && {
    fixed: true,
    note: "in the editor",
  }),
  ...((action.id === "agent.focus" || action.id === "agent.stopRun") && {
    singleStroke: true,
  }),
  // The file tree listens for single strokes.
  ...(action.id.startsWith("explorer.") && { singleStroke: true }),
  ...(action.id === "editor.quickEdit" && {
    singleStroke: true,
    whenSelection: true,
    note: "with a selection",
  }),
});

const favorites = Array.from({ length: 9 }, (_, i) => ({
  id: `modelPicker.favorite${i + 1}`,
  label: `Pick favourite model ${i + 1}`,
  category: "Model picker",
  scope: "modelPicker" as const,
  singleStroke: true,
  keybinding: { key: String(i + 1), mod: true },
}));

/** Shortcuts handled outside the workbench registry of actions. */
export const EXTRA_COMMANDS: readonly ShortcutCommand[] = [
  {
    id: "dashboard.commandPalette",
    label: "Search projects and commands",
    category: "Dashboard",
    scope: "dashboard",
    keybinding: { key: "K", mod: true },
  },
  {
    id: "dashboard.newProject",
    label: "New project",
    category: "Dashboard",
    scope: "dashboard",
    keybinding: { key: "J", mod: true },
  },
  {
    id: "dashboard.generate",
    label: "Generate a project from a prompt",
    category: "Dashboard",
    scope: "dashboard",
    keybinding: { key: "J", mod: true, shift: true },
  },
  {
    id: "dashboard.import",
    label: "Import from GitHub",
    category: "Dashboard",
    scope: "dashboard",
    keybinding: { key: "I", mod: true },
  },
  {
    id: "dashboard.openFolder",
    label: "Open a local folder",
    category: "Dashboard",
    scope: "dashboard",
    keybinding: { key: "I", mod: true, shift: true },
  },
  {
    id: "agentLayout.newThread",
    label: "New thread",
    category: "Agent layout",
    scope: "agent",
    keybinding: { key: "O", mod: true, shift: true },
  },
  {
    id: "agentLayout.toggleSidebar",
    label: "Toggle sidebar",
    category: "Agent layout",
    scope: "agent",
    keybinding: { key: "B", mod: true },
  },
  {
    id: "agentLayout.toggleOverview",
    label: "Toggle Overview panel",
    category: "Agent layout",
    scope: "agent",
    keybinding: { key: "B", mod: true, alt: true },
  },
  {
    id: "agentLayout.switchLayout",
    label: "Switch to Editor layout",
    category: "Agent layout",
    scope: "agent",
    keybinding: { key: "E", mod: true, shift: true },
  },
  {
    id: "agentLayout.commandPalette",
    label: "Search threads, projects and commands",
    category: "Agent layout",
    scope: "agent",
    keybinding: { key: "K", mod: true },
  },
  {
    id: "diff.nextChange",
    label: "Next change in a diff",
    category: "Agent layout",
    scope: "agent",
    singleStroke: true,
    keybinding: { key: "↓", alt: true },
  },
  {
    id: "diff.previousChange",
    label: "Previous change in a diff",
    category: "Agent layout",
    scope: "agent",
    singleStroke: true,
    keybinding: { key: "↑", alt: true },
  },
  {
    id: "diff.nextFile",
    label: "Next changed file",
    category: "Agent layout",
    scope: "agent",
    singleStroke: true,
    keybinding: { key: "↓", alt: true, shift: true },
  },
  {
    id: "diff.previousFile",
    label: "Previous changed file",
    category: "Agent layout",
    scope: "agent",
    singleStroke: true,
    keybinding: { key: "↑", alt: true, shift: true },
  },
  {
    id: "diff.toggleViewed",
    label: "Mark a changed file as viewed",
    category: "Agent layout",
    scope: "agent",
    singleStroke: true,
    keybinding: { key: "V", alt: true },
    note: "in a review",
  },
  {
    id: "composer.cycleMode",
    label: "Cycle mode (Agent, Ask, Plan)",
    category: "Composer",
    scope: "composer",
    singleStroke: true,
    keybinding: { key: ".", mod: true },
    note: "⇧Tab too",
  },
  {
    id: "thread.find",
    label: "Find in thread",
    category: "Agent",
    scope: "composer",
    singleStroke: true,
    keybinding: { key: "F", mod: true },
    keywords: ["search", "messages"],
    note: "in a thread",
  },
  {
    id: "terminal.find",
    label: "Find in terminal",
    category: "View",
    scope: "terminal",
    singleStroke: true,
    keybinding: { key: "F", mod: true },
    keywords: ["search", "output"],
    note: "in a terminal",
  },
  ...favorites,
];

const BY_CATEGORY_ORDER = [
  "General",
  "File",
  "View",
  "Editor",
  "Agent",
  "Theme",
  "Dashboard",
  "Agent layout",
  "Composer",
  "Model picker",
];

/** Every command, workbench actions first. */
export const COMMANDS: readonly ShortcutCommand[] = [
  ...ACTIONS.map(fromAction),
  ...EXTRA_COMMANDS,
];

export const COMMAND_CATEGORIES = BY_CATEGORY_ORDER.filter((category) =>
  COMMANDS.some((command) => command.category === category),
);

const BY_ID = new Map(COMMANDS.map((command) => [command.id, command]));

export const getCommand = (id: string) => BY_ID.get(id);

export const defaultKeybinding = (id: string) =>
  BY_ID.get(id)?.keybinding ?? null;
