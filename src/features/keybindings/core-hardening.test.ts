import { describe, expect, it } from "vitest";

import {
  codeFor,
  isBindingKey,
  isModifierKey,
  isValidKeybinding,
  keybindingSearchText,
} from "./core";
import { isModified, resolveKeybinding } from "./store";
import { isComposingKey } from "./use-shortcuts";

describe("binding keys", () => {
  it("rejects names that only exist on Object.prototype", () => {
    expect(isBindingKey("constructor")).toBe(false);
    expect(isBindingKey("toString")).toBe(false);
    expect(isValidKeybinding({ key: "constructor" })).toBe(false);
    expect(isValidKeybinding({ key: "K", then: { key: "__proto__" } })).toBe(
      false,
    );
    expect(codeFor("constructor")).toBe("constructor");
  });

  it("still accepts real keys", () => {
    expect(isBindingKey("K")).toBe(true);
    expect(codeFor("K")).toBe("KeyK");
  });
});

describe("overrides lookup", () => {
  it("ignores inherited properties", () => {
    expect(isModified("constructor", {})).toBe(false);
    expect(resolveKeybinding("constructor", {})).toBeNull();
    expect(isModified("file.save", { "file.save": null })).toBe(true);
  });
});

describe("modifier keys", () => {
  it("includes the OS key", () => {
    for (const name of ["Meta", "Control", "Shift", "Alt", "OS"]) {
      expect(isModifierKey(name)).toBe(true);
    }
    expect(isModifierKey("a")).toBe(false);
  });
});

describe("keybindingSearchText", () => {
  it("names Alt once off Apple", () => {
    const text = keybindingSearchText({ key: "Z", alt: true }, false);
    expect(text).not.toContain("altalt");
    expect(text).toContain("altz");
  });

  it("matches both Option and Alt on Apple", () => {
    const text = keybindingSearchText({ key: "Z", alt: true }, true);
    expect(text).toContain("opt");
    expect(text).toContain("alt");
  });
});

describe("composition", () => {
  it("treats IME keys as no shortcut", () => {
    const event = (init: Partial<KeyboardEvent>) => init as KeyboardEvent;
    expect(isComposingKey(event({ isComposing: true, keyCode: 65 }))).toBe(
      true,
    );
    expect(isComposingKey(event({ isComposing: false, keyCode: 229 }))).toBe(
      true,
    );
    expect(isComposingKey(event({ isComposing: false, keyCode: 65 }))).toBe(
      false,
    );
  });
});
