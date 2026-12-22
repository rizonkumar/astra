import { api } from "../../convex/_generated/api";
import { expect, internalKey, test } from "./helpers";

/** The agent's type check runs in the open tab, without booting the container. */
test("type-checks what an agent run changed", async ({
  page,
  backend: { client, seedProject },
}) => {
  const key = internalKey();
  const projectId = await seedProject("vite-react", "checks");
  const conversationId = await client.mutation(api.conversations.create, {
    projectId,
    title: "Checked thread",
  });
  const started = await client.mutation(api.system.startExchange, {
    internalKey: key,
    conversationId,
    content: "Change the app",
    mode: "agent",
  });
  const run = { messageId: started.assistantMessageId, runId: started.runId };
  const edit = (find: string, replace: string) =>
    client.mutation(api.system.updateFile, {
      internalKey: key,
      projectId,
      run,
      path: "src/App.tsx",
      edits: [{ find, replace }],
    });
  const check = async () => {
    let commandId;
    await expect
      .poll(
        async () => {
          const queued = await client.mutation(api.commands.enqueue, {
            internalKey: key,
            projectId,
            ...run,
            command: "types",
            kind: "check",
          });
          if (queued.status === "queued") commandId = queued.commandId;
          return queued.status;
        },
        { timeout: 30_000 },
      )
      .toBe("queued");
    const read = () =>
      client.query(api.commands.get, { commandId: commandId! });
    await expect
      .poll(async () => (await read())?.status, { timeout: 30_000 })
      .toMatch(/completed|failed/);
    return (await read())!;
  };

  await page.goto(`/agent/${projectId}?thread=${conversationId}`);
  await edit("Hello from Vite + React", "{missingName} {neither}");
  const broken = await check();
  expect(broken.exitCode).toBe(2);
  expect(broken.output).toContain("src/App.tsx:");
  expect(broken.output).toContain("Cannot find name 'missingName'");

  await edit("{missingName} {neither}", "Fixed");
  const fixed = await check();
  expect(fixed.exitCode).toBe(0);
  // Nothing was installed for it.
  expect(fixed.output).toContain("without package types");
});
