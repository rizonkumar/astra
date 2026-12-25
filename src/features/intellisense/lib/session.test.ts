import { describe, expect, it, vi } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { TsRequest } from "./protocol";
import { IntelSession, type IntelPort, type ProjectFile } from "./session";

const id = (name: string) => name as Id<"files">;
const project = (files: Record<string, string>) =>
  new Map<string, ProjectFile>(
    Object.entries(files).map(([path, text]) => [path, { id: id(path), text }]),
  );

const create = () => {
  const requests: TsRequest[] = [];
  const port: IntelPort = {
    postMessage: (message) => requests.push(message),
    terminate: vi.fn(),
    onmessage: null,
    onerror: null,
  };
  const session = new IntelSession("p" as Id<"projects">, port);
  /** The files sent since the last call. */
  const sent = () =>
    requests.splice(0).flatMap(({ args }) => args[0] as object[]);
  return { session, port, sent, requests };
};

describe("IntelSession", () => {
  it("sends only what changed", () => {
    const { session, sent } = create();
    session.setProject(project({ "a.ts": "1", "b.ts": "2" }));
    expect(sent()).toHaveLength(2);
    session.setProject(project({ "a.ts": "1", "c.ts": "3" }));
    expect(sent()).toEqual([
      { path: "b.ts", text: null },
      { path: "c.ts", text: "3" },
    ]);
  });

  it("lets an open editor own its file's text", () => {
    const { session, sent } = create();
    session.setProject(project({ "a.ts": "saved" }));
    sent();
    const release = session.hold(id("a.ts"));
    expect(session.sync(id("a.ts"), "typed")).toBe("a.ts");
    expect(sent()).toEqual([{ path: "a.ts", text: "typed" }]);
    session.setProject(project({ "a.ts": "older save" }));
    expect(sent()).toEqual([]);

    // Closing keeps the typed text until a newer save arrives.
    release();
    session.setProject(project({ "a.ts": "older save" }));
    expect(sent()).toEqual([]);
    session.setProject(project({ "a.ts": "agent edit" }));
    expect(sent()).toEqual([{ path: "a.ts", text: "agent edit" }]);
  });

  it("knows whose copy of the files it has", () => {
    const { session, sent } = create();
    session.setProject(project({ "a.ts": "main" }));
    expect(session.branchId).toBeNull();
    sent();
    session.setProject(project({ "a.ts": "branch" }), "b" as Id<"branches">);
    expect(session.branchId).toBe("b");
    expect(sent()).toEqual([{ path: "a.ts", text: "branch" }]);
  });

  it("says once when it has the files, even when there are none", () => {
    const { session, sent } = create();
    const changed = vi.fn();
    session.subscribe(changed);
    expect(session.hasProject).toBe(false);
    session.setProject(project({}));
    session.setProject(project({}));
    expect(session.hasProject).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
    session.setProject(project({}), "b" as Id<"branches">);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(sent()).toEqual([]);
  });

  it("follows a rename", () => {
    const { session } = create();
    session.setProject(new Map([["a.ts", { id: id("1"), text: "x" }]]));
    session.setProject(new Map([["b.ts", { id: id("1"), text: "x" }]]));
    expect(session.pathOf(id("1"))).toBe("b.ts");
    expect(session.fileAt("a.ts")).toBeNull();
  });

  it("keeps an open editor's unsaved text when its file is renamed", () => {
    const { session, sent } = create();
    session.setProject(new Map([["a.ts", { id: id("1"), text: "saved" }]]));
    session.hold(id("1"));
    session.sync(id("1"), "typed");
    sent();
    session.setProject(new Map([["b.ts", { id: id("1"), text: "saved" }]]));
    expect(sent()).toEqual([
      { path: "a.ts", text: null },
      { path: "b.ts", text: "typed" },
    ]);
  });

  it("matches answers to requests and rejects them when it closes", async () => {
    const { session, port, requests } = create();
    const first = session.call("neededPackages");
    const second = session.call("neededPackages");
    const answer = (index: number, result: unknown) =>
      port.onmessage?.({
        data: { id: requests[index].id, ok: true, result },
      } as MessageEvent);
    answer(1, ["b"]);
    await expect(second).resolves.toEqual(["b"]);
    session.dispose();
    await expect(first).rejects.toThrow("closed");
    await expect(session.call("neededPackages")).rejects.toThrow("closed");
    expect(port.terminate).toHaveBeenCalled();
  });
});
