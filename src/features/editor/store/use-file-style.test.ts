import { expect, it } from "vitest";

import { indentOf, tidyRulesOf } from "./use-file-style";

it("indents by the project's rules, and the preference without them", () => {
  expect(indentOf({}, 4)).toEqual({ useTabs: false, size: 4, tabWidth: 4 });
  expect(indentOf({ useTabs: true }, 4)).toEqual({
    useTabs: true,
    size: 4,
    tabWidth: 4,
  });
  expect(indentOf({ indentSize: 2, tabWidth: 8 }, 4)).toEqual({
    useTabs: false,
    size: 2,
    tabWidth: 8,
  });
});

it("tidies by the project's rules, and the preferences without them", () => {
  const on = { trimTrailingWhitespace: true, insertFinalNewline: true };
  expect(tidyRulesOf({}, on, "a.ts")).toEqual({ ...on, keepLineBreaks: false });
  expect(tidyRulesOf({ insertFinalNewline: false }, on, "a.ts")).toMatchObject({
    trimTrailingWhitespace: true,
    insertFinalNewline: false,
  });
});

it("keeps Markdown's line breaks unless the project says to trim", () => {
  const on = { trimTrailingWhitespace: true, insertFinalNewline: false };
  expect(tidyRulesOf({}, on, "a.md").keepLineBreaks).toBe(true);
  expect(
    tidyRulesOf({ trimTrailingWhitespace: true }, on, "a.md").keepLineBreaks,
  ).toBe(false);
});
