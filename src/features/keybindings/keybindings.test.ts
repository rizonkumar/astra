import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { allConflicts, findConflicts, type ShortcutCommand } from "./conflicts";
import {
  formatKeybinding,
  isChordPrefix,
  isValidKeybinding,
  keybindingSearchText,
  keybindingsEqual,
  matchesKeybinding,
  matchesThen,
  normalizeKeyQuery,
  strokeFromEvent,
  type Keybinding,
} from "./core";
import { COMMANDS, defaultKeybinding, getCommand } from "./registry";
import { getKeybinding, isRecordingKeys, useKeybindingStore } from "./store";

const key = (
  code: string,
  mods: Partial<Record<"meta" | "ctrl" | "shift" | "alt", boolean>> = {},
) => ({
  code,
  key: code.replace(/^Key|^Digit/, "").toLowerCase(),
  metaKey: Boolean(mods.meta),
  ctrlKey: Boolean(mods.ctrl),
  shiftKey: Boolean(mods.shift),
  altKey: Boolean(mods.alt),
});

describe("matching", () => {
  it("maps ⌘ to Ctrl off Apple platforms", () => {
    const binding: Keybinding = { key: "B", mod: true };
    expect(matchesKeybinding(key("KeyB", { meta: true }), binding, true)).toBe(
      true,
    );
    expect(matchesKeybinding(key("KeyB", { ctrl: true }), binding, true)).toBe(
      false,
    );
    expect(matchesKeybinding(key("KeyB", { ctrl: true }), binding, false)).toBe(
      true,
    );
  });

  it("needs exact modifiers", () => {
    const binding: Keybinding = { key: "P", mod: true, shift: true };
    expect(matchesKeybinding(key("KeyP", { meta: true }), binding, true)).toBe(
      false,
    );
    expect(
      matchesKeybinding(
        key("KeyP", { meta: true, shift: true }),
        binding,
        true,
      ),
    ).toBe(true);
  });

  it("accepts an unmodified chord step with ⌘ still held (⌘K ⌘T)", () => {
    const binding: Keybinding = { key: "K", mod: true, then: { key: "T" } };
    expect(matchesThen(key("KeyT"), binding, true)).toBe(true);
    expect(matchesThen(key("KeyT", { meta: true }), binding, true)).toBe(true);
    expect(matchesThen(key("KeyT", { shift: true }), binding, true)).toBe(
      false,
    );
  });
});

describe("recording", () => {
  it("turns a key press into a stroke and skips lone modifiers", () => {
    expect(
      strokeFromEvent({ ...key("KeyK", { meta: true }), key: "k" }, true),
    ).toEqual({ key: "K", mod: true });
    expect(
      strokeFromEvent({ ...key("KeyK", { ctrl: true }), key: "k" }, false),
    ).toEqual({ key: "K", mod: true });
    expect(
      strokeFromEvent(
        { ...key("MetaLeft", { meta: true }), key: "Meta" },
        true,
      ),
    ).toBeNull();
    expect(strokeFromEvent({ ...key("Enter"), key: "Enter" }, true)).toBeNull();
    expect(
      strokeFromEvent({ ...key("Period", { meta: true }), key: "." }, true),
    ).toEqual({ key: ".", mod: true });
    const space = { ...key("Space", { shift: true }), key: " " };
    expect(strokeFromEvent(space, true)).toBeNull();
    expect(strokeFromEvent({ ...space, metaKey: true }, true)).toEqual({
      key: "Space",
      mod: true,
      shift: true,
    });
  });
});

describe("display", () => {
  const chord: Keybinding = {
    key: "K",
    mod: true,
    then: { key: "T", mod: true },
  };
  it("uses symbols on Apple and words elsewhere", () => {
    expect(formatKeybinding({ key: "P", mod: true, shift: true }, true)).toBe(
      "⇧⌘P",
    );
    expect(formatKeybinding({ key: "P", mod: true, shift: true }, false)).toBe(
      "Ctrl+Shift+P",
    );
    expect(formatKeybinding(chord, true)).toBe("⌘K ⌘T");
    expect(formatKeybinding(chord, false)).toBe("Ctrl+K Ctrl+T");
    expect(formatKeybinding({ key: "W", alt: true }, false)).toBe("Alt+W");
  });

  it("is searchable by symbols or words", () => {
    const text = keybindingSearchText({ key: "B", mod: true }, true);
    expect(text).toContain(normalizeKeyQuery("⌘B"));
    expect(text).toContain(normalizeKeyQuery("cmd+b"));
    expect(text).toContain(normalizeKeyQuery("Command B"));
  });
});

it("folds with keys that a selection doesn't give to quick edit", () => {
  const quickEdit = defaultKeybinding("editor.quickEdit")!;
  for (const id of ["editor.foldAll", "editor.unfoldAll"]) {
    const binding = defaultKeybinding(id)!;
    expect(isChordPrefix(quickEdit, binding, true)).toBe(false);
  }
});

