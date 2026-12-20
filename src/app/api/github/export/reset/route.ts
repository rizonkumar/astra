import { NextResponse } from "next/server";

import { requireOwnedProject } from "@/features/projects/lib/github";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";
import { projectBodySchema } from "../schema";

export const POST = handleRoute(
  "github/export/reset",
  async (request: Request) => {
    const userId = await requireUserId();
    const projectId = (await parseBody(request, projectBodySchema))
      .projectId as Id<"projects">;
    await requireOwnedProject(projectId, userId);

    await convex.mutation(api.github.setExportStatus, {
      internalKey: getInternalKey(),
      projectId,
    });

    return NextResponse.json({ ok: true });
  },
);
