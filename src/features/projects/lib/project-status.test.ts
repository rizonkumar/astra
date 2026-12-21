import { describe, expect, it } from "vitest";

import { getProjectActivity } from "./project-status";

describe("getProjectActivity", () => {
  it("is null for a plain project", () => {
    expect(getProjectActivity({})).toBeNull();
  });

  it("ranks an import problem above the export state", () => {
    expect(
      getProjectActivity({ importStatus: "failed", exportStatus: "exporting" }),
    ).toBe("import-failed");
  });

  it("calls a completed import with a note a partial import", () => {
    expect(
      getProjectActivity({
        importStatus: "completed",
        importError: "3 skipped",
      }),
    ).toBe("partial-import");
    expect(getProjectActivity({ importStatus: "completed" })).toBeNull();
  });

  it("reports export states", () => {
    expect(getProjectActivity({ exportStatus: "exporting" })).toBe("exporting");
    expect(getProjectActivity({ exportStatus: "failed" })).toBe(
      "export-failed",
    );
    expect(getProjectActivity({ exportStatus: "completed" })).toBe("exported");
  });
});
