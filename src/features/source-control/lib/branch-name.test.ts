import { expect, it } from "vitest";

import { BRANCH_NAME, toBranchName } from "./types";

it("makes a branch name of typed words", () => {
  expect(toBranchName("  my new  branch ")).toBe("my-new-branch");
  expect(toBranchName("feat/cart")).toBe("feat/cart");
  expect(BRANCH_NAME.test(toBranchName("my new branch"))).toBe(true);
  expect(BRANCH_NAME.test(toBranchName("what?"))).toBe(false);
});
