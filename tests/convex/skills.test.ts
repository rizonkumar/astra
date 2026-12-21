import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { MAX_USER_SKILLS } from "../../convex/lib/skills";
import { seedProject } from "./seed";
import { setup } from "./setup";

const skill = {
  name: "Fix Lint",
  description: "Fix lint",
  prompt: "Fix lint errors in $ARGUMENTS",
};

describe("user skills", () => {
  it("saves per user with a normalized name", async () => {
    const env = setup();
    await env.asOwner.mutation(api.skills.save, skill);
    expect(await env.asOwner.query(api.skills.list, {})).toMatchObject([
      {
        name: "fix-lint",
        description: "Fix lint",
        prompt: "Fix lint errors in $ARGUMENTS",
      },
    ]);
    expect(await env.asStranger.query(api.skills.list, {})).toEqual([]);
  });

  it("returns nothing when signed out", async () => {
    const env = setup();
    expect(await env.t.query(api.skills.list, {})).toEqual([]);
  });

  it("refuses a duplicate name, an empty prompt and too many skills", async () => {
    const env = setup();
    await env.asOwner.mutation(api.skills.save, skill);
    await expect(env.asOwner.mutation(api.skills.save, skill)).rejects.toThrow(
      /already have a skill named \/fix-lint/,
    );
    await expect(
      env.asOwner.mutation(api.skills.save, {
        ...skill,
        name: "other",
        prompt: "  ",
      }),
    ).rejects.toThrow(/Write the prompt/);
    for (let i = 1; i < MAX_USER_SKILLS; i++) {
      await env.asOwner.mutation(api.skills.save, { ...skill, name: `s${i}` });
    }
    await expect(
      env.asOwner.mutation(api.skills.save, { ...skill, name: "one-more" }),
    ).rejects.toThrow(/up to/);
  });

  it("updates and removes only the owner's skill", async () => {
    const env = setup();
    const id = await env.asOwner.mutation(api.skills.save, skill);
    await env.asOwner.mutation(api.skills.save, {
      id,
      ...skill,
      description: "Changed",
    });
    expect((await env.asOwner.query(api.skills.list, {}))[0].description).toBe(
      "Changed",
    );
    await expect(
      env.asStranger.mutation(api.skills.save, { id, ...skill, name: "mine" }),
    ).rejects.toThrow(/not found/);
    await expect(
      env.asStranger.mutation(api.skills.remove, { id }),
    ).rejects.toThrow(/not found/);
    await env.asOwner.mutation(api.skills.remove, { id });
    expect(await env.asOwner.query(api.skills.list, {})).toEqual([]);
  });
});

describe("project commands", () => {
  it("reads markdown from the command folders only", async () => {
    const env = setup();
    const projectId = await seedProject(env, {
      ".claude/commands/deploy.md":
        "---\ndescription: Ship it\n---\nDeploy $ARGUMENTS",
      ".flint/commands/tidy.md": "Tidy up\n\nRemove dead code.",
      ".cursor/commands/notes.txt": "not markdown",
      "docs/commands/other.md": "elsewhere",
    });
    const commands = await env.asOwner.query(api.skills.projectCommands, {
      projectId,
    });
    expect(commands.map((c) => `${c.dir}/${c.fileName}`).sort()).toEqual([
      ".claude/commands/deploy.md",
      ".flint/commands/tidy.md",
    ]);
    await expect(
      env.asStranger.query(api.skills.projectCommands, { projectId }),
    ).rejects.toThrow();
  });
});
