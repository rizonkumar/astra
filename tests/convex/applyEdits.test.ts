import { expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { seedProject } from "./seed";
import { setup } from "./setup";

it("edits several files together, or none of them", async () => {
  const env = setup();
  const projectId = await seedProject(env, {
    "a.ts": "const old = 1;\r\nold;\r\n",
    "b.ts": "old;\n",
  });
  const files = await env.asOwner.query(api.files.getFiles, { projectId });
  const id = (name: string) => files.find((file) => file.name === name)!._id;
  const text = async (name: string) =>
    (await env.asOwner.query(api.files.getFile, { id: id(name) }))?.content;
  const edit = (from: number) => ({
    from,
    to: from + 3,
    old: "old",
    text: "fresh",
  });
  const a = { id: id("a.ts"), length: 20, edits: [edit(15), edit(6)] };

  await expect(
    env.asOwner.mutation(api.files.applyEdits, {
      projectId,
      files: [a, { id: id("b.ts"), length: 9, edits: [edit(0)] }],
    }),
  ).rejects.toThrow("changed in the meantime");
  expect(await text("a.ts")).toBe("const old = 1;\r\nold;\r\n");

  const args = {
    projectId,
    files: [a, { id: id("b.ts"), length: 5, edits: [edit(0)] }],
  };
  await expect(
    env.asStranger.mutation(api.files.applyEdits, args),
  ).rejects.toThrow();
  await env.asOwner.mutation(api.files.applyEdits, args);
  expect(await text("a.ts")).toBe("const fresh = 1;\r\nfresh;\r\n");
  expect(await text("b.ts")).toBe("fresh;\n");
});
