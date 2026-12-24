import { describe, expect, it } from "vitest";

import type { PlanStep } from "../types";
import { runLabel, runStepOf } from "./run-line";

const plan = (...statuses: PlanStep["status"][]) =>
  statuses.map((status, index) => ({ title: `s${index + 1}`, status }));
const read = { tool: "readFiles", summary: "Read a.ts", status: "ok" as const };

describe("runStepOf", () => {
  it("names the step being worked on and what is left after it", () => {
    expect(
      runStepOf({ plan: plan("done", "in_progress", "pending", "pending") }),
    ).toEqual({ kind: "plan", step: 2, total: 4, title: "s2", left: 2 });
  });

  it("counts steps that were passed over as left", () => {
    expect(
      runStepOf({ plan: plan("pending", "done", "in_progress") }),
    ).toMatchObject({ step: 3, left: 1 });
  });

  it("names the next step between two, and says when all are done", () => {
    expect(runStepOf({ plan: plan("done", "pending") })).toMatchObject({
      step: 2,
      left: 0,
    });
    expect(runStepOf({ plan: plan("done", "done") })).toEqual({
      kind: "planDone",
      total: 2,
    });
  });

  it("falls back to the last thing done", () => {
    expect(runStepOf({ plan: [], toolActivity: [read] })).toEqual({
      kind: "activity",
      text: "Read a.ts",
    });
    expect(runStepOf({})).toBeNull();
  });
});

describe("runLabel", () => {
  const questions = { items: [] } as never;
  it("says who has to answer", () => {
    expect(runLabel({}, null)).toBe("Working");
    expect(runLabel({ questions }, null)).toBe("Waiting for your answer");
    expect(
      runLabel({ questions: { items: [], approval: {} } as never }, "Sam"),
    ).toBe("Waiting for approval from Sam");
  });
});
