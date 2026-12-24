import { describe, expect, it, vi } from "vitest";

import { createToastFocus } from "./toast-focus";

const element = () => ({ isConnected: true, focus: vi.fn() });

describe("createToastFocus", () => {
  it("gives focus back once to where it was before the messages", () => {
    const focus = createToastFocus();
    const [composer, otherToast] = [element(), element()];
    focus.enter(composer);
    focus.enter(otherToast);
    focus.giveBack();
    focus.giveBack();
    expect(composer.focus).toHaveBeenCalledTimes(1);
    expect(otherToast.focus).not.toHaveBeenCalled();
  });

  it("leaves focus alone when it already went elsewhere", () => {
    const focus = createToastFocus();
    const composer = element();
    focus.enter(composer);
    focus.leave();
    focus.giveBack();
    expect(composer.focus).not.toHaveBeenCalled();
  });

  it("skips a place that is gone, and an old one", () => {
    const focus = createToastFocus();
    const [row, input] = [element(), element()];
    focus.enter(row);
    row.isConnected = false;
    focus.giveBack();
    expect(row.focus).not.toHaveBeenCalled();
    focus.enter(input);
    focus.giveBack();
    expect(input.focus).toHaveBeenCalledTimes(1);
  });
});
