import { NextResponse } from "next/server";
import { z } from "zod";

import {
  describeMcpError,
  headerSecrets,
  listAllTools,
  withMcpClient,
} from "@/features/mcp/server/client";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import {
  HttpError,
  handleRoute,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";

const bodySchema = z.object({ serverId: z.string().min(1) });

const limit = sharedRateLimiter("secret");

export type McpTestResult =
  | {
      ok: true;
      ms: number;
      tools: { name: string; description?: string; readOnly: boolean }[];
    }
  | { ok: false; error: string };

/**
 * Settings → MCP servers "Test connection": connects with the saved URL and
 * headers, lists the tools and saves the list (or the error) on the server.
 */
export const POST = handleRoute(
  "settings/mcp/test",
  async (request: Request) => {
    const userId = await requireUserId();
    await limit(userId);
    const { serverId } = await parseBody(request, bodySchema);
    const internalKey = getInternalKey();
    const server = await convex.query(api.mcp.getForServer, {
      internalKey,
      ownerId: userId,
      serverId: serverId as Id<"mcpServers">,
    });
    if (!server) throw new HttpError(404, "MCP server not found.");

    const started = Date.now();
    let result: McpTestResult;
    try {
      const listed = await withMcpClient(server, listAllTools);
      const tools = listed.map((tool) => ({
        name: tool.name,
        description: tool.description,
        readOnly: tool.annotations?.readOnlyHint === true,
      }));
      await convex.mutation(api.mcp.recordCheckForServer, {
        internalKey,
        serverId: server._id,
        tools,
      });
      result = { ok: true, ms: Date.now() - started, tools };
    } catch (error) {
      const message = describeMcpError(error, headerSecrets(server));
      await convex.mutation(api.mcp.recordCheckForServer, {
        internalKey,
        serverId: server._id,
        error: message,
      });
      result = { ok: false, error: message };
    }
    return NextResponse.json(result);
  },
);
