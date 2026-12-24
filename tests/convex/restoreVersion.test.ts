import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { setup } from "./setup";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const seed = async () => {
  const { t, asOwner } = setup();
  const projectId = await asOwner.mutation(api.projects.create, {
    name: "App",
  });
  const fileId = await asOwner.mutation(api.files.createFile, {
    projectId,
    name: "a.txt",
    content: "first",
  });
  await asOwner.mutation(api.files.updateFile, {
    id: fileId,
    content: "first",
  });
  const text = () => t.run(async (ctx) => (await ctx.db.get(fileId))?.content);
  const versionWith = async (content: string) => {
    const versions = await t.run((ctx) =>
      ctx.db.query("fileVersions").collect(),
    );
    const found = versions.find((version) => version.content === content);
    if (!found) throw new Error(`No version with ${content}`);
    return found._id;
  };
  return { t, asOwner, fileId, text, versionWith };
};

it("hands back the text a restore replaced, so it can be undone", async () => {
  const { t, asOwner, fileId, text, versionWith } = await seed();
  await asOwner.mutation(api.files.updateFile, {
    id: fileId,
    content: "second",
  });
  // A change the history has not seen, like one from a pull.
  await t.run((ctx) => ctx.db.patch(fileId, { content: "third" }));
  vi.advanceTimersByTime(1_000);

  const previous = await asOwner.mutation(api.history.restoreVersion, {
    versionId: await versionWith("first"),
  });
  expect(await text()).toBe("first");
  expect(previous).toBe(await versionWith("third"));

  await asOwner.mutation(api.history.restoreVersion, { versionId: previous! });
  expect(await text()).toBe("third");
});

it("offers no way back when nothing changed", async () => {
  const { asOwner, fileId, versionWith } = await seed();
  await asOwner.mutation(api.files.updateFile, {
    id: fileId,
    content: "second",
  });
  expect(
    await asOwner.mutation(api.history.restoreVersion, {
      versionId: await versionWith("second"),
    }),
  ).toBeNull();
});
