import { beforeEach, describe, expect, it, vi } from "vitest";

import { usePageCheckStore } from "./use-page-check-store";

vi.mock("../lib/axe-source", () => ({ default: "axe" }));

const store = usePageCheckStore.getState;

describe("a check of the previewed page", () => {
  const send = vi.fn();
  beforeEach(() => {
    send.mockReset();
    store().connect(send);
  });
  const answer = (id: number) =>
    store().finish({
      source: "flint-preview",
      type: "checked",
      id,
      path: "/",
      issues: [],
      metrics: null,
      failed: [],
    } as never);

  it("fails at once when the page reloads itself, and can be run again", async () => {
    await store().check();
    const { id } = send.mock.calls[0][0];
    store().pageLoaded();
    expect(store().status).toBe("failed");
    // Whatever the old page still says is not of this one.
    answer(id);
    expect(store().status).toBe("failed");
    await store().check();
    expect(store().status).toBe("checking");
    answer(send.mock.calls[1][0].id);
    expect(store().status).toBe("done");
  });

  it("keeps finished results over a reload", async () => {
    await store().check();
    answer(send.mock.calls[0][0].id);
    store().pageLoaded();
    expect(store().status).toBe("done");
  });
});
