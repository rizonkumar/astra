import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import type { BuildSettings } from "../lib/targets";
import { DeployApiError } from "./http";
import { pollDeploy, startDeploy } from "./providers";

const TOKEN = "tok_secret_1234";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

type Call = { url: string; init: RequestInit };

/** A fetch that answers by "METHOD path" and records every call. */
const mockFetch = (routes: Record<string, (call: Call) => Response>) => {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const call = { url, init };
    calls.push(call);
    const { pathname } = new URL(url);
    const key = `${init.method ?? "GET"} ${pathname}`;
    const route = routes[key];
    if (!route) throw new Error(`Unexpected request ${key}`);
    return route(call);
  });
  return { fetch: fn as unknown as typeof fetch, calls };
};

const header = (call: Call, name: string) =>
  (call.init.headers as Record<string, string>)[name];

const files = [
  { path: "index.html", data: new TextEncoder().encode("<h1>hi</h1>") },
  { path: "src/main.ts", data: new TextEncoder().encode("console.log(1)") },
];

const vite: BuildSettings = {
  framework: "vite",
  buildCommand: "npm run build",
  outputDirectory: "dist",
  installCommand: "",
};

describe("Vercel", () => {
  it("uploads each file by SHA-1, then creates a production deployment", async () => {
    const { fetch, calls } = mockFetch({
      "POST /v2/files": () => json({}),
      "POST /v13/deployments": () =>
        json({
          id: "dpl_1",
          url: "site-abc.vercel.app",
          readyState: "QUEUED",
          inspectorUrl: "https://vercel.com/me/site/dpl_1",
        }),
    });

    const started = await startDeploy(fetch, {
      target: "vercel",
      token: TOKEN,
      name: "my-site",
      files,
      settings: vite,
    });

    expect(started).toEqual({
      providerDeployId: "dpl_1",
      url: "https://site-abc.vercel.app",
      inspectUrl: "https://vercel.com/me/site/dpl_1",
      status: "queued",
    });

    const uploads = calls.filter((call) => call.url.endsWith("/v2/files"));
    expect(uploads).toHaveLength(2);
    const sha = createHash("sha1").update(files[0].data).digest("hex");
    expect(uploads.map((call) => header(call, "x-vercel-digest"))).toContain(
      sha,
    );
    for (const call of calls) {
      expect(header(call, "Authorization")).toBe(`Bearer ${TOKEN}`);
    }

    const create = calls.find((call) => call.url.includes("/v13/deployments"))!;
    expect(create.url).toContain("skipAutoDetectionConfirmation=1");
    const body = JSON.parse(String(create.init.body));
    expect(body).toMatchObject({
      name: "my-site",
      target: "production",
      projectSettings: {
        framework: "vite",
        buildCommand: "npm run build",
        outputDirectory: "dist",
        installCommand: null,
      },
    });
    expect(body.files).toContainEqual({ file: "index.html", sha, size: 11 });
  });

  it("sets the project's variables for the build and the site", async () => {
    const { fetch, calls } = mockFetch({
      "POST /v2/files": () => json({}),
      "POST /v13/deployments": () => json({ id: "dpl_1" }),
    });
    const env = { API_KEY: "secret" };
    const deploy = (vars: Record<string, string>) =>
      startDeploy(fetch, {
        target: "vercel",
        token: TOKEN,
        name: "my-site",
        files,
        settings: vite,
        env: vars,
      });
    await deploy(env);
    await deploy({});
    const [withEnv, without] = calls
      .filter((call) => call.url.includes("/v13/deployments"))
      .map((call) => JSON.parse(String(call.init.body)));
    expect(withEnv).toMatchObject({ env, build: { env } });
    expect(without).not.toHaveProperty("env");
  });

  it("reports build progress, the log tail and the final URL", async () => {
    const { fetch } = mockFetch({
      "GET /v13/deployments/dpl_1": () =>
        json({ id: "dpl_1", url: "site-abc.vercel.app", readyState: "READY" }),
      "GET /v3/deployments/dpl_1/events": () =>
        json([
          { type: "stdout", created: 3, payload: { text: "Build done" } },
          { type: "command", created: 2, payload: { text: "npm run build" } },
          { type: "deployment-state", created: 1, payload: { text: "x" } },
        ]),
    });
    const progress = await pollDeploy(fetch, {
      target: "vercel",
      token: TOKEN,
      providerDeployId: "dpl_1",
    });
    expect(progress).toEqual({
      status: "ready",
      url: "https://site-abc.vercel.app",
      log: "npm run build\nBuild done",
      error: undefined,
    });
  });

  it("surfaces a failed build's message", async () => {
    const { fetch } = mockFetch({
      "GET /v13/deployments/dpl_2": () =>
        json({
          id: "dpl_2",
          readyState: "ERROR",
          errorMessage: "Command failed",
        }),
      "GET /v3/deployments/dpl_2/events": () => json([], 500),
    });
    const progress = await pollDeploy(fetch, {
      target: "vercel",
      token: TOKEN,
      providerDeployId: "dpl_2",
    });
    expect(progress.status).toBe("error");
    expect(progress.error).toBe("Command failed");
    expect(progress.log).toBeUndefined();
  });

  it("turns a rejected token into an auth error without the token in it", async () => {
    const { fetch } = mockFetch({
      "POST /v2/files": () =>
        json({ error: { code: "forbidden", message: "Not authorized" } }, 403),
    });
    const error = await startDeploy(fetch, {
      target: "vercel",
      token: TOKEN,
      name: "x",
      files,
      settings: vite,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DeployApiError);
    expect((error as DeployApiError).isAuth).toBe(true);
    expect((error as DeployApiError).message).toBe("Vercel: Not authorized");
    expect(String((error as Error).message)).not.toContain(TOKEN);
  });
});

describe("Netlify", () => {
  const staticSite: BuildSettings = {
    framework: "static",
    buildCommand: "",
    outputDirectory: ".",
    installCommand: "",
  };

  it("creates a site, retries a taken name, and deploys a zip", async () => {
    let creates = 0;
    const { fetch, calls } = mockFetch({
      "POST /api/v1/sites": () =>
        ++creates === 1
          ? json(
              { errors: { subdomain: ["must be unique"] }, message: "taken" },
              422,
            )
          : json({
              id: "site_1",
              admin_url: "https://app.netlify.com/sites/x",
            }),
      "POST /api/v1/sites/site_1/deploys": () =>
        json({
          id: "dep_1",
          state: "uploaded",
          ssl_url: "https://x.netlify.app",
        }),
    });
    const started = await startDeploy(fetch, {
      target: "netlify",
      token: TOKEN,
      name: "my-site",
      files,
      settings: staticSite,
    });
    expect(started).toEqual({
      providerDeployId: "dep_1",
      url: "https://x.netlify.app",
      inspectUrl: "https://app.netlify.com/sites/x",
      siteId: "site_1",
      status: "uploading",
    });
    const names = calls
      .filter((call) => call.url.endsWith("/sites"))
      .map((call) => JSON.parse(String(call.init.body)).name as string);
    expect(names[0]).toBe("my-site");
    expect(names[1]).toMatch(/^my-site-[a-z0-9]+$/);

    const deploy = calls.find((call) => call.url.endsWith("/deploys"))!;
    expect(header(deploy, "Content-Type")).toBe("application/zip");
    const zip = new Uint8Array(await (deploy.init.body as Blob).arrayBuffer());
    // "PK\x03\x04": a zip's local file header.
    expect([...zip.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it("reuses the project's site on later deploys", async () => {
    const { fetch, calls } = mockFetch({
      "POST /api/v1/sites/site_9/deploys": () =>
        json({ id: "dep_2", state: "processing" }),
    });
    const started = await startDeploy(fetch, {
      target: "netlify",
      token: TOKEN,
      name: "my-site",
      files,
      settings: staticSite,
      siteId: "site_9",
    });
    expect(started.status).toBe("building");
    expect(calls).toHaveLength(1);
  });

  it("makes a new site when the saved one is gone", async () => {
    const { fetch } = mockFetch({
      "POST /api/v1/sites/site_9/deploys": () =>
        json({ message: "Not Found" }, 404),
      "POST /api/v1/sites": () => json({ id: "site_10" }),
      "POST /api/v1/sites/site_10/deploys": () =>
        json({ id: "dep_3", state: "processing" }),
    });
    const onSite = vi.fn();
    const started = await startDeploy(fetch, {
      target: "netlify",
      token: TOKEN,
      name: "my-site",
      files,
      settings: staticSite,
      siteId: "site_9",
      onSite,
    });
    expect(started.siteId).toBe("site_10");
    expect(onSite).toHaveBeenCalledWith("site_10");
  });

  it("maps deploy states and errors", async () => {
    const { fetch } = mockFetch({
      "GET /api/v1/deploys/dep_1": () =>
        json({ id: "dep_1", state: "error", error_message: "Bad zip" }),
    });
    const progress = await pollDeploy(fetch, {
      target: "netlify",
      token: TOKEN,
      providerDeployId: "dep_1",
    });
    expect(progress).toMatchObject({ status: "error", error: "Bad zip" });
  });

  it("reports an unreachable host plainly", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof globalThis.fetch;
    await expect(
      pollDeploy(fetch, {
        target: "netlify",
        token: TOKEN,
        providerDeployId: "d",
      }),
    ).rejects.toMatchObject({
      status: 0,
      message: "Couldn't reach Netlify. Try again.",
    });
  });
});
