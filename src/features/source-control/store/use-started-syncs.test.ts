import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  beginSync,
  endSync,
  resumeSyncs,
  syncLinked,
  useStartedSyncs,
} from "./use-started-syncs";

const begin = () =>
  beginSync({
    projectId: "p" as never,
    operation: "push",
    owner: "acme",
    repo: "app",
    branch: "main",
    files: 1,
    headSha: null,
  });
/** What a reload, or a duplicated tab, starts with. */
const reload = () => useStartedSyncs.setState({ mine: {} });

describe("started syncs", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    useStartedSyncs.setState({ started: {}, mine: {} });
  });

  it("ends each one once", () => {
    vi.stubGlobal("navigator", {});
    const id = begin();
    expect(endSync(id)).toBe(true);
    expect(endSync(id)).toBe(false);
    expect(useStartedSyncs.getState()).toMatchObject({ started: {}, mine: {} });
  });

  it("keeps the id it was asked for with, and learns of the link", () => {
    vi.stubGlobal("navigator", {});
    const sync = {
      projectId: "p" as never,
      operation: "pull",
      owner: "acme",
      repo: "app",
      branch: "main",
      files: null,
      headSha: null,
      linking: true,
    } as const;
    expect(beginSync(sync, "mine")).toBe("mine");
    syncLinked("mine");
    syncLinked("other");
    expect(useStartedSyncs.getState().started).toMatchObject({
      mine: { linking: false },
    });
    expect(Object.keys(useStartedSyncs.getState().started)).toEqual(["mine"]);
  });

  it("goes on after a reload", async () => {
    vi.stubGlobal("navigator", {});
    const id = begin();
    reload();
    await resumeSyncs();
    expect(useStartedSyncs.getState().mine).toEqual({ [id]: true });
  });

  it("doesn't lose one to itself when the notifier mounts twice", async () => {
    let free = true;
    vi.stubGlobal("navigator", {
      locks: {
        request: async (_: string, __: object, run: () => Promise<void>) => {
          if (!free) throw new Error("held");
          free = false;
          await run();
        },
      },
    });
    const saved = { id: "saved" } as never;
    useStartedSyncs.setState({ started: { saved }, mine: {} });
    await Promise.all([resumeSyncs(), resumeSyncs()]);
    expect(useStartedSyncs.getState().mine).toEqual({ saved: true });
  });

  it("leaves it to the first tab when this one is its duplicate", async () => {
    vi.stubGlobal("navigator", {
      locks: { request: () => Promise.reject(new Error("held")) },
    });
    begin();
    reload();
    await resumeSyncs();
    expect(useStartedSyncs.getState().started).toEqual({});
  });

  it("holds its lock until the end was told", async () => {
    let held = false;
    vi.stubGlobal("navigator", {
      locks: {
        request: async (
          _name: string,
          _options: object,
          run: () => Promise<void>,
        ) => {
          held = true;
          await run();
          held = false;
        },
      },
    });
    const id = begin();
    expect(held).toBe(true);
    endSync(id);
    await vi.waitFor(() => expect(held).toBe(false));
  });
});
