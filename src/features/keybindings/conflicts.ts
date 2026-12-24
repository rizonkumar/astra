import { isChordPrefix, keybindingsEqual, type Keybinding } from "./core";

/**
 * Where a command's key is listened for. Two commands only conflict when
 * their scopes can be active at the same time.
 */
export type ShortcutScope =
  /** Everywhere (⌘, settings). */
  | "global"
  /** The Editor layout (IDE), including the code editor. */
  | "editor"
  /** The Editor layout but not while the code editor has focus. */
  | "editorChrome"
  /** Inside the code editor (CodeMirror). */
  | "codeEditor"
  /** The Agent layout. */
  | "agent"
  /** Both layouts (⌘L asks the agent in either). */
  | "workspace"
  /** The open thread or its composer, while it has focus. */
  | "composer"
  /** A terminal, while it has focus. */
  | "terminal"
  /** The model picker while it is open. */
  | "modelPicker"
  /** The projects dashboard. */
  | "dashboard";

const OVERLAPS: Record<ShortcutScope, ShortcutScope[]> = {
  global: [],
  editor: [
    "editor",
    "editorChrome",
    "codeEditor",
    "workspace",
    "composer",
    "terminal",
    "modelPicker",
  ],
  editorChrome: [
    "editor",
    "editorChrome",
    "workspace",
    "composer",
    "terminal",
    "modelPicker",
  ],
  codeEditor: ["editor", "codeEditor", "workspace"],
  agent: ["agent", "workspace", "composer", "terminal", "modelPicker"],
  workspace: [
    "editor",
    "editorChrome",
    "codeEditor",
    "agent",
    "workspace",
    "composer",
    "terminal",
    "modelPicker",
  ],
  composer: ["editor", "editorChrome", "agent", "workspace", "composer"],
  terminal: ["editor", "editorChrome", "agent", "workspace", "terminal"],
  modelPicker: [
    "editor",
    "editorChrome",
    "agent",
    "workspace",
    "dashboard",
    "modelPicker",
  ],
  dashboard: ["dashboard", "modelPicker"],
};

export const scopesOverlap = (a: ShortcutScope, b: ShortcutScope) =>
  a === "global" || b === "global" || OVERLAPS[a].includes(b);

export interface ShortcutCommand {
  id: string;
  label: string;
  category: string;
  scope: ShortcutScope;
  /** The default binding, if any. */
  keybinding?: Keybinding;
  /** Owned by the code editor's own keymap: shown, not editable. */
  fixed?: boolean;
  /** Only one step (no chords): the listener can't wait for a second key. */
  singleStroke?: boolean;
  /**
   * Only fires with a selection in the code editor (quick edit's ⌘K), so a
   * chord starting with the same key still works elsewhere.
   */
  whenSelection?: boolean;
  /** Where the key works, when the scope alone doesn't say ("in the editor"). */
  note?: string;
  /** Extra words the shortcut search matches. */
  keywords?: readonly string[];
}

export interface Conflict {
  command: ShortcutCommand;
  binding: Keybinding;
  /** "same": identical keys. "prefix": one is the first step of the other's chord. */
  kind: "same" | "prefix";
}

/**
 * Commands that would fight `candidate` if it were bound to `id`: identical
 * keys, or a single stroke that is the first step of a chord, in scopes that
 * can be active together.
 */
export const findConflicts = (
  commands: readonly ShortcutCommand[],
  bindingOf: (id: string) => Keybinding | null,
  id: string,
  candidate: Keybinding,
  apple: boolean,
): Conflict[] => {
  const self = commands.find((command) => command.id === id);
  if (!self) return [];
  const conflicts: Conflict[] = [];
  for (const command of commands) {
    if (command.id === id || !scopesOverlap(self.scope, command.scope)) {
      continue;
    }
    const binding = bindingOf(command.id);
    if (!binding) continue;
    if (keybindingsEqual(binding, candidate, apple)) {
      conflicts.push({ command, binding, kind: "same" });
    } else if (
      !self.whenSelection &&
      !command.whenSelection &&
      isChordPrefix(binding, candidate, apple)
    ) {
      conflicts.push({ command, binding, kind: "prefix" });
    }
  }
  return conflicts;
};

/** Every pair of commands whose current bindings conflict. */
export const allConflicts = (
  commands: readonly ShortcutCommand[],
  bindingOf: (id: string) => Keybinding | null,
  apple: boolean,
) => {
  const pairs: [string, string][] = [];
  commands.forEach((command, index) => {
    const binding = bindingOf(command.id);
    if (!binding) return;
    for (const conflict of findConflicts(
      commands,
      bindingOf,
      command.id,
      binding,
      apple,
    )) {
      const other = commands.indexOf(conflict.command);
      if (other > index) pairs.push([command.id, conflict.command.id]);
    }
  });
  return pairs;
};
