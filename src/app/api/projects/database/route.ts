import { NextResponse } from "next/server";
import { z } from "zod";

import {
  appVariables,
  browserKeyError,
  cleanConnectionString,
  ConnectionStringError,
} from "@/features/database/lib/connection";
import {
  readConnectionString,
  removeDatabase,
  saveDatabase,
} from "@/features/database/server/connection";
import { listTables } from "@/features/database/server/postgres";
import {
  requireDatabase,
  toHttpError,
} from "@/features/database/server/request";
import {
  loadProjectEnv,
  saveProjectEnv,
} from "@/features/env/server/project-env";
import { MAX_ENV_CHARS, MAX_ENV_VARS } from "@/features/env/lib/env-vars";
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
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";
import { isEncryptionConfigured } from "@/lib/crypto";

import { api } from "../../../../../convex/_generated/api";

const limitReads = createRateLimiter(RATE_LIMITS.read);
const limitConnects = sharedRateLimiter("secret");
const limitWrites = sharedRateLimiter("write");

const querySchema = z.object({ projectId: projectIdSchema });

const bodySchema = z.object({
  projectId: projectIdSchema,
  connectionString: z.string().trim().min(1).max(2_000),
  /** Supabase only: what the app in the browser signs its requests with. */
  browserKey: z.string().trim().max(2_000).optional(),
});

/** The tables of the project's database, for its owner. */
export const GET = handleRoute(
  "projects/database",
  async (request: Request) => {
    const userId = await requireUserId();
    limitReads(userId);
    const { projectId } = parseSearchParams(request, querySchema);
    const { connection } = await requireDatabase(projectId, userId);
    const tables = await listTables(connection).catch(toHttpError);
    return NextResponse.json({ tables });
  },
);

/**
 * Connects a database once it answers, and gives the project's code the
 * variables it needs. A variable that is already set to something else stays.
 */
export const PUT = handleRoute(
  "projects/database",
  async (request: Request) => {
    const userId = await requireUserId();
    await limitConnects(userId);
    if (!isEncryptionConfigured()) {
      throw new HttpError(
        503,
        "Connecting a database is disabled: the server has no FLINT_ENCRYPTION_KEY configured.",
      );
    }
    const { projectId, browserKey, ...body } = await parseBody(
      request,
      bodySchema,
    );
    const connectionString = cleanConnectionString(body.connectionString);
    await requireOwnedProject(projectId, userId);

    let connection;
    try {
      connection = readConnectionString(connectionString);
    } catch (error) {
      if (error instanceof ConnectionStringError) {
        throw new HttpError(400, error.message);
      }
      throw error;
    }
    const keyError =
      connection.provider === "supabase" && browserKey
        ? browserKeyError(browserKey)
        : null;
    if (keyError) throw new HttpError(400, keyError);
    await listTables(connection).catch(toHttpError);
    await saveDatabase(userId, projectId, connectionString, connection);

    const [packageJson] = await convex.query(api.system.readFiles, {
      internalKey: getInternalKey(),
      projectId,
      paths: ["package.json"],
    });
    const wanted = appVariables(connection, {
      connectionString,
      browserKey,
      packageJson: packageJson?.content ?? null,
    });
    const current = await loadProjectEnv(projectId);
    const kept = Object.keys(wanted).filter(
      (name) => current[name] && current[name] !== wanted[name],
    );
    const env = { ...wanted, ...current };
    for (const name of Object.keys(wanted)) {
      if (!current[name]) env[name] = wanted[name];
    }
    const added = Object.keys(wanted).filter((name) => !current[name]);
    const fits =
      Object.keys(env).length <= MAX_ENV_VARS &&
      JSON.stringify(env).length <= MAX_ENV_CHARS;
    if (added.length > 0 && fits) await saveProjectEnv(userId, projectId, env);
    return NextResponse.json({
      provider: connection.provider,
      added: fits ? added : [],
      kept,
      env: fits ? env : current,
    });
  },
);

/** Forgets the connection. The database and the variables stay as they are. */
export const DELETE = handleRoute(
  "projects/database",
  async (request: Request) => {
    const userId = await requireUserId();
    await limitWrites(userId);
    const { projectId } = parseSearchParams(request, querySchema);
    await requireOwnedProject(projectId, userId);
    await removeDatabase(userId, projectId);
    return NextResponse.json({ ok: true });
  },
);
