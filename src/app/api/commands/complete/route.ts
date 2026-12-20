import { NextResponse } from "next/server";
import { z } from "zod";

import { commandCompleted } from "@/features/conversations/inngest/events";
import { inngest } from "@/inngest/client";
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

const bodySchema = z.object({
  commandId: z.string().min(1),
  exitCode: z.number().int(),
  /** The runner already sends only the tail; allow headroom for the marker. */
  output: z.string().max(MAX_COMMAND_OUTPUT_CHARS * 2),
});

/**
 * Called by the browser tab that ran an agent command: settles the command
 * and wakes the agent run waiting for it.
 */
export const POST = handleRoute(
  "commands/complete",
  async (request: Request) => {
    const userId = await requireUserId();
    const body = await parseBody(request, bodySchema);
    const commandId = body.commandId as Id<"commands">;

    const settled = await convex.mutation(api.commands.complete, {
      internalKey: getInternalKey(),
      ownerId: userId,
      commandId,
      exitCode: body.exitCode,
      output: body.output,
    });
    if (settled.result === "not_found") {
      throw new HttpError(404, "Command not found");
    }
    if (settled.result === "settled") {
      await inngest.send(
        commandCompleted.create({
          commandId,
          status: settled.status,
          exitCode: body.exitCode,
          output: settled.output,
        }),
      );
    }

    return NextResponse.json({ settled: settled.result === "settled" });
  },
);
