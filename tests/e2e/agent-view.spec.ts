import { writeFile } from "node:fs/promises";

import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { expect, internalKey, test } from "./helpers";

type Step = NonNullable<NonNullable<Doc<"commands">["view"]>["steps"]>[number];

const FORM = `import { useState } from "react";

export function App() {
  const [name, setName] = useState("");
  const [size, setSize] = useState("s");
  if (location.search) {
    return <p>Page two, {sessionStorage.getItem("greeting")}</p>;
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        sessionStorage.setItem("greeting", \`hello \${name} (\${size})\`);
      }}
    >
      <label>
        Your name
        <input value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label htmlFor="size">Size</label>
      <select id="size" value={size} onChange={(event) => setSize(event.target.value)}>
        <option value="s">Small</option>
        <option value="l">Large</option>
      </select>
      <button disabled={!name}>Send</button>
      <a href="?next=1">Next page</a>
    </form>
  );
}
`;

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
      const enqueue = (start: boolean, steps?: Step[]) =>
        client.mutation(api.commands.enqueue, {
          internalKey: key,
          projectId,
          branchId,
          ...run,
          command: "/",
          kind: "view",
          view: { path: "/", width: 1280, height: 800, start, steps },
        });
      const look = async (start: boolean, steps?: Step[]) => {
        const queued = await enqueue(start, steps);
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

      // It can use the app: a form with React state, a link that loads another
      // page, and a control that isn't there.
      const target = { internalKey: key, projectId, branchId, run };
      await client.mutation(api.system.deleteFiles, {
        ...target,
        paths: ["src/App.tsx"],
      });
      await client.mutation(api.system.createFiles, {
        ...target,
        files: [{ path: "src/App.tsx", content: FORM }],
      });
      const used = await look(false, [
        { action: "type", target: "Your name", value: "Ada" },
        { action: "select", target: "Size", value: "Large" },
        { action: "click", target: "Send" },
        { action: "click", target: "Next page" },
        { action: "click", target: "Missing" },
        { action: "click", target: "Send" },
      ]);
      expect(used.output).toContain('1. Typed into field "Your name"');
      expect(used.output).toContain('2. Selected "Large" in dropdown "Size"');
      expect(used.output).toContain('3. Clicked button "Send"');
      expect(used.output).toContain('4. Clicked link "Next page"');
      expect(used.output).toContain(
        '5. Failed: nothing on the page is called "Missing"',
      );
      expect(used.output).toContain("Page two, hello Ada (l)");

      await expect(
        page.getByRole("button", { name: "Enlarge the screenshot of /" }),
      ).toHaveCount(3);
      if (process.env.SHOTS) {
        const name = `${process.env.SHOTS}/view-${onBranch ? "branch" : "main"}`;
        await writeFile(`${name}.jpg`, image);
        await page.screenshot({ path: `${name}-thread.png` });
      }
    });
  }
});
