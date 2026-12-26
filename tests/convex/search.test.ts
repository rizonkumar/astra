import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { replacementPreview } from "../../src/features/workbench/lib/replace-preview";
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

describe("the preview of a replacement", () => {
  /** What the search shows a line will be, and what replacing makes of it. */
  const both = async (
    content: string,
    query: string,
    replacement: string,
    options = { matchCase: true, wholeWord: false, regex: true },
  ) => {
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": content });
    const result = await env.asOwner.query(api.search.searchContent, {
      projectId,
      query,
      options,
    });
    if (!result.ok) throw new Error(result.error);
    const [file] = result.files;
    const { preview, ranges } = file.matches[0];
    const show = replacementPreview(query, options, replacement);
    let shown = "";
    let cursor = 0;
    for (const [from, to] of ranges) {
      shown += preview.slice(cursor, from) + show(preview, [from, to]);
      cursor = to;
    }
    shown += preview.slice(cursor);
    await env.asOwner.mutation(api.search.replaceInFiles, {
      projectId,
      fileIds: [file.fileId!],
      query,
      replacement,
      options,
    });
    return { shown, real: await readFile(env, projectId, "a.txt") };
  };

  it.each([
    ["groups", "add(a, b); add(c, d)", "add\\((\\w), (\\w)\\)", "sum($2, $1)"],
    ["$& and $$", "price", "p(r)ice", "$$$& $2 $10"],
    ["an optional group", "let a; export let b", "(export )?let", "$1const"],
    ["what is before and after", "a1 b1", "(?<=b)(\\d)$", "[$1]"],
    ["the start of the line", "ab ab", "^(a)b", "$1"],
  ])("is what replacing gives, with %s", async (_, content, query, text) => {
    const { shown, real } = await both(content, query, text);
    expect(shown).toBe(real);
  });

  it("follows the case and whole word options", async () => {
    const { shown, real } = await both("Item items item", "(ITEM)", "<$1>", {
      matchCase: false,
      wholeWord: true,
      regex: true,
    });
    expect(shown).toBe(real);
    expect(real).toBe("<Item> items <item>");
  });

  it("is the text as typed without a pattern", async () => {
    const { shown, real } = await both("price", "price", "$1 $&", {
      matchCase: true,
      wholeWord: false,
      regex: false,
    });
    expect(shown).toBe(real);
    expect(real).toBe("$1 $&");
  });

  it("works in a line that is cut around its match", async () => {
    const options = { matchCase: true, wholeWord: false, regex: true };
    const show = replacementPreview("k(e)y(.*)", options, "$1:$2");
    expect(show("…long key and more…", [6, 18])).toBe("e: and more…");
  });
});
