import { randomBytes } from "node:crypto";

import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  mutation: vi.fn(),
  query: vi.fn(),
  dispatch: vi.fn(),
  guardedFetch: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/api/dispatch", () => ({
  dispatchAgentRunOrFail: mocks.dispatch,
}));
vi.mock("@/lib/ai", () => ({ resolveModel: vi.fn() }));
vi.mock("@/features/usage/server/budget", () => ({ requireBudget: vi.fn() }));
vi.mock("@/lib/net/guarded-fetch", () => ({
  guardedFetch: mocks.guardedFetch,
}));
vi.mock("@/lib/convex-server", () => ({
  convex: {
    mutation: (fn: never, args: unknown) =>
      mocks.mutation(getFunctionName(fn), args),
    query: (fn: never, args: unknown) => mocks.query(getFunctionName(fn), args),
  },
  getInternalKey: () => "internal",
}));

const token = randomBytes(20).toString("hex");
const URL_OF_FRAME =
  "https://www.figma.com/design/AbCdEfGhIjKlMnOp/App?node-id=1-2";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const post = (path: string, body: unknown) =>
  new Request(`https://flint.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

let role: string | null;
let saved: string | null;
/** What Figma answers when asked for the layers, and for the picture. */
let layers: () => Response;
let picture: () => Response;
const asked = vi.fn();

const calls = (name: string) =>
  mocks.mutation.mock.calls.filter(([fn]) => fn === name);

beforeEach(async () => {
  vi.resetModules();
  for (const mock of [...Object.values(mocks), asked]) mock.mockReset();
  vi.stubEnv("FLINT_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  const { encryptSecret } = await import("@/lib/crypto");
  mocks.auth.mockResolvedValue({ userId: "u1" });
  role = "editor";
  saved = encryptSecret(token);
  layers = () =>
    Response.json({
      name: "App",
      nodes: {
        "1:2": { document: { id: "1:2", type: "FRAME", name: "Sign in" } },
      },
    });
  picture = () =>
    Response.json({ images: { "1:2": "https://s3-alpha-sig.figma.com/a" } });
  mocks.guardedFetch.mockImplementation(async () => new Response(PNG));
  mocks.query.mockImplementation(async (fn: string) => {
    if (fn === "system:getRole") return role;
    if (fn === "figma:getTokenForServer") return saved;
    return null;
  });
  mocks.mutation.mockImplementation(async (fn: string) => {
    if (fn === "rateLimits:take") return 0;
    if (fn === "github:generateUploadUrl") return "https://storage.test/up";
    if (fn === "system:createProjectForServer") {
      return {
        projectId: "p1",
        conversationId: "c1",
        assistantMessageId: "m1",
        runId: "r1",
      };
    }
    return null;
  });
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    if (url.startsWith("https://storage.test")) {
      return Response.json({ storageId: "s1" });
    }
    asked(url);
    return url.includes("/v1/images/") ? picture() : layers();
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/figma/token", () => {
  const save = async (body: unknown) => {
    const { POST } = await import("@/app/api/figma/token/route");
    return POST(post("/api/figma/token", body));
  };

  it("stores the token encrypted and answers with a hint", async () => {
    layers = () => Response.json({ id: "1" });
    const response = await save({ token });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      hint: token.slice(-4),
      verified: true,
    });
    const [[, args]] = calls("figma:upsertTokenForServer");
    expect(args.ownerId).toBe("u1");
    expect(JSON.stringify(args)).not.toContain(token);
  });

  it("refuses a token Figma rejects", async () => {
    layers = () => new Response("Invalid token", { status: 403 });
    const response = await save({ token });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain(token);
    expect(calls("figma:upsertTokenForServer")).toHaveLength(0);
  });

  it("needs a signed-in user", async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    expect((await save({ token })).status).toBe(401);
  });
});

describe("POST /api/figma/frame", () => {
  const read = async (url = URL_OF_FRAME) => {
    const { POST } = await import("@/app/api/figma/frame/route");
    return POST(post("/api/figma/frame", { projectId: "p1", url }));
  };

  it("reads the frame with the caller's token and registers its files", async () => {
    const response = await read();
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain(token);
    expect(JSON.parse(text).files).toMatchObject([
      { name: "figma-sign-in.png", mimeType: "image/png" },
      { name: "figma-sign-in.txt", mimeType: "text/plain" },
    ]);
    expect(mocks.query).toHaveBeenCalledWith("figma:getTokenForServer", {
      internalKey: "internal",
      ownerId: "u1",
    });
    expect(calls("figma:registerFrame")[0][1]).toMatchObject({
      userId: "u1",
      figma: { nodeId: "1:2", name: "Sign in" },
    });
  });

  it("asks Figma once for the same frame, but never for another person", async () => {
    await read();
    await read();
    expect(asked).toHaveBeenCalledTimes(2);
    mocks.auth.mockResolvedValue({ userId: "u2" });
    await read();
    expect(asked).toHaveBeenCalledTimes(4);
  });

  it("stops using a removed token at once", async () => {
    await read();
    saved = null;
    const response = await read();
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("no_token");
  });

  it("keeps viewers and strangers out before Figma is asked", async () => {
    role = "viewer";
    expect((await read()).status).toBe(403);
    role = null;
    expect((await read()).status).toBe(404);
    expect(asked).not.toHaveBeenCalled();
  });

  it("says why a link can't be used", async () => {
    const response = await read(URL_OF_FRAME.replace("design", "board"));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/FigJam/);
  });

  it("attaches the outline alone when the picture fails", async () => {
    picture = () => new Response("", { status: 500 });
    const body = await (await read()).json();
    expect(body.picture).toBe(false);
    expect(body.files).toHaveLength(1);
  });

  it("passes on when to try again", async () => {
    layers = () =>
      new Response("", { status: 429, headers: { "retry-after": "60" } });
    const response = await read();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect((await response.json()).code).toBe("rate_limited");
  });
});

describe("POST /api/projects/create-from-figma", () => {
  const create = async (body: object = {}) => {
    const { POST } = await import("@/app/api/projects/create-from-figma/route");
    return POST(
      post("/api/projects/create-from-figma", { url: URL_OF_FRAME, ...body }),
    );
  };

  it("creates the project with the frame and starts the agent", async () => {
    const response = await create({ notes: "Use React." });
    expect(await response.json()).toEqual({
      projectId: "p1",
      conversationId: "c1",
    });
    const [[, args]] = calls("system:createProjectForServer");
    expect(args).toMatchObject({ ownerId: "u1", name: "sign-in" });
    expect(args.prompt).toContain("Use React.");
    expect(args.design.files).toHaveLength(2);
    expect(mocks.dispatch).toHaveBeenCalledOnce();
  });

  it("leaves no project behind when the frame can't be read", async () => {
    layers = () => new Response("", { status: 404 });
    const response = await create();
    expect(response.status).toBe(404);
    expect((await response.json()).code).toBe("not_found");
    expect(calls("system:createProjectForServer")).toHaveLength(0);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
});
