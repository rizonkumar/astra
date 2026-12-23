import { NextResponse } from "next/server";
import { z } from "zod";

import {
  envNameError,
  MAX_ENV_CHARS,
  MAX_ENV_VALUE_CHARS,
  MAX_ENV_VARS,
} from "@/features/env/lib/env-vars";
import {
  loadProjectEnv,
  saveProjectEnv,
} from "@/features/env/server/project-env";
import { requireOwnedProject } from "@/features/source-control/server/github";
import {
  parseSearchParams,
  projectIdSchema,
} from "@/features/source-control/server/request";
import {
  createRateLimiter,
  RATE_LIMITS,
  sharedRateLimiter,
} from "@/lib/api/rate-limit";
import {
  HttpError,
  handleRoute,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { isEncryptionConfigured } from "@/lib/crypto";

const limitReads = createRateLimiter(RATE_LIMITS.read);
const limitWrites = sharedRateLimiter("write");

const querySchema = z.object({ projectId: projectIdSchema });

const bodySchema = z.object({
  projectId: projectIdSchema,
  env: z
    .record(
      z.string(),
      z
        .string()
        .max(MAX_ENV_VALUE_CHARS, "is too long")
        .refine((value) => !value.includes("\0"), "can't be used"),
    )
    .superRefine((env, issues) => {
      const names = Object.keys(env);
      if (names.length > MAX_ENV_VARS) {
        issues.addIssue({
          code: "custom",
          message: `at most ${MAX_ENV_VARS} variables`,
        });
      }
      for (const name of names) {
        const message = envNameError(name);
        if (message) issues.addIssue({ code: "custom", message });
      }
      if (JSON.stringify(env).length > MAX_ENV_CHARS) {
        issues.addIssue({
          code: "custom",
          message: "the variables are too large together",
        });
      }
    }),
});

/**
 * The project's variables, decrypted, for its owner: their own browser runs
 * the preview and commands that need them.
 */
export const GET = handleRoute("projects/env", async (request: Request) => {
  const userId = await requireUserId();
  limitReads(userId);
  const { projectId } = parseSearchParams(request, querySchema);
  await requireOwnedProject(projectId, userId);
  return NextResponse.json({ env: await loadProjectEnv(projectId) });
});

/** Replaces the project's variables. */
export const PUT = handleRoute("projects/env", async (request: Request) => {
  const userId = await requireUserId();
  await limitWrites(userId);
  if (!isEncryptionConfigured()) {
    throw new HttpError(
      503,
      "Saving environment variables is disabled: the server has no FLINT_ENCRYPTION_KEY configured.",
    );
  }
  const { projectId, env } = await parseBody(request, bodySchema);
  await requireOwnedProject(projectId, userId);
  await saveProjectEnv(userId, projectId, env);
  return NextResponse.json({ saved: Object.keys(env).length });
});
