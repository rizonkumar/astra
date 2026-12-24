import { describe, expect, it } from "vitest";

import { budgetReachedMessage } from "@/features/usage/lib/usage";

import { scheduleFix } from "./schedule-fix";

const pullRequest = (reason: string) =>
  scheduleFix(`Couldn't open the pull request. ${reason}`);

describe("scheduleFix", () => {
  it("sends each error to what fixes it", () => {
    expect(scheduleFix(budgetReachedMessage(5))).toBe("settings");
    expect(scheduleFix("The run couldn't start. Try Run now.")).toBe("run");
    expect(
      pullRequest("Connect your GitHub account to use source control."),
    ).toBe("github");
    expect(
      pullRequest(
        "GitHub rejected your sign-in. Reconnect GitHub in your account settings.",
      ),
    ).toBe("github");
    expect(
      pullRequest(
        "This project isn't on GitHub. Connect a repository in Source control first.",
      ),
    ).toBe("sourceControl");
    expect(
      pullRequest('"main" has no commits on GitHub yet. Push main first.'),
    ).toBe("sourceControl");
    expect(pullRequest("GitHub didn't answer.")).toBe("thread");
    expect(
      pullRequest(
        "a.ts was also changed on main. Resolve the conflicts first.",
      ),
    ).toBe("thread");
  });
});
