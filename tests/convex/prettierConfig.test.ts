import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { seedProject } from "./seed";
import { setup } from "./setup";

describe("files.prettierConfig", () => {
  it("finds the nearest config above the file", async () => {
    const env = setup();
    const projectId = await seedProject(env, {
      "package.json": '{"name":"x"}',
      ".prettierrc": "semi: false",
      ".prettierignore": "dist",
      "src/a.ts": "a",
      "web/.prettierrc.json": '{"useTabs":true}',
      "web/src/b.ts": "b",
    });
    const files = await env.asOwner.query(api.files.getFiles, { projectId });
    const configOf = (name: string) =>
      env.asOwner.query(api.files.prettierConfig, {
        id: files.find((file) => file.name === name)!._id,
      });
    expect(await configOf("a.ts")).toEqual({
      path: "src/a.ts",
      config: { name: ".prettierrc", content: "semi: false" },
      ignore: "dist",
    });
    expect(await configOf("b.ts")).toMatchObject({
      path: "web/src/b.ts",
      config: { name: ".prettierrc.json" },
    });
    const id = files[0]._id;
    await expect(
      env.t
        .withIdentity({ subject: "someone-else" })
        .query(api.files.prettierConfig, { id }),
    ).rejects.toThrow();
  });
});
