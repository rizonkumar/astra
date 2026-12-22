import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { setup } from "./setup";

const BASE = "one\ntwo\nthree";

const start = async () => {
  const owner = setup().asOwner;
  const projectId = await owner.mutation(api.projects.create, { name: "App" });
  const id = await owner.mutation(api.files.createFile, {
    projectId,
    name: "a.txt",
    content: BASE,
  });
  return { owner, id };
};

describe("two people saving one file", () => {
  it("merges what came in between", async () => {
    const { owner, id } = await start();
    await owner.mutation(api.files.updateFile, {
      id,
      content: "ONE\ntwo\nthree",
      base: BASE,
    });
    // The other one had not seen that yet.
    await owner.mutation(api.files.updateFile, {
      id,
      content: "one\ntwo\nTHREE",
      base: BASE,
    });
    const file = await owner.query(api.files.getFile, { id });
    expect(file?.content).toBe("ONE\ntwo\nTHREE");
  });

  it("writes the text as it is without a base", async () => {
    const { owner, id } = await start();
    await owner.mutation(api.files.updateFile, { id, content: "x" });
    await owner.mutation(api.files.updateFile, { id, content: "y" });
    const file = await owner.query(api.files.getFile, { id });
    expect(file?.content).toBe("y");
  });
});
