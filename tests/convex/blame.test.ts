import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api } from "../../convex/_generated/api";
import { blameOf, type BlameStep } from "../../convex/lib/blame";
import { OWNER, setup } from "./setup";

const FRIEND = "user_friend";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const seed = async () => {
  const env = setup();
  const { t, asOwner } = env;
  const projectId = await asOwner.mutation(api.projects.create, {
    name: "App",
  });
  const fileId = await asOwner.mutation(api.files.createFile, {
    projectId,
    name: "a.txt",
    content: "one\ntwo\nthree",
  });
  const asFriend = t.withIdentity({ subject: FRIEND, name: "Friend" });
  const token = await asOwner.mutation(api.members.createInvite, {
    projectId,
    role: "editor",
  });
  await asFriend.mutation(api.members.accept, { token });
  const blame = async () =>
    (await asOwner.query(api.history.blame, { fileId }))?.map(
      ({ source, userId, lines }) => [source, userId, lines],
    );
  return { ...env, projectId, fileId, asFriend, blame };
};

it("says who last changed each line, and keeps two people's saves apart", async () => {
  const { asOwner, asFriend, asStranger, fileId, blame } = await seed();
  await asOwner.mutation(api.files.updateFile, {
    id: fileId,
    content: "ONE\ntwo\nthree",
  });
  // Seconds later: a save of the same person would join the last version.
  vi.advanceTimersByTime(5_000);
  await asFriend.mutation(api.files.updateFile, {
    id: fileId,
    content: "ONE\ntwo\nTHREE",
  });
  expect(await blame()).toEqual([
    ["user", OWNER, 1],
    ["user", null, 1],
    ["user", FRIEND, 1],
  ]);
  const { page } = await asOwner.query(api.history.listVersions, {
    fileId,
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(page.map(({ userId }) => userId)).toEqual([FRIEND, OWNER, null]);
  await expect(
    asStranger.query(api.history.blame, { fileId }),
  ).rejects.toThrow();
});

it("doesn't put a change made elsewhere down to the next writer", async () => {
  const { t, asOwner, fileId, blame } = await seed();
  await asOwner.mutation(api.files.updateFile, {
    id: fileId,
    content: "ONE\ntwo\nthree",
  });
  vi.advanceTimersByTime(1_000);
  await t.run((ctx) =>
    ctx.db.patch(fileId, {
      content: "ONE\npulled\nthree",
      updatedAt: Date.now(),
    }),
  );
  expect((await blame())?.[1]).toEqual(["other", null, 1]);
  await asOwner.mutation(api.files.updateFile, {
    id: fileId,
    content: "ONE\npulled\nTHREE",
  });
  expect(await blame()).toEqual([
    ["user", OWNER, 1],
    ["other", null, 1],
    ["user", OWNER, 1],
  ]);
});

it("gives lines back to who wrote them when a version is restored", async () => {
  const { asOwner, asFriend, fileId, blame } = await seed();
  await asFriend.mutation(api.files.updateFile, {
    id: fileId,
    content: "one\nfriend\nthree",
  });
  const before = await blame();
  vi.advanceTimersByTime(1_000);
  await asOwner.mutation(api.files.updateFile, { id: fileId, content: "gone" });
  const { page } = await asOwner.query(api.history.listVersions, {
    fileId,
    paginationOpts: { numItems: 10, cursor: null },
  });
  await asOwner.mutation(api.history.restoreVersion, {
    versionId: page[1]._id,
  });
  expect(await blame()).toEqual(before);
});

it("calls the oldest kept text early when older versions are gone", () => {
  const step = (content: string, createdAt: number): BlameStep => ({
    content,
    source: "user",
    userId: "a",
    createdAt,
  });
  const steps = [step("a\nb", 1), step("a\nB\nc", 2)];
  expect(blameOf(steps, false)).toMatchObject([
    { source: "early", lines: 1 },
    { source: "user", lines: 2, createdAt: 2 },
  ]);
  expect(blameOf([], true)).toEqual([]);
});
