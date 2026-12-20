import { describe, expect, it } from "vitest";

import {
  editDistance,
  matchesSettingsQuery,
} from "@/features/settings/lib/settings-search";

describe("editDistance", () => {
  it("counts inserts, deletes and swaps", () => {
    expect(editDistance("minmap", "minimap")).toBe(1);
    expect(editDistance("tehme", "theme")).toBe(1);
    expect(editDistance("font", "font")).toBe(0);
  });
});

describe("matchesSettingsQuery", () => {
  const editor = "Editor font size tab word wrap minimap line numbers delay";

  it("matches prefixes and substrings", () => {
    expect(matchesSettingsQuery(editor, "min")).toBe(true);
    expect(matchesSettingsQuery(editor, "MINIMAP")).toBe(true);
    expect(matchesSettingsQuery(editor, "numb")).toBe(true);
  });

  it("forgives a small typo", () => {
    expect(matchesSettingsQuery(editor, "minmap")).toBe(true);
    expect(matchesSettingsQuery(editor, "mnimap")).toBe(true);
    expect(matchesSettingsQuery(editor, "maxmap")).toBe(false);
    expect(matchesSettingsQuery("Color theme", "tehme")).toBe(true);
    expect(matchesSettingsQuery(editor, "linenumbres")).toBe(false);
  });

  it("needs every word to match", () => {
    expect(matchesSettingsQuery(editor, "line numbers")).toBe(true);
    expect(matchesSettingsQuery(editor, "line budget")).toBe(false);
  });

  it("does not match short words loosely or empty queries", () => {
    expect(matchesSettingsQuery(editor, "tax")).toBe(false);
    expect(matchesSettingsQuery(editor, "   ")).toBe(false);
  });
});
