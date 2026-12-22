import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { seedProject } from "./seed";
import { setup } from "./setup";

describe("threads from a GitHub issue", () => {
  it("link the issue of the project's own repository", async () => {
    const env = setup();
    const projectId = await seedProject(env);
    const create = (issueNumber: number) =>
      env.asOwner.mutation(api.conversations.create, {
        projectId,
        title: "Crash on save",
        onBranch: true,
        issueNumber,
      });
    await expect(create(12)).rejects.toThrow("isn't on GitHub");

    await env.t.run((ctx) =>
      ctx.db.patch("projects", projectId, {
        git: { owner: "me", repo: "app", branch: "main" },
      }),
    );
    await expect(create(1.5)).rejects.toThrow("Invalid");
    const id = await create(12);
    expect(
      await env.asOwner.query(api.conversations.getById, { id }),
    ).toMatchObject({
      issue: { number: 12, url: "https://github.com/me/app/issues/12" },
    });
  });
});