describe("conflicts", () => {
  const commands: ShortcutCommand[] = [
    {
      id: "a",
      label: "A",
      category: "X",
      scope: "editor",
      keybinding: { key: "B", mod: true },
    },
    {
      id: "b",
      label: "B",
      category: "X",
      scope: "agent",
      keybinding: { key: "B", mod: true },
    },
    {
      id: "chord",
      label: "Chord",
      category: "X",
      scope: "editor",
      keybinding: { key: "K", mod: true, then: { key: "Z" } },
    },
    {
      id: "quick",
      label: "Quick",
      category: "X",
      scope: "codeEditor",
      whenSelection: true,
      keybinding: { key: "K", mod: true },
    },
    { id: "global", label: "Global", category: "X", scope: "global" },
  ];
  const bindingOf = (id: string) =>
    commands.find((command) => command.id === id)?.keybinding ?? null;

  it("ignores scopes that are never active together", () => {
    expect(allConflicts(commands, bindingOf, true)).toEqual([]);
  });

  it("finds identical keys in overlapping scopes", () => {
    const found = findConflicts(
      commands,
      bindingOf,
      "global",
      { key: "B", mod: true },
      true,
    );
    expect(found.map((conflict) => conflict.command.id)).toEqual(["a", "b"]);
    expect(found.every((conflict) => conflict.kind === "same")).toBe(true);
  });

  it("finds a single key that starts another command's chord", () => {
    const found = findConflicts(
      commands,
      bindingOf,
      "a",
      { key: "K", mod: true },
      true,
    );
    expect(
      found.map((conflict) => [conflict.command.id, conflict.kind]),
    ).toEqual([
      ["chord", "prefix"],
      // Quick edit's ⌘K is still the same key; only the chord prefix is exempt.
      ["quick", "same"],
    ]);
  });

  it("treats ⌘K T and ⌘K ⌘T as the same chord", () => {
    const found = findConflicts(
      commands,
      bindingOf,
      "a",
      { key: "K", mod: true, then: { key: "Z", mod: true } },
      true,
    );
    expect(found).toMatchObject([{ command: { id: "chord" }, kind: "same" }]);
  });

  it("knows ⌃G and ⌘G differ on Apple but not elsewhere", () => {
    const ctrlG: Keybinding = { key: "G", ctrl: true };
    const modG: Keybinding = { key: "G", mod: true };
    expect(keybindingsEqual(ctrlG, modG, true)).toBe(false);
    expect(keybindingsEqual(ctrlG, modG, false)).toBe(true);
  });
});

describe("registry", () => {
  it("lists workbench actions and the shortcuts outside the IDE", () => {
    for (const id of [
      "view.togglePanel",
      "theme.pick",
      "agentLayout.newThread",
      "dashboard.newProject",
      "modelPicker.favorite1",
      "composer.cycleMode",
    ]) {
      expect(getCommand(id), id).toBeDefined();
    }
    expect(defaultKeybinding("theme.pick")).toEqual({
      key: "K",
      mod: true,
      then: { key: "T" },
    });
  });

  it("has unique ids and no conflicting defaults on any platform", () => {
    const ids = COMMANDS.map((command) => command.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const apple of [true, false]) {
      expect(allConflicts(COMMANDS, defaultKeybinding, apple)).toEqual([]);
    }
  });

  it("only stores valid default bindings", () => {
    for (const command of COMMANDS) {
      if (command.keybinding) {
        expect(isValidKeybinding(command.keybinding), command.id).toBe(true);
      }
    }
  });
});

describe("store", () => {
  beforeEach(() => useKeybindingStore.getState().resetAll());

  it("overrides, removes and resets a binding", () => {
    const { setBinding, reset } = useKeybindingStore.getState();
    setBinding("view.togglePanel", { key: "J", mod: true, shift: true });
    expect(getKeybinding("view.togglePanel")).toEqual({
      key: "J",
      mod: true,
      shift: true,
    });

    setBinding("view.togglePanel", null);
    expect(getKeybinding("view.togglePanel")).toBeNull();
    expect("view.togglePanel" in useKeybindingStore.getState().overrides).toBe(
      true,
    );

    reset("view.togglePanel");
    expect(getKeybinding("view.togglePanel")).toEqual({ key: "J", mod: true });
  });

  it("drops an override that equals the default", () => {
    const { setBinding } = useKeybindingStore.getState();
    setBinding("view.togglePanel", { key: "J", mod: true });
    expect(useKeybindingStore.getState().overrides).toEqual({});
  });

  it("swaps two bindings at once and never edits fixed commands", () => {
    const { setBindings } = useKeybindingStore.getState();
    setBindings({
      "view.toggleFiles": { key: "J", mod: true },
      "view.togglePanel": { key: "B", mod: true },
      "editor.find": { key: "Q", mod: true },
    });
    expect(getKeybinding("view.toggleFiles")).toEqual({ key: "J", mod: true });
    expect(getKeybinding("view.togglePanel")).toEqual({ key: "B", mod: true });
    expect(getKeybinding("editor.find")).toEqual({ key: "F", mod: true });
    expect(allConflicts(COMMANDS, getKeybinding, true)).toEqual([]);
  });
});

describe("defaults", () => {
  it("keep VS Code's ⌘B for the sidebar and ⌘J for the panel", () => {
    expect(defaultKeybinding("view.toggleFiles")).toEqual({
      key: "B",
      mod: true,
    });
    expect(defaultKeybinding("view.togglePanel")).toEqual({
      key: "J",
      mod: true,
    });
  });
});

describe("isRecordingKeys", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const focus = (attributes: string[]) =>
    vi.stubGlobal("document", {
      activeElement: {
        hasAttribute: (name: string) => attributes.includes(name),
      },
    });

  it("follows focus on a key recorder, so it can't go stale", () => {
    expect(isRecordingKeys()).toBe(false);
    focus(["data-key-recorder"]);
    expect(isRecordingKeys()).toBe(true);
    focus([]);
    expect(isRecordingKeys()).toBe(false);
  });
});
