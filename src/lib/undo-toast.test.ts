import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { toastUndo, UNDO_MS } from "./undo-toast";

const pressUndo = async () => {
  toast.mock.calls[0][1].action.onClick();
  await new Promise((resolve) => setTimeout(resolve));
};

describe("toastUndo", () => {
  beforeEach(() => vi.clearAllMocks());

  it("offers Undo long enough to use it", async () => {
    const undo = vi.fn();
    toastUndo("Thread deleted", undo);
    expect(toast).toHaveBeenCalledWith(
      "Thread deleted",
      expect.objectContaining({ duration: UNDO_MS }),
    );
    expect(undo).not.toHaveBeenCalled();
    await pressUndo();
    expect(undo).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ["rejects", () => Promise.reject(new ConvexError("Thread not found"))],
    [
      "throws",
      () => {
        throw new ConvexError("Thread not found");
      },
    ],
  ])("says why when the undo %s", async (_, undo) => {
    toastUndo("Thread deleted", undo);
    await pressUndo();
    expect(toast.error).toHaveBeenCalledWith("Couldn't undo that", {
      description: "Thread not found",
    });
  });
});
