import { api } from "../../convex/_generated/api";
import { expect, internalKey, test } from "./helpers";

/** GitHub itself is stood in for: only what the user sees and picks is real. */
test("reviews a pull request and posts the comments that were kept", async ({
  page,
  backend: { client, seedProject },
}) => {
  page.setDefaultTimeout(8_000);
  const key = internalKey();
  const projectId = await seedProject("static", "pulls");
  await client.mutation(api.git.connect, {
    internalKey: key,
    projectId,
    owner: "octo",
    repo: "demo",
    branch: "main",
  });
  const conversationId = await client.mutation(api.conversations.create, {
    projectId,
    title: "Review #12",
    reviewNumber: 12,
  });
  const { assistantMessageId: messageId, runId } = await client.mutation(
    api.system.startExchange,
    {
      internalKey: key,
      conversationId,
      content: "Review pull request #12",
      mode: "ask",
    },
  );
  const draft = (line: number, body: string) =>
    client.mutation(api.pullReviews.add, {
      internalKey: key,
      messageId,
      runId,
      path: "src/lib/cart.ts",
      line,
      body,
      headSha: "abc",
      snippet: [
        { type: "context", line: line - 1, text: "const total = items" },
        { type: "del", line, text: "  .map((item) => item.price)" },
        {
          type: "add",
          line,
          text: "  .map((item) => item.price * item.count)",
        },
      ],
    });
  await draft(12, "This is NaN when count is missing.");
  await draft(30, "Rename this.");
  const shoot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };

  await page.goto(`/agent/${projectId}?thread=${conversationId}`);
  const card = page.getByRole("region", { name: "Review comments" });
  // The agent may still add some.
  await expect(card.getByRole("button", { name: /^Post/ })).toBeDisabled();
  await client.mutation(api.system.finishMessage, {
    internalKey: key,
    messageId,
    runId,
    content: "Two comments.",
    status: "completed",
  });
  await expect(
    card.getByRole("button", { name: "Post 2 comments" }),
  ).toBeEnabled();
  await shoot("pull-review");

  await card
    .getByRole("button", {
      name: "Edit the comment on src/lib/cart.ts:12",
    })
    .click();
  const body = card.getByRole("textbox");
  await body.fill("Count can be missing here.");
  await body.press("Control+Enter");
  await expect(card.getByText("Count can be missing here.")).toBeVisible();
  await card
    .getByRole("checkbox", { name: "Post the comment on src/lib/cart.ts:30" })
    .click();

  let posted: { ids: string[] } | null = null;
  await page.route("**/api/git/pulls/comments", async (route) => {
    posted = route.request().postDataJSON() as { ids: string[] };
    await client.mutation(api.pullReviews.settle, {
      internalKey: key,
      ids: posted.ids as never,
      url: "https://github.com/octo/demo/pull/12#review",
    });
    await route.fulfill({ json: { posted: posted.ids.length } });
  });
  await card.getByRole("button", { name: "Post 1 comment" }).click();
  await expect(card.getByRole("link", { name: /^Posted/ })).toHaveCount(1);
  expect(posted!.ids).toHaveLength(1);
  await card
    .getByRole("button", {
      name: "Remove the comment on src/lib/cart.ts:30",
    })
    .click();
  await expect(card.getByText("Rename this.")).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(card).toBeVisible();
  await shoot("pull-review-phone");
  await page.setViewportSize({ width: 1280, height: 720 });

  // A fork starts from here and leaves this thread alone.
  await page.getByRole("article", { name: "Flint reply" }).hover();
  await page
    .getByRole("button", { name: "Fork into a new thread" })
    .last()
    .click();
  await expect(page).not.toHaveURL(new RegExp(conversationId));
  await expect(page.getByText("Two comments.")).toBeVisible();

  // Picking one from the new thread screen.
  await page.route("**/api/git/pulls?**", (route) =>
    route.fulfill({
      json: {
        pulls: [
          {
            number: 14,
            title: "Add a coupon field",
            url: "https://github.com/octo/demo/pull/14",
            author: "octocat",
          },
        ],
      },
    }),
  );
  await page.goto(`/agent/${projectId}`);
  await page.getByRole("button", { name: "Review a pull request" }).click();
  await expect(page.getByRole("option", { name: /coupon/ })).toBeVisible();
  await shoot("pull-picker");
});
