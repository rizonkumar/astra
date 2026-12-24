import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  discardUnsaved,
  hasUnsavedChanges,
  leaveUnsaved,
  useUnsavedStore,
} from "./unsaved-changes";

const edit = () =>
  useUnsavedStore.setState({
    forms: { a: { place: "settings", note: "The skill isn't saved." } },
  });

describe("leaving a form with edits", () => {
  beforeEach(() => useUnsavedStore.setState({ forms: {}, asking: null }));

  it("leaves right away when nothing would be lost", () => {
    const leave = vi.fn();
    leaveUnsaved("settings", leave);
    expect(leave).toHaveBeenCalledOnce();
  });

  it("asks first, and leaves once the edits are discarded", () => {
    edit();
    const leave = vi.fn();
    leaveUnsaved("settings", leave);
    expect(leave).not.toHaveBeenCalled();
    expect(useUnsavedStore.getState().asking?.note).toBe(
      "The skill isn't saved.",
    );
    discardUnsaved()?.();
    expect(leave).toHaveBeenCalledOnce();
    expect(hasUnsavedChanges("settings")).toBe(false);
  });

  it("doesn't ask about a form in another dialog", () => {
    edit();
    const leave = vi.fn();
    leaveUnsaved("schedules", leave);
    expect(leave).toHaveBeenCalledOnce();
    expect(hasUnsavedChanges("settings")).toBe(true);
  });
});
