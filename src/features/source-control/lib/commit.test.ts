import { describe, expect, it } from "vitest";

import { MAX_PATCH_CHARS, toCommitFile } from "./commit";

const file = {
  filename: "a.ts",
  status: "modified",
  additions: 1,
  deletions: 1,
  changes: 2,
};

describe("a commit's files", () => {
  it("keeps the diff", () => {
    const result = toCommitFile({ ...file, patch: "@@ -1 +1 @@\n-a\n+b" });
    expect(result).toMatchObject({ status: "modified", missing: undefined });
    expect(result.patch).toContain("+b");
  });

  it("says why there is no diff", () => {
    expect(toCommitFile(file).missing).toBe("too-large");
    expect(
      toCommitFile({ ...file, patch: "+".repeat(MAX_PATCH_CHARS + 1) }),
    ).toMatchObject({ missing: "too-large", patch: undefined });
    expect(toCommitFile({ ...file, changes: 0 }).missing).toBe("no-text");
  });

  it("names deleted and renamed files", () => {
    expect(toCommitFile({ ...file, status: "removed" }).status).toBe("deleted");
    expect(
      toCommitFile({
        ...file,
        status: "renamed",
        previous_filename: "old.ts",
        changes: 0,
      }),
    ).toMatchObject({ status: "renamed", previousPath: "old.ts" });
  });
});
