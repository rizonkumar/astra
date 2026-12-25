import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@clerk/nextjs/server", () => ({ auth }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/convex-server", () => ({ convex: {}, getInternalKey: vi.fn() }));

const ask = async (body: unknown) => {
  const { POST } = await import("@/app/api/packages/route");
  const response = await POST(
    new Request("https://flint.test/api/packages", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, body: await response.json() };
};

const npm = vi.fn<(url: string) => Promise<Response>>();
const reply = (body: unknown, status = 200) =>
  npm.mockImplementation(async () => Response.json(body, { status }));

beforeEach(() => {
  vi.resetModules();
  auth.mockResolvedValue({ userId: "user" });
  npm.mockReset();
  vi.stubGlobal("fetch", npm);
});

describe("POST /api/packages", () => {
  it("needs a signed-in user and doesn't ask npm without one", async () => {
    auth.mockResolvedValue({ userId: null });
    expect((await ask({ find: "packages", text: "date" })).status).toBe(401);
    expect(npm).not.toHaveBeenCalled();
  });

  it("searches, and passes on only names, versions and descriptions", async () => {
    const found = { name: "date-fns", version: "4.0.0", description: "Dates" };
    reply({
      objects: [
        { package: { ...found, publisher: { email: "someone@npm.test" } } },
        { package: { name: "Bad Name", version: "1.0.0" } },
      ],
    });
    expect(await ask({ find: "packages", text: " a&size=9 " })).toEqual({
      status: 200,
      body: { packages: [found] },
    });
    expect(npm.mock.calls[0][0]).toBe(
      "https://registry.npmjs.org/-/v1/search?text=a%26size%3D9&size=20",
    );
  });

  it("gives latest versions once per name, null for one that isn't there", async () => {
    npm.mockImplementation(async (url) =>
      url.includes("react")
        ? Response.json({ latest: "19.0.0" })
        : Response.json({}, { status: 404 }),
    );
    const { body } = await ask({
      find: "latest",
      names: ["react", "react", "@my/own"],
    });
    expect(body.latest).toEqual([
      { name: "react", version: "19.0.0" },
      { name: "@my/own", version: null },
    ]);
    expect(npm).toHaveBeenCalledTimes(2);
  });

  it("tells whether a version exists", async () => {
    reply({}, 404);
    const body = { find: "version", name: "react", version: "99.0.0" };
    expect((await ask(body)).body).toEqual({ exists: false });
  });

  it("refuses names and versions that could reach another address", async () => {
    for (const body of [
      { find: "tags", name: "../-/user" },
      { find: "latest", names: ["react", "a/b/c"] },
      { find: "version", name: "react", version: "1.0.0/../x" },
      { find: "packages", text: " " },
      { find: "other" },
    ]) {
      expect((await ask(body)).status).toBe(400);
    }
    expect(npm).not.toHaveBeenCalled();
  });

  it("says that npm didn't answer", async () => {
    reply({}, 503);
    expect(await ask({ find: "tags", name: "react" })).toEqual({
      status: 502,
      body: { error: "npm didn't answer. Try again." },
    });
  });

  it("limits how often one user asks", async () => {
    reply({ latest: "1.0.0" });
    let last = 200;
    for (let i = 0; i < 121; i++) {
      last = (await ask({ find: "tags", name: "react" })).status;
    }
    expect(last).toBe(429);
  });
});
