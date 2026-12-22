import "server-only";

import { convex, getInternalKey } from "@/lib/convex-server";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  parseConnectionString,
  type DatabaseConnection,
} from "../lib/connection";

/** Hosts other than Supabase's and Neon's that this copy of Flint allows. */
const extraHosts = () =>
  (process.env.FLINT_DATABASE_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);

export const readConnectionString = (text: string) =>
  parseConnectionString(text, extraHosts());

export interface ProjectDatabase {
  connection: DatabaseConnection;
  /** Changes when another database is connected. */
  connectedAt: number;
}

/**
 * The project's database, or null when it has none or `userId` doesn't own
 * the project. Never log or store the result.
 */
export const loadDatabase = async (
  projectId: Id<"projects">,
  userId: string,
): Promise<ProjectDatabase | null> => {
  const row = await convex.query(api.projectDatabases.getForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
    projectId,
  });
  return (
    row && {
      connection: readConnectionString(decryptSecret(row.encrypted)),
      connectedAt: row.connectedAt,
    }
  );
};

export const saveDatabase = (
  ownerId: string,
  projectId: Id<"projects">,
  connectionString: string,
  { provider, host, database }: DatabaseConnection,
) =>
  convex.mutation(api.projectDatabases.setForServer, {
    internalKey: getInternalKey(),
    ownerId,
    projectId,
    connection: {
      provider,
      host,
      database,
      encrypted: encryptSecret(connectionString),
    },
  });

export const removeDatabase = (ownerId: string, projectId: Id<"projects">) =>
  convex.mutation(api.projectDatabases.setForServer, {
    internalKey: getInternalKey(),
    ownerId,
    projectId,
    connection: null,
  });
