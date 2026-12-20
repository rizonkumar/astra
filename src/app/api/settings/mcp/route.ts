import { NextResponse } from "next/server";
import { ConvexError } from "convex/values";
import { z } from "zod";

import { checkMcpUrl } from "@/features/mcp/server/client";
import { createRateLimiter } from "@/lib/api/rate-limit";
import {
  HttpError,
  handleRoute,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";
import { encryptSecret, isEncryptionConfigured } from "@/lib/crypto";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import {
  MAX_MCP_HEADERS,
  MAX_MCP_NAME,
  MAX_MCP_URL,
  secretHint,
} from "../../../../../convex/lib/mcp";

/** Headers fetch manages itself; a server never needs them set by hand. */
const RESERVED_HEADERS = new Set([
  "host",
  "content-length",
  "content-type",
  "connection",
  "transfer-encoding",
  "accept",
  "mcp-session-id",
  "mcp-protocol-version",
]);

const headerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Header name is empty")
    .max(100)
    .regex(/^[A-Za-z0-9-]+$/, "Header names use letters, digits and dashes")
    .refine(
      (name) => !RESERVED_HEADERS.has(name.toLowerCase()),
      "Flint sets that header itself",
    ),
  value: z
    .string()
    .trim()
    .min(1, "Header value is empty")
    .max(4000)
    .regex(/^[^\r\n]*$/, "Header values can't contain line breaks"),
});

const fieldsSchema = z.object({
  name: z.string().trim().min(1, "Name is empty").max(MAX_MCP_NAME),
  url: z.string().trim().min(1, "URL is empty").max(MAX_MCP_URL),
  transport: z.enum(["http", "sse"]),
  preset: z.enum(["github", "linear", "context7"]).optional(),
  /** Omitted: keep the saved headers. Null or []: remove them. */
  headers: z.array(headerSchema).max(MAX_MCP_HEADERS).nullable().optional(),
  scope: z.enum(["all", "projects"]).default("all"),
  projectIds: z.array(z.string().min(1)).max(100).default([]),
});

const createSchema = fieldsSchema;
const updateSchema = fieldsSchema.extend({ serverId: z.string().min(1) });

const limit = createRateLimiter({ limit: 20, windowMs: 60_000 });

/** Encrypted headers and their hints; undefined keeps, null clears. */
const sealHeaders = (
  headers: z.infer<typeof headerSchema>[] | null | undefined,
) => {
  if (headers === undefined) return {};
  if (headers === null || headers.length === 0) {
    return { encryptedHeaders: null, headerHints: [] };
  }
  const names = new Set<string>();
  for (const header of headers) {
    const key = header.name.toLowerCase();
    if (names.has(key)) {
      throw new HttpError(400, `The ${header.name} header is listed twice.`);
    }
    names.add(key);
  }
  if (!isEncryptionConfigured()) {
    throw new HttpError(
      503,
      "Saving headers is disabled: the server has no FLINT_ENCRYPTION_KEY configured.",
    );
  }
  return {
    encryptedHeaders: encryptSecret(
      JSON.stringify(
        Object.fromEntries(
          headers.map((header) => [header.name, header.value]),
        ),
      ),
    ),
    headerHints: headers.map((header) => ({
      name: header.name,
      hint: secretHint(header.value),
    })),
  };
};

const normalizeUrl = async (raw: string) => {
  const check = await checkMcpUrl(raw);
  if (!check.ok) throw new HttpError(400, check.reason);
  if (check.url.hash) throw new HttpError(400, "Remove the # part of the URL.");
  return check.url.href;
};

/** Convex rejects bad names and limits with a ConvexError; show its words. */
const convexCall = async <T>(call: () => Promise<T>) => {
  try {
    return await call();
  } catch (error) {
    if (error instanceof ConvexError) {
      throw new HttpError(400, String(error.data));
    }
    throw error;
  }
};

/** Settings → MCP servers: add a server. Headers are encrypted here. */
export const POST = handleRoute("settings/mcp", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const body = await parseBody(request, createSchema);
  const url = await normalizeUrl(body.url);
  const sealed = sealHeaders(body.headers);
  const serverId = await convexCall(() =>
    convex.mutation(api.mcp.createForServer, {
      internalKey: getInternalKey(),
      ownerId: userId,
      name: body.name,
      url,
      transport: body.transport,
      preset: body.preset,
      encryptedHeaders: sealed.encryptedHeaders ?? undefined,
      headerHints: sealed.headerHints ?? [],
      scope: body.scope,
      projectIds: body.projectIds as Id<"projects">[],
    }),
  );
  return NextResponse.json({ serverId });
});

/** Edits a server; headers change only when the body has them. */
export const PATCH = handleRoute("settings/mcp", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const body = await parseBody(request, updateSchema);
  const url = await normalizeUrl(body.url);
  const sealed = sealHeaders(body.headers);
  await convexCall(() =>
    convex.mutation(api.mcp.updateForServer, {
      internalKey: getInternalKey(),
      ownerId: userId,
      serverId: body.serverId as Id<"mcpServers">,
      name: body.name,
      url,
      transport: body.transport,
      ...sealed,
      scope: body.scope,
      projectIds: body.projectIds as Id<"projects">[],
    }),
  );
  return NextResponse.json({ serverId: body.serverId });
});
