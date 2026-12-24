import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  startSync: vi.fn(),
  getBranchHead: vi.fn(),
  mutation: vi.fn(),
  hasFiles: false,
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: "u1" }),
}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/api/rate-limit", () => ({
  RATE_LIMITS: {},
  createRateLimiter: () => () => undefined,
  sharedRateLimiter: () => async () => undefined,
}));
vi.mock("@/lib/api/github", async () => {
  const { z } = await import("zod");
  return {
    ownerSchema: z.string(),
    createBranchRef: vi.fn(),
    requireReadOctokit: async () => ({ octokit: {}, access: "user" }),
  };
});
vi.mock("@/lib/convex-server", () => ({
  convex: {
    mutation: mocks.mutation,
    query: async () => Object.assign([], { rows: [] }),
    action: async () => ({ hasFiles: mocks.hasFiles, changes: [] }),
  },
  getInternalKey: () => "internal",
}));
vi.mock("@/features/source-control/server/repo", () => ({
  getBranchHead: mocks.getBranchHead,
}));
vi.mock("@/features/source-control/server/start-sync", () => ({
  startSync: mocks.startSync,
}));
vi.mock("@/features/source-control/server/github", () => ({
  isGithubStatus: () => false,
  requireOwnedProject: async () => ({ name: "Shop" }),
  requireConnectedProject: async () => ({
    git: { owner: "acme", repo: "app", branch: "main", headSha: "old" },
  }),
  requireUserOctokit: async () => ({
    rest: {
      repos: {
        createForAuthenticatedUser: async () => ({
          data: {
            owner: { login: "Acme" },
            name: "new",
            default_branch: "dev",
          },
        }),
      },
    },
  }),
  withGithub: (run: () => unknown) => run(),
}));

import { POST as branches } from "@/app/api/git/branches/route";
import { POST as connect } from "@/app/api/git/connect/route";

const post = async (route: typeof connect, body: object) => {
  const response = await route(
    new Request("https://flint.test/api/git", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: "p1", syncId: "mine", ...body }),
    }),
  );
  return { status: response.status, body: await response.json() };
};
const existing = { mode: "existing", owner: "acme", repo: "app" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.startSync.mockResolvedValue(undefined);
  mocks.hasFiles = false;
  mocks.getBranchHead.mockResolvedValue({ sha: "s" });
});

describe("connecting a repository", () => {
  it("answers with the pull it started, under the tab's id", async () => {
    expect(await post(connect, { ...existing, branch: "main" })).toEqual({
      status: 200,
      body: {
        ok: true,
        sync: { operation: "pull", owner: "acme", repo: "app", branch: "main" },
      },
    });
    expect(mocks.startSync).toHaveBeenCalledWith(
      expect.objectContaining({ syncId: "mine" }),
    );
  });

  it("names the repository and branch that GitHub made", async () => {
    mocks.hasFiles = true;
    const { body } = await post(connect, {
      mode: "create",
      name: "new",
      private: true,
    });
    expect(body.sync).toEqual({
      operation: "push",
      owner: "Acme",
      repo: "new",
      branch: "dev",
    });
  });

  it("names the new branch the files are pushed to", async () => {
    mocks.hasFiles = true;
    const { body } = await post(connect, {
      ...existing,
      branch: "main",
      strategy: "push-branch",
      newBranch: "flint/shop",
    });
    expect(body.sync).toMatchObject({
      operation: "push",
      branch: "flint/shop",
    });
  });

  it("says when there was nothing to push or pull", async () => {
    mocks.getBranchHead.mockResolvedValue(null);
    expect((await post(connect, { ...existing, branch: "main" })).body).toEqual(
      { ok: true, sync: null },
    );
    expect(mocks.startSync).not.toHaveBeenCalled();
  });

  it("starts nothing before the user chose which files to keep", async () => {
    mocks.hasFiles = true;
    const { status } = await post(connect, { ...existing, branch: "main" });
    expect(status).toBe(409);
    expect(mocks.startSync).not.toHaveBeenCalled();
    expect(mocks.mutation).not.toHaveBeenCalled();
  });
});

describe("changing branches", () => {
  it("pulls under the tab's id on a switch only", async () => {
    const run = async (action: string, name: string) =>
      (await post(branches, { action, name })).body.syncing;
    expect(await run("create", "feature")).toBe(false);
    expect(await run("switch", "main")).toBe(false);
    expect(mocks.startSync).not.toHaveBeenCalled();
    expect(await run("switch", "next")).toBe(true);
    expect(mocks.startSync).toHaveBeenCalledWith(
      expect.objectContaining({ syncId: "mine" }),
    );
  });
});
