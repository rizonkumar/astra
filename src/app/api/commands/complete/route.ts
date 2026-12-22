import { NextResponse } from "next/server";
import { z } from "zod";

import { commandCompleted } from "@/features/conversations/inngest/events";
import { inngest } from "@/inngest/client";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import {
  HttpError,
  handleRoute,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { MAX_COMMAND_OUTPUT_CHARS } from "../../../../../convex/lib/commands";

const limit = createRateLimiter(RATE_LIMITS.read);

const bodySchema = z.object({
  commandId: z.string().min(1),
  exitCode: z.number().int(),
  /** The runner already sends only the tail; allow headroom for the marker. */
  output: z.string().max(MAX_COMMAND_OUTPUT_CHARS * 2),
  /** A view's screenshot, uploaded and registered by the same user. */
  imageId: z.string().min(1).optional(),
});

/**
 * Called by the browser tab that ran an agent command: settles the command
 * and wakes the agent run waiting for it.
 */
export const POST = handleRoute(
  "commands/complete",
  async (request: Request) => {
    const userId = await requireUserId();
    limit(userId);
    const body = await parseBody(request, bodySchema);
    const commandId = body.commandId as Id<"commands">;

    const settled = await convex.mutation(api.commands.complete, {
      internalKey: getInternalKey(),
      ownerId: userId,
      commandId,
      exitCode: body.exitCode,
      output: body.output,
      imageId: body.imageId as Id<"_storage"> | undefined,
    });
    if (settled.result === "not_found") {
      throw new HttpError(404, "Command not found");
    }
    if (settled.result === "settled") {
      // The command is settled now, so a client retry would not send this
      // again; try once more here before giving up.
      const event = commandCompleted.create({
        commandId,
        status: settled.status,
        exitCode: body.exitCode,
        output: settled.output,
        imageId: settled.imageId,
      });
      try {
        await inngest.send(event);
      } catch {
        await inngest.send(event);
      }
    }

    return NextResponse.json({ settled: settled.result === "settled" });
  },
);
