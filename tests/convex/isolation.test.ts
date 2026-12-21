import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { seedProject } from "./seed";
import { OWNER, setup } from "./setup";

const KEY = "test-internal-key";

beforeEach(() => {
  vi.stubEnv("FLINT_CONVEX_INTERNAL_KEY", KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sharing", () => {
  it("lets only the owner turn a link on, read its status or revoke it", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": "secret" });

    await expect(
      env.asStranger.mutation(api.sharing.enable, { projectId }),
    ).rejects.toThrow();
    await expect(
      env.t.mutation(api.sharing.enable, { projectId }),
    ).rejects.toThrow();

    const token = await env.asOwner.mutation(api.sharing.enable, { projectId });
    await expect(
      env.asStranger.query(api.sharing.getStatus, { projectId }),
    ).rejects.toThrow();
    await expect(
      env.asStranger.mutation(api.sharing.disable, { projectId }),
    ).rejects.toThrow();
    // The stranger's failed revoke left the link working.
    expect(await env.t.query(api.sharing.getShared, { token })).not.toBeNull();
  });

  it("keeps the token on re-enable and stops serving once revoked", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": "x" });
    const token = await env.asOwner.mutation(api.sharing.enable, { projectId });
    expect(await env.asOwner.mutation(api.sharing.enable, { projectId })).toBe(
      token,
    );

    await env.asOwner.mutation(api.sharing.disable, { projectId });
    expect(await env.t.query(api.sharing.getShared, { token })).toBeNull();
    const fresh = await env.asOwner.mutation(api.sharing.enable, { projectId });
    expect(fresh).not.toBe(token);
  });

  it("serves the tree without contents, and only files of the shared project", async () => {
    const env = setup();
    const shared = await seedProject(env, { "a.txt": "shared text" });
    const other = await seedProject(env, { "b.txt": "private text" });
    const token = await env.asOwner.mutation(api.sharing.enable, {
      projectId: shared,
    });

    const tree = await env.t.query(api.sharing.getShared, { token });
    expect(JSON.stringify(tree)).not.toContain("shared text");
    const [entry] = tree!.entries;
    const file = await env.t.query(api.sharing.getSharedFile, {
      token,
      fileId: entry._id,
    });
    expect(file).toMatchObject({ name: "a.txt", content: "shared text" });

    const otherFile = await env.t.run(async (ctx) =>
      ctx.db
        .query("files")
        .withIndex("by_project", (q) => q.eq("projectId", other))
        .first(),
    );
    expect(
      await env.t.query(api.sharing.getSharedFile, {
        token,
        fileId: otherFile!._id,
      }),
    ).toBeNull();
  });

  it("answers a guessed or malformed token with null", async () => {
    const env = setup();
    expect(
      await env.t.query(api.sharing.getShared, { token: "nope" }),
    ).toBeNull();
    expect(await env.t.query(api.sharing.getShared, { token: "" })).toBeNull();
  });
});

describe("settings", () => {
  it("never returns encrypted keys to the signed-in user, and needs sign-in", async () => {
    const env = setup();
    await env.t.mutation(api.settings.upsertKeyForServer, {
      internalKey: KEY,
      ownerId: OWNER,
      provider: "openai",
      encryptedKey: "v1:iv:cipher:tag",
      hint: "abcd",
    });

    const settings = await env.asOwner.query(api.settings.get, {});
    expect(settings.keys).toEqual([
      expect.objectContaining({ provider: "openai", hint: "abcd" }),
    ]);
    expect(JSON.stringify(settings)).not.toContain("cipher");
    await expect(env.t.query(api.settings.get, {})).rejects.toThrow();

    // Another user sees none of it.
    expect((await env.asStranger.query(api.settings.get, {})).keys).toEqual([]);
  });

  it("serves encrypted keys only to trusted server code", async () => {
    const env = setup();
    await expect(
      env.t.query(api.settings.getForServer, {
        internalKey: "wrong",
        ownerId: OWNER,
      }),
    ).rejects.toThrow();
    await expect(
      env.asOwner.query(api.settings.getForServer, {
        internalKey: "wrong",
        ownerId: OWNER,
      }),
    ).rejects.toThrow();
  });

  it("refuses an oversized key payload", async () => {
    const env = setup();
    await expect(
      env.t.mutation(api.settings.upsertKeyForServer, {
        internalKey: KEY,
        ownerId: OWNER,
        provider: "openai",
        encryptedKey: "x".repeat(100_000),
        hint: "abcd",
      }),
    ).rejects.toThrow();
  });

  it("removes only the caller's own key", async () => {
    const env = setup();
    for (const ownerId of [OWNER, "user_stranger"]) {
      await env.t.mutation(api.settings.upsertKeyForServer, {
        internalKey: KEY,
        ownerId,
        provider: "openai",
        encryptedKey: "v1:a:b:c",
        hint: "abcd",
      });
    }
    await env.asStranger.mutation(api.settings.removeKey, {
      provider: "openai",
    });
    expect((await env.asOwner.query(api.settings.get, {})).keys).toHaveLength(
      1,
    );
    expect((await env.asStranger.query(api.settings.get, {})).keys).toEqual([]);
  });
});

describe("deployments", () => {
  it("keeps deploy tokens per user and never exposes them", async () => {
    const env = setup();
    await env.t.mutation(api.deployments.upsertTokenForServer, {
      internalKey: KEY,
      ownerId: OWNER,
      target: "vercel",
      encryptedToken: "v1:iv:cipher:tag",
      hint: "wxyz",
    });

    const mine = await env.asOwner.query(api.deployments.tokens, {});
    expect(mine).toEqual([expect.objectContaining({ target: "vercel" })]);
    expect(JSON.stringify(mine)).not.toContain("cipher");
    expect(await env.asStranger.query(api.deployments.tokens, {})).toEqual([]);

    // The stranger removing "their" vercel token leaves the owner's alone.
    await env.asStranger.mutation(api.deployments.removeToken, {
      target: "vercel",
    });
    expect(await env.asOwner.query(api.deployments.tokens, {})).toHaveLength(1);
  });

  it("serves the encrypted token only with the internal key", async () => {
    const env = setup();
    await expect(
      env.asOwner.query(api.deployments.getTokenForServer, {
        internalKey: "wrong",
        ownerId: OWNER,
        target: "vercel",
      }),
    ).rejects.toThrow();
  });

  it("lists deploys only to the project's owner", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    expect(
      await env.asOwner.query(api.deployments.list, { projectId }),
    ).toEqual([]);
    await expect(
      env.asStranger.query(api.deployments.list, { projectId }),
    ).rejects.toThrow();
  });
});
