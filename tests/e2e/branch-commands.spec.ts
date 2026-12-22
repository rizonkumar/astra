import { existsSync, readFileSync } from "node:fs";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { expect, test } from "./helpers";

/** What the app's server uses to talk to Convex, so the spec can act as the agent. */
const internalKey = () => {
  const name = "FLINT_CONVEX_INTERNAL_KEY";
  const file = existsSync(".env.local")
    ? readFileSync(".env.local", "utf8")
    : "";
  const value =
    process.env[name] ??
    new RegExp(`^${name}=["']?([^"'\\n]+)`, "m").exec(file)?.[1];
  if (!value) throw new Error(`Set ${name} to run this spec.`);
  return value;
};

/** Boots a real WebContainer and installs from npm, so it isn't run by default. */
test.describe("commands on thread branches", () => {
  test.skip(
    process.env.E2E_PREVIEW !== "1",
    "Needs network access for npm install; set E2E_PREVIEW=1",
  );
  test.setTimeout(240_000);

  test("see their own branch's files and never reach main's preview", async ({
    page,
    backend: { client, seedProject },
  }) => {
    const key = internalKey();
    const projectId = await seedProject("vite-react", "branches");

    /** A branch thread with a run in progress, as the agent would have it. */
    const startThread = async (files: Record<string, string>) => {
      const conversationId = await client.mutation(api.conversations.create, {
        projectId,
        title: "Branch thread",
        onBranch: true,
      });
      const started = await client.mutation(api.system.startExchange, {
        internalKey: key,
        conversationId,
        content: "Try it",
        mode: "agent",
      });
      const branchId = started.branchId as Id<"branches">;
      const run = {
        messageId: started.assistantMessageId,
        runId: started.runId,
      };
      await client.mutation(api.system.createFiles, {
        internalKey: key,
        projectId,
        branchId,
        run,
        files: Object.entries(files).map(([path, content]) => ({
          path,
          content,
        })),
      });
      return {
        enqueue: async (command: string) => {
          const queued = await client.mutation(api.commands.enqueue, {
            internalKey: key,
            projectId,
            branchId,
            ...run,
            command,
          });
          if (queued.status !== "queued") throw new Error(queued.status);
          return queued.commandId;
        },
      };
    };
    const read = (commandId: Id<"commands">) =>
      client.query(api.commands.get, { commandId });
    const settled = async (commandId: Id<"commands">) => {
      await expect
        .poll(async () => (await read(commandId))?.status, { timeout: 150_000 })
        .toMatch(/completed|failed/);
      return (await read(commandId))!;
    };

    const server = `
      import http from "node:http";
      http.createServer((_, res) => res.end("branch server")).listen(4100, () =>
        console.log("listening"));
      setTimeout(() => process.exit(0), 45_000);
    `;
    const one = await startThread({
      "who.mjs": 'console.log("I am one");',
      "server.mjs": server,
    });
    const two = await startThread({ "who.mjs": 'console.log("I am two");' });

    // A branch's server opens first, with no dev server running yet.
    await page.goto(`/projects/${projectId}`);
    await expect
      .poll(
        () =>
          one.enqueue("node server.mjs").catch((error: Error) => error.message),
        { timeout: 30_000 },
      )
      .not.toBe("no_runner");
    const [serving] = (
      await client.query(api.commands.listQueued, { projectId })
    ).map(({ _id }) => _id);
    await expect
      .poll(async () => (await read(serving))?.output ?? "", {
        timeout: 150_000,
      })
      .toContain("listening");

    // The other branch runs next to it, on its own files and packages.
    const who = await settled(
      await two.enqueue("node who.mjs && ls && ls node_modules/vite"),
    );
    expect(who.output).toContain("I am two");
    expect(who.output).not.toContain("server.mjs");
    expect(who.output).toContain("package.json");
    expect(who.exitCode).toBe(0);
    expect((await read(serving))?.status).toBe("running");

    // The preview shows main's app, not the branch's server.
    await page.getByRole("tab", { name: "Preview" }).click();
    const app = page.frameLocator('iframe[title="App preview"]');
    await expect(app.locator("#root")).not.toBeEmpty({ timeout: 90_000 });
    expect((await settled(serving)).exitCode).toBe(0);
    await expect(app.locator("#root")).not.toBeEmpty();
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/branch.png` });
    }

    // A failing command says so, and the branch's build works like main's.
    const [failing, build] = await Promise.all([
      two.enqueue("node missing.mjs").then(settled),
      one.enqueue("npm run build").then(settled),
    ]);
    expect(failing.exitCode).toBe(1);
    expect(build.output).toContain("built in");
    expect(build.exitCode).toBe(0);
  });
});
