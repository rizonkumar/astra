import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getDoc, readFile, seedProject, writeFile } from "./seed";
import { setup } from "./setup";

type Env = ReturnType<typeof setup>;

const share = async (env: Env, files: Record<string, string>) => {
  const projectId = await seedProject(env, files);
  const token = await env.asOwner.mutation(api.sharing.enable, { projectId });
  return { projectId, token };
};

const fileId = (env: Env, projectId: Id<"projects">, name: string) =>
  env.t.run(async (ctx) => {
    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    return files.find((file) => file.name === name)!._id;
  });

const SECRET = {
  ".env": "KEY=1",
  "app/.env.local": "KEY=2",
  ".aws/credentials": "KEY=3",
};

describe("share links and secrets", () => {
  it("shows and serves everything but files that may hold secrets", async () => {
    const env = setup();
    const { projectId, token } = await share(env, {
      ...SECRET,
      ".env.example": "KEY=",
      "app/page.ts": "page",
    });
    const shared = await env.t.query(api.sharing.getShared, { token });
    expect(shared!.entries.map((entry) => entry.name).sort()).toEqual([
      ".env.example",
      "app",
      "page.ts",
    ]);
    for (const name of [".env", ".env.local", "credentials"]) {
      const id = await fileId(env, projectId, name);
      expect(
        await env.t.query(api.sharing.getSharedFile, { token, fileId: id }),
      ).toBeNull();
    }
  });

  it("leaves them out of a clone and says so", async () => {
    const env = setup();
    const { token } = await share(env, { ...SECRET, "app/page.ts": "page" });
    const clone = await env.asStranger.mutation(api.sharing.cloneShared, {
      token,
    });
    expect(clone).toMatchObject({
      done: true,
      note: "Left out 3 secret files (like .env).",
    });
    expect(await readFile(env, clone.projectId, "app/page.ts")).toBe("page");
    expect(await readFile(env, clone.projectId, ".env")).toBeNull();
    expect(await readFile(env, clone.projectId, "app/.env.local")).toBeNull();
  });
});

describe("cloning a large project", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const seedLarge = async (env: Env) => {
    const shared = await share(env, {});
    for (let index = 0; index < 450; index++) {
      await writeFile(env, shared.projectId, `src/f${index}.ts`, `${index}`);
    }
    return shared;
  };

  it("copies every file, the rest in the background", async () => {
    const env = setup();
    const { token } = await seedLarge(env);
    const { projectId, done } = await env.asStranger.mutation(
      api.sharing.cloneShared,
      { token },
    );
    expect(done).toBe(false);
    expect((await getDoc(env, projectId))?.importStatus).toBe("importing");
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await getDoc(env, projectId))?.importStatus).toBeUndefined();
    expect(await readFile(env, projectId, "src/f449.ts")).toBe("449");
  });

  it("stops with a note when sharing is turned off meanwhile", async () => {
    const env = setup();
    const source = await seedLarge(env);
    const { projectId } = await env.asStranger.mutation(
      api.sharing.cloneShared,
      { token: source.token },
    );
    await env.asOwner.mutation(api.sharing.disable, {
      projectId: source.projectId,
    });
    await env.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await getDoc(env, projectId))?.importError).toMatch(
      /turned off before every file/,
    );
  });
});
