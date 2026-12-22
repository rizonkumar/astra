import { writeFile } from "node:fs/promises";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { expect, internalKey, test } from "./helpers";

/** Boots a real WebContainer and installs from npm, so it isn't run by default. */
test.describe("the agent's look at the preview", () => {
  test.skip(
    process.env.E2E_PREVIEW !== "1",
    "Needs network access for npm install; set E2E_PREVIEW=1",
  );
  test.setTimeout(240_000);

  for (const onBranch of [false, true]) {
    test(`shows ${onBranch ? "the thread's branch" : "main"}`, async ({
      page,
      backend: { client, seedProject },
    }) => {
      const key = internalKey();
      const projectId = await seedProject("vite-react", "view");
      const conversationId = await client.mutation(api.conversations.create, {
        projectId,
        title: "Looking",
        onBranch,
      });
      const started = await client.mutation(api.system.startExchange, {
        internalKey: key,
        conversationId,
        content: "Change the page",
        mode: "agent",
      });
      const run = {
        messageId: started.assistantMessageId,
        runId: started.runId,
      };
      const branchId = (started.branchId ?? undefined) as
        Id<"branches"> | undefined;
      const edit = (find: string, replace: string) =>
        client.mutation(api.system.updateFile, {
          internalKey: key,
          projectId,
          branchId,
          run,
          path: "src/App.tsx",
          edits: [{ find, replace }],
        });
      const enqueue = (start: boolean) =>
        client.mutation(api.commands.enqueue, {
          internalKey: key,
          projectId,
          branchId,
          ...run,
          command: "/",
          kind: "view",
          view: { path: "/", width: 1280, height: 800, start },
        });
      const look = async (start: boolean) => {
        const queued = await enqueue(start);
        if (queued.status !== "queued") throw new Error(queued.status);
        const { commandId } = queued;
        await client.mutation(api.system.appendToolActivity, {
          internalKey: key,
          ...run,
          activity: {
            tool: "viewPreview",
            summary: "Looked at /",
            status: "ok",
            commandId,
          },
        });
        const read = () => client.query(api.commands.get, { commandId });
        await expect
          .poll(async () => (await read())?.status, { timeout: 150_000 })
          .toMatch(/completed|failed/);
        return (await read())!;
      };

      await page.goto(`/agent/${projectId}?thread=${conversationId}`);
      await expect
        .poll(
          async () =>
            (await client.query(api.commands.listQueued, { projectId }))
              .length > 0 || (await enqueue(false)).status === "queued",
          { timeout: 30_000 },
        )
        .toBe(true);

      // It may not start the app itself when the user approves commands.
      const refused = await look(false);
      expect(refused.exitCode).toBe(-1);
      expect(refused.output).toContain("isn't running");

      await edit("Hello from Vite + React", "Seen by the agent");
      const seen = await look(true);
      expect(seen.output).toContain("Seen by the agent");
      expect(seen.output).toContain("No errors in the console.");
      expect(seen.exitCode).toBe(0);
      const url = await client.query(api.commands.imageUrl, {
        commandId: seen._id,
      });
      const image = Buffer.from(await (await fetch(url!)).arrayBuffer());
      expect(image.length).toBeGreaterThan(3_000);

      // An edit right before a look is in it, and so are the page's errors.
      await edit(
        "Seen by the agent",
        '{(() => { console.error("broken thing"); return "Second look"; })()}',
      );
      const broken = await look(false);
      expect(broken.output).toContain("Second look");
      expect(broken.output).toContain("broken thing");
      expect(broken.exitCode).toBeGreaterThan(0);

      await expect(
        page.getByRole("button", { name: "Enlarge the screenshot of /" }),
      ).toHaveCount(2);
      if (process.env.SHOTS) {
        const name = `${process.env.SHOTS}/view-${onBranch ? "branch" : "main"}`;
        await writeFile(`${name}.jpg`, image);
        await page.screenshot({ path: `${name}-thread.png` });
      }
    });
  }
});
