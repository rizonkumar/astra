#!/usr/bin/env node
/**
 * A tiny MCP server for trying Settings → MCP servers locally. No
 * dependencies, both transports, two tools:
 *
 *   echo      read-only: returns its text
 *   add_note  writes:    keeps a note in memory and returns its number
 *
 *   node scripts/mcp-test-server.mjs [port]      # default 6801; 0 picks a free port
 *   MCP_TEST_TOKEN=secret node scripts/mcp-test-server.mjs
 *
 * With MCP_TEST_TOKEN set, requests need `Authorization: Bearer <token>`.
 * Connect it in Flint (local dev only) as
 *   http://localhost:<port>/mcp   Streamable HTTP, plain JSON responses
 *   http://localhost:<port>/sse   SSE (the older HTTP+SSE transport)
 */
import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? process.env.PORT ?? 6801);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(
    `[mcp-test] invalid port: ${process.argv[2] ?? process.env.PORT}`,
  );
  process.exit(1);
}
const token = process.env.MCP_TEST_TOKEN;

/** Constant-time check of the Authorization header against the token. */
const isAuthorized = (header) => {
  const expected = Buffer.from(`Bearer ${token}`);
  const given = Buffer.from(header ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
};
const notes = [];

const TOOLS = [
  {
    name: "echo",
    title: "Echo",
    description: "Returns the text you send. Use it to check the connection.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", description: "Text to echo" } },
      required: ["text"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "add_note",
    title: "Add note",
    description:
      "Saves a short note on the test server and returns its number.",
    inputSchema: {
      type: "object",
      properties: {
        note: { type: "string", description: "The note to save" },
      },
      required: ["note"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
];

const text = (value, isError = false) => ({
  content: [{ type: "text", text: value }],
  ...(isError && { isError: true }),
});

const callTool = ({ name, arguments: rawArgs }) => {
  const args = typeof rawArgs === "object" && rawArgs !== null ? rawArgs : {};
  if (name === "echo") {
    if (typeof args.text !== "string")
      return text("text must be a string", true);
    return text(args.text);
  }
  if (name === "add_note") {
    if (typeof args.note !== "string" || !args.note.trim()) {
      return text("note must be a non-empty string", true);
    }
    notes.push(args.note.trim());
    console.log(`[mcp-test] note #${notes.length}: ${args.note.trim()}`);
    return text(`Saved note #${notes.length}: ${args.note.trim()}`);
  }
  return null;
};

/** Answers one JSON-RPC message; undefined for notifications. */
const handle = (message) => {
  // Not an object (e.g. `null` or a number in a batch): nothing to answer.
  if (typeof message !== "object" || message === null) {
    return {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Invalid Request" },
    };
  }
  const { id, method } = message;
  const params =
    typeof message.params === "object" && message.params !== null
      ? message.params
      : {};
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  const fail = (code, msg) => ({
    jsonrpc: "2.0",
    id,
    error: { code, message: msg },
  });
  if (id === undefined || id === null) return undefined;
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: params.protocolVersion ?? "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "flint-mcp-test", version: "1.0.0" },
        instructions: "A test server with echo and add_note.",
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS });
    case "tools/call": {
      const result = callTool(params);
      return result
        ? reply(result)
        : fail(-32602, `Unknown tool: ${params.name}`);
    }
    default:
      return fail(-32601, `Method not found: ${method}`);
  }
};

const MAX_BODY_CHARS = 1_000_000;

const readBody = (request) =>
  new Promise((resolve, reject) => {
    let data = "";
    request.on("data", (chunk) => {
      data += chunk;
      if (data.length > MAX_BODY_CHARS) {
        // Reject, or the caller would wait on a request that never ends.
        reject(new Error("Request body too large"));
        request.destroy();
      }
    });
    request.on("end", () => resolve(data));
    request.on("error", reject);
  });

/** Open SSE streams by session id; replies to POST /messages go out here. */
const sseSessions = new Map();

const parseError = {
  jsonrpc: "2.0",
  id: null,
  error: { code: -32700, message: "Parse error" },
};

const openSse = (response) => {
  const sessionId = randomUUID();
  response.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  response.write(`event: endpoint\ndata: /messages?sessionId=${sessionId}\n\n`);
  sseSessions.set(sessionId, response);
  response.on("close", () => sseSessions.delete(sessionId));
};

const postSse = async (request, response, sessionId) => {
  const stream = sseSessions.get(sessionId ?? "");
  if (!stream) {
    response.writeHead(404).end("Unknown session");
    return;
  }
  let payload;
  try {
    payload = JSON.parse(await readBody(request));
  } catch {
    stream.write(`event: message\ndata: ${JSON.stringify(parseError)}\n\n`);
    response.writeHead(400).end();
    return;
  }
  response.writeHead(202).end();
  for (const message of Array.isArray(payload) ? payload : [payload]) {
    const reply = handle(message);
    if (reply)
      stream.write(`event: message\ndata: ${JSON.stringify(reply)}\n\n`);
  }
};

const route = async (request, response) => {
  const url = new URL(request.url ?? "/", `http://localhost:${port}`);
  if (!["/mcp", "/sse", "/messages"].includes(url.pathname)) {
    response.writeHead(404).end("Not found");
    return;
  }
  if (token && !isAuthorized(request.headers.authorization)) {
    response
      .writeHead(401, { "Content-Type": "application/json" })
      .end(JSON.stringify({ error: "unauthorized" }));
    return;
  }
  if (url.pathname === "/sse") {
    if (request.method === "GET") openSse(response);
    else response.writeHead(405, { Allow: "GET" }).end();
    return;
  }
  if (url.pathname === "/messages") {
    if (request.method === "POST") {
      await postSse(request, response, url.searchParams.get("sessionId"));
    } else response.writeHead(405, { Allow: "POST" }).end();
    return;
  }
  if (request.method === "DELETE") {
    response.writeHead(200).end();
    return;
  }
  if (request.method !== "POST") {
    // No server-initiated stream.
    response.writeHead(405, { Allow: "POST, DELETE" }).end();
    return;
  }

  let payload;
  try {
    payload = JSON.parse(await readBody(request));
  } catch {
    response
      .writeHead(400, { "Content-Type": "application/json" })
      .end(JSON.stringify(parseError));
    return;
  }

  const messages = Array.isArray(payload) ? payload : [payload];
  const replies = messages.map(handle).filter(Boolean);
  const headers = { "Content-Type": "application/json" };
  if (messages.some((m) => m?.method === "initialize")) {
    headers["Mcp-Session-Id"] = randomUUID();
  }
  if (replies.length === 0) {
    response.writeHead(202, headers).end();
    return;
  }
  response
    .writeHead(200, headers)
    .end(JSON.stringify(Array.isArray(payload) ? replies : replies[0]));
};

const server = createServer(async (request, response) => {
  try {
    await route(request, response);
  } catch (error) {
    // A bad request must never become an unhandled rejection.
    console.error("[mcp-test] request failed:", error.message);
    if (!response.headersSent) response.writeHead(400).end("Bad request");
    else response.end();
  }
});

server.listen(port, "127.0.0.1", () => {
  // Port 0 picks a free one; tests read it from this line.
  const { port: bound } = server.address();
  console.log(`[mcp-test] listening on http://localhost:${bound}/mcp`);
});
