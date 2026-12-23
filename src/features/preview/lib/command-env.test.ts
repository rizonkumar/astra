import { expect, it, vi } from "vitest";

vi.mock("@webcontainer/api", () => ({ WebContainer: {} }));

const { withoutDatabases } = await import("./preview-runtime");

it("hides database addresses from the agent's commands", () => {
  const env = withoutDatabases({
    DATABASE_URL: ["postgresql://u", "p@ep-1.neon.tech/db"].join(":"),
    POSTGRES: ["postgres://u", "p@ep-1.neon.tech/db"].join(":"),
    API_URL: "https://example.com",
  });
  expect(env.API_URL).toBe("https://example.com");
  expect(JSON.stringify(env)).not.toContain("neon");
  expect(env.DATABASE_URL).toMatch(/^postgresql:\/\//);
});
