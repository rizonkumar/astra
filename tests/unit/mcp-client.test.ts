import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  checkMcpUrl,
  describeMcpError,
  listAllTools,
  withMcpClient,
} from "../../src/features/mcp/server/client";
import { formatMcpResult } from "../../src/features/mcp/lib/toolset";

const SCRIPT = fileURLToPath(
  new URL("../../scripts/mcp-test-server.mjs", import.meta.url),
);

/** Starts the test server on a free port; resolves its /mcp URL. */
const startServer = (env: Record<string, string> = {}) =>
  new Promise<{ child: ChildProcess; url: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, "0"], {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "inherit"],
    });
    child.once("error", reject);
    child.stdout?.on("data", (chunk: Buffer) => {
      const match = /listening on (\S+)/.exec(chunk.toString());
      if (match) resolve({ child, url: match[1] });
    });
  });

let open: { child: ChildProcess; url: string };
let locked: { child: ChildProcess; url: string };

beforeAll(async () => {
  [open, locked] = await Promise.all([
    startServer(),
    startServer({ MCP_TEST_TOKEN: "secret-token" }),
  ]);
});

afterAll(() => {
  open?.child.kill();
  locked?.child.kill();
});

describe("MCP client against the test server", () => {
  it("lists both tools with their annotations", async () => {
    const tools = await withMcpClient(
      { url: open.url, transport: "http" },
      listAllTools,
    );
    expect(tools.map((tool) => tool.name)).toEqual(["echo", "add_note"]);
    expect(tools[0].annotations?.readOnlyHint).toBe(true);
    expect(tools[1].annotations?.readOnlyHint).toBe(false);
  });

  it("calls a tool and reports tool errors as results", async () => {
    const [echo, bad] = await withMcpClient(
      { url: open.url, transport: "http" },
      async (client) => [
        await client.callTool({ name: "echo", arguments: { text: "hi" } }),
        await client.callTool({ name: "add_note", arguments: { note: "" } }),
      ],
    );
    expect(formatMcpResult(echo)).toEqual({ text: "hi", isError: false });
    expect(formatMcpResult(bad).isError).toBe(true);
  });

  it("works over the SSE transport too", async () => {
    const sseUrl = open.url.replace(/\/mcp$/, "/sse");
    const [tools, result] = await withMcpClient(
      { url: sseUrl, transport: "sse" },
      async (client) => [
        await listAllTools(client),
        await client.callTool({
          name: "echo",
          arguments: { text: "over sse" },
        }),
      ],
    );
    expect(tools.map((tool) => tool.name)).toEqual(["echo", "add_note"]);
    expect(formatMcpResult(result)).toEqual({
      text: "over sse",
      isError: false,
    });
  });

  it("explains a refused token", async () => {
    const error = await withMcpClient(
      { url: locked.url, transport: "http" },
      listAllTools,
    ).catch((caught: unknown) => caught);
    expect(describeMcpError(error)).toMatch(/refused.*401/);
  });

  it("explains a server that isn't there", async () => {
    const error = await withMcpClient(
      { url: "http://127.0.0.1:1/mcp", transport: "http" },
      listAllTools,
    ).catch((caught: unknown) => caught);
    expect(describeMcpError(error)).toMatch(/Couldn't reach the server/);
  });
});

describe("checkMcpUrl", () => {
  it("allows localhost in local dev", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect((await checkMcpUrl("http://localhost:6801/mcp")).ok).toBe(true);
    vi.unstubAllEnvs();
  });

  it("refuses private addresses and plain http in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const url of [
      "https://localhost/mcp",
      "https://127.0.0.1/mcp",
      "https://10.0.0.5/mcp",
      "https://169.254.169.254/latest",
      "https://[::1]/mcp",
      "http://example.com/mcp",
    ]) {
      expect((await checkMcpUrl(url)).ok, url).toBe(false);
    }
    vi.unstubAllEnvs();
  });

  it("refuses other schemes and credentials in the URL", async () => {
    expect((await checkMcpUrl("file:///etc/passwd")).ok).toBe(false);
    expect((await checkMcpUrl("https://user:pw@example.com/mcp")).ok).toBe(
      false,
    );
    expect((await checkMcpUrl("not a url")).ok).toBe(false);
  });
});
