import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { readFile, seedProject } from "./seed";
import { setup } from "./setup";

describe("replacing with a pattern", () => {
  const replaced = async (
    content: string,
    pattern: string,
    replacement: string,
  ) => {
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": content });
    const files = await env.asOwner.query(api.files.getFiles, { projectId });
    await env.asOwner.mutation(api.search.replaceInFiles, {
      projectId,
      fileIds: files.map(({ _id }) => _id),
      query: pattern,
      replacement,
      options: { matchCase: true, wholeWord: false, regex: true },
    });
    return readFile(env, projectId, "a.txt");
  };

  it("puts nothing where an optional group didn't match", async () => {
    expect(
      await replaced("let a\nexport let b", "(export )?let", "$1const"),
    ).toBe("const a\nexport const b");
  });

  it("reads $10 as the first group and a 0 when there is no tenth", async () => {
    expect(await replaced("w-1", "w-(\\d)", "w-$10")).toBe("w-10");
  });

  it("leaves a group the pattern doesn't have as it is written", async () => {
    expect(await replaced("price", "(p)rice", "$2 $0 $$1 $&")).toBe(
      "$2 $0 $1 price",
    );
  });
});
