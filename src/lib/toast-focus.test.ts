import { describe, expect, it, vi } from "vitest";

import { createToastFocus, letMessagesTakeFocus } from "./toast-focus";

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

describe("letMessagesTakeFocus", () => {
  const place = (inMessages: boolean) => ({
    closest: () => (inMessages ? {} : null),
  });
  const message = place(true);
  const field = place(false);
  const behind = place(false);

  const send = (
    target: EventTarget,
    type: string,
    fields: Record<string, unknown>,
  ) => {
    const event = new Event(type, { cancelable: true });
    for (const [name, value] of Object.entries(fields)) {
      Object.defineProperty(event, name, { value });
    }
    target.dispatchEvent(event);
    return event;
  };

  const setUp = () => {
    const doc = Object.assign(new EventTarget(), {
      activeElement: field as unknown,
    });
    const win = new EventTarget();
    const react = vi.fn();
    const trap = vi.fn();
    doc.addEventListener("focusout", react);
    const stop = letMessagesTakeFocus(doc, win);
    // A dialog's focus trap, added when it opens.
    doc.addEventListener("focusin", trap);
    doc.addEventListener("focusout", trap);
    return { doc, win, react, trap, stop };
  };

  it("keeps a dialog's focus trap out of a move into the messages", () => {
    const { doc, react, trap } = setUp();
    send(doc, "focusout", { target: field, relatedTarget: message });
    send(doc, "focusin", { target: message, relatedTarget: field });
    expect(trap).not.toHaveBeenCalled();
    expect(react).toHaveBeenCalledTimes(1);
  });

  it("leaves every other move to the trap, also one out of the messages", () => {
    const { doc, trap } = setUp();
    send(doc, "focusout", { target: message, relatedTarget: behind });
    send(doc, "focusin", { target: behind, relatedTarget: message });
    expect(trap).toHaveBeenCalledTimes(2);
  });

  it("handles Escape only while focus is in the messages", () => {
    const { doc, win } = setUp();
    expect(send(win, "keydown", { key: "Escape" }).defaultPrevented).toBe(
      false,
    );
    doc.activeElement = message;
    expect(send(win, "keydown", { key: "Escape" }).defaultPrevented).toBe(true);
    expect(send(win, "keydown", { key: "Tab" }).defaultPrevented).toBe(false);
  });

  it("stops", () => {
    const { doc, trap, stop } = setUp();
    stop();
    send(doc, "focusin", { target: message });
    expect(trap).toHaveBeenCalledTimes(1);
  });
});
