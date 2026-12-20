import { describe, expect, it } from "vitest";

import {
  DEFAULT_EDITOR_PREFERENCES,
  mergeSavedPreferences,
} from "@/features/editor/store/use-editor-preferences";

describe("mergeSavedPreferences", () => {
  it("keeps valid saved choices", () => {
    const merged = mergeSavedPreferences(
      { minimapRender: "text", minimapSize: "fit", minimapSlider: "always" },
      DEFAULT_EDITOR_PREFERENCES,
    );
    expect(merged.minimapRender).toBe("text");
    expect(merged.minimapSize).toBe("fit");
    expect(merged.minimapSlider).toBe("always");
  });

  it("puts unknown choices back to their defaults", () => {
    const merged = mergeSavedPreferences(
      { minimapRender: "characters", minimapSize: 3, fontSize: 16 },
      DEFAULT_EDITOR_PREFERENCES,
    );
    expect(merged.minimapRender).toBe("blocks");
    expect(merged.minimapSize).toBe("proportional");
    expect(merged.fontSize).toBe(16);
  });

  it("fills in choices missing from an older save", () => {
    const merged = mergeSavedPreferences(
      { minimap: false },
      DEFAULT_EDITOR_PREFERENCES,
    );
    expect(merged.minimap).toBe(false);
    expect(merged.minimapRender).toBe("blocks");
  });
});
