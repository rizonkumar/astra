import "server-only";

import type { FunctionReturnType } from "convex/server";

import { loadDatabase } from "@/features/database/server/connection";
import { getDeployToken } from "@/features/deploy/server/tokens";
import { loadProjectEnv } from "@/features/env/server/project-env";
import { decryptHeaders } from "@/features/mcp/server/client";
import { getChatWebhookSecrets } from "@/features/notifications/server/chat-webhooks";
import { loadServerAiSettings } from "@/lib/ai/resolve-model";
import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";
import { decryptSecret } from "@/lib/crypto";
import { isSecretPath } from "@/lib/secret-paths";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  createRedactor,
  secretsInFile,
  type KnownSecrets,
} from "../lib/redact";
import {
  branchChanges,
  buildSnapshot,
  isSettled,
  MAX_DIFF_SOURCE,
  SNAPSHOT_LIMITS,
  type SourceBranchFile,
  type SourceChange,
  type SourceMessage,
  type SourceUndo,
  type ThreadSnapshot,
} from "../lib/thread-snapshot";

type Source = FunctionReturnType<typeof api.threadSharing.source>;

export interface SourceArgs {
  internalKey: string;
  userId: string;
  conversationId: Id<"conversations">;
}

/** Characters saved in one call. */
const PART_CHARS = 1_000_000;
/** Characters of file texts kept in memory; later files show no diff. */
const MAX_CHANGE_CHARS = 60_000_000;

/** Reads all pages of a query that goes on from a cursor. */
const readAll = async <P extends { next: unknown }>(
  read: (cursor: NonNullable<P["next"]> | null) => Promise<P>,
  onPage: (page: P) => void,
) => {
  let cursor: NonNullable<P["next"]> | null = null;
  do {
    const page: P = await read(cursor);
    onPage(page);
    cursor = (page.next ?? null) as NonNullable<P["next"]> | null;
  } while (cursor !== null);
};

const readMessages = async (args: SourceArgs, startedAt: number) => {
  const messages: SourceMessage[] = [];
  let chars = 0;
  let after: number | null = 0;
  while (after !== null) {
    // Past what a snapshot holds, there's no use in reading on.
    if (
      messages.length >= SNAPSHOT_LIMITS.turns ||
      chars >= SNAPSHOT_LIMITS.turnChars * 2
    ) {
      return { messages, truncated: true };
    }
    const page: FunctionReturnType<typeof api.threadSharing.sourceMessages> =
      await convex.query(api.threadSharing.sourceMessages, { ...args, after });
    for (const message of page.messages) {
      if (!isSettled(message, startedAt)) continue;
      messages.push(message);
      chars += message.content.length;
    }
    after = page.next;
  }
  return { messages, truncated: false };
};

interface FoundSecrets {
  variables: KnownSecrets["variables"];
  values: string[];
}

/**
 * The paths of files that hold secrets: by their name, or because they are a
 * copy of such a file under another one, like a renamed `.env`. With each
 * path comes the name that tells how to read it.
 */
export const secretPathsOf = (changes: SourceChange[]) => {
  const paths = new Map<string, string>();
  const texts = new Map<string, string>();
  const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
  const textsOf = ({ before, after }: SourceChange) =>
    [before, after].filter((text): text is string => Boolean(text?.trim()));
  for (let known = -1; known < paths.size;) {
    known = paths.size;
    for (const change of changes) {
      const { path } = change;
      const name =
        paths.get(path) ??
        (isSecretPath(path)
          ? nameOf(path)
          : textsOf(change).flatMap((text) => texts.get(text) ?? [])[0]);
      if (name === undefined) continue;
      paths.set(path, name);
      for (const text of textsOf(change)) texts.set(text, name);
    }
  }
  return paths;
};

/** The files the thread changed, and the secrets in the ones left out. */
const readChanges = async (
  args: SourceArgs,
  branchId: Id<"branches"> | null,
  found: FoundSecrets,
) => {
  const addSecrets = (name: string, text: string | null | undefined) => {
    if (!text) return;
    const { variables, values } = secretsInFile(name, text);
    found.variables.push(...variables);
    found.values.push(...values);
  };

  const changes: SourceChange[] = [];
  let chars = 0;
  const add = (change: SourceChange) => {
    const { messageId, path, before, after } = change;
    const size = (before?.length ?? 0) + (after?.length ?? 0);
    // Never without the texts of a file that holds secrets.
    if (isSecretPath(path)) {
      changes.push(change);
      return;
    }
    if (size > MAX_DIFF_SOURCE || chars + size > MAX_CHANGE_CHARS) {
      changes.push({
        messageId,
        path,
        before: before === null ? null : "",
        after: after === undefined ? undefined : after === null ? null : "",
        isLarge: true,
      });
      return;
    }
    chars += size;
    changes.push(change);
  };

  await readAll<FunctionReturnType<typeof api.threadSharing.sourceChanges>>(
    (after) =>
      convex.query(api.threadSharing.sourceChanges, {
        ...args,
        after: after ?? 0,
      }),
    (page) => page.changes.forEach(add),
  );
  /** Without the files that hold secrets, whose values are kept apart. */
  const open = () => {
    const secret = secretPathsOf(changes);
    return changes.filter(({ path, before, after }) => {
      const name = secret.get(path);
      if (name === undefined) return true;
      addSecrets(name, before);
      addSecrets(name, after);
      return false;
    });
  };
  if (!branchId) return open();

  const undo: SourceUndo[] = [];
  const files: SourceBranchFile[] = [];
  await readAll<FunctionReturnType<typeof api.threadSharing.sourceBranchUndo>>(
    (cursor) =>
      convex.query(api.threadSharing.sourceBranchUndo, {
        ...args,
        branchId,
        cursor,
      }),
    (page) => undo.push(...page.rows),
  );
  await readAll<FunctionReturnType<typeof api.threadSharing.sourceBranchFiles>>(
    (cursor) =>
      convex.query(api.threadSharing.sourceBranchFiles, {
        ...args,
        branchId,
        cursor,
      }),
    (page) => files.push(...page.rows),
  );
  // Also what a person typed on the branch, which no change shows.
  for (const { path, content, baseContent } of files) {
    if (!isSecretPath(path)) continue;
    const name = path.slice(path.lastIndexOf("/") + 1);
    addSecrets(name, content);
    addSecrets(name, baseContent);
  }
  branchChanges(undo, files).forEach(add);
  return open();
};

/** A secret that may be missing or unreadable without stopping the rest. */
const attempt = async (load: () => unknown): Promise<string[]> => {
  try {
    const result = await load();
    return (Array.isArray(result) ? result : [result]).filter(
      (value): value is string => typeof value === "string" && value !== "",
    );
  } catch {
    // Nobody can use it anymore either; patterns still catch well-known keys.
    return [];
  }
};

/** Keys and tokens of one person, which their threads could have shown. */
export const loadPersonSecrets = async (userId: string) => {
  const settings = await loadServerAiSettings(userId);
  const lists = await Promise.all([
    ...(settings?.providerKeys ?? []).map((key) =>
      attempt(() => decryptSecret(key.encryptedKey)),
    ),
    attempt(() => getDeployToken(userId, "vercel")),
    attempt(() => getDeployToken(userId, "netlify")),
    attempt(() => getChatWebhookSecrets(userId)),
  ]);
  return lists.flat();
};

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    // A bare "%": it is in the address as it is.
    return text;
  }
};

/** Some servers take their key as a part of the address itself. */
export const urlSecrets = (url: string) => {
  const { pathname, searchParams, username, password } = new URL(url);
  return [
    url,
    ...searchParams.values(),
    ...[username, password, ...pathname.split("/")]
      .map(decoded)
      .filter((part, index) => index < 2 || /^(?=.*\d).{12,}$/.test(part)),
  ];
};

/**
 * The project's own secrets. When they are there but can't be read, nothing
 * is published or copied: they couldn't be taken out.
 */
const loadProjectSecrets = async (args: SourceArgs, source: Source) => {
  try {
    const [env, database] = await Promise.all([
      loadProjectEnv(source.projectId),
      loadDatabase(source.projectId, args.userId),
    ]);
    const { host, user, password } = database?.connection ?? {};
    return {
      variables: Object.entries(env).map(([name, value]) => ({ name, value })),
      values: [
        host,
        password,
        // "admin" is a word like any other.
        user && user.length >= 8 ? user : undefined,
      ].filter((value) => value !== undefined),
    };
  } catch (error) {
    console.error("[threads] the project's secrets can't be read", error);
    throw new HttpError(
      409,
      "Flint can't read this project's environment variables or database connection, so it can't take their values out of the thread. Save them again, then try again.",
    );
  }
};

const loadSecrets = async (
  args: SourceArgs,
  source: Source,
  found: FoundSecrets,
  authors: string[],
): Promise<KnownSecrets> => {
  const userIds = [
    ...new Set([
      args.userId,
      ...source.people.map(({ userId }) => userId),
      ...authors,
    ]),
  ];
  const project = await loadProjectSecrets(args, source);
  const values = [...found.values, ...project.values];
  const variables = [...found.variables, ...project.variables];
  for (const list of await Promise.all([
    ...userIds.map(loadPersonSecrets),
    ...source.mcpServers.flatMap((server) => [
      attempt(() => Object.values(decryptHeaders(server.encryptedHeaders))),
      attempt(() => urlSecrets(server.url)),
    ]),
  ])) {
    values.push(...list);
  }
  // Not named `of`: Turbopack can't read `for (const of of …)`.
  for (const place of ["files", "trash"] as const) {
    await readAll<FunctionReturnType<typeof api.threadSharing.sourceSecrets>>(
      (cursor) =>
        convex.query(api.threadSharing.sourceSecrets, {
          ...args,
          of: place,
          cursor,
        }),
      (page) => {
        for (const { name, texts } of page.secrets) {
          for (const text of texts) {
            const inFile = secretsInFile(name, text);
            variables.push(...inFile.variables);
            values.push(...inFile.values);
          }
        }
      },
    );
  }
  return {
    variables,
    values,
    names: source.people.flatMap(({ name }) => name || []),
    ids: [source.projectId, args.conversationId, ...userIds],
  };
};

/** Every secret the thread could hold, as far as its project's owner has it. */
export const loadThreadSecrets = async (
  args: SourceArgs,
  authors: string[],
) => {
  const source = await convex.query(api.threadSharing.source, args);
  const found: FoundSecrets = { variables: [], values: [] };
  // Also the values in secret files it changed.
  await readChanges(args, source.branchId, found);
  return loadSecrets(args, source, found, authors);
};

/** The snapshot in parts small enough for one call each. */
export const toParts = ({
  turns,
  diffs,
}: Pick<ThreadSnapshot, "turns" | "diffs">) => {
  type Part = Pick<ThreadSnapshot, "turns" | "diffs">;
  const parts: Part[] = [];
  let size = Infinity;
  const partFor = (item: unknown): Part => {
    const chars = JSON.stringify(item).length;
    if (size + chars > PART_CHARS) {
      parts.push({ turns: [], diffs: [] });
      size = 0;
    }
    size += chars;
    return parts[parts.length - 1];
  };
  for (const turn of turns) partFor(turn).turns.push(turn);
  for (const diff of diffs) partFor(diff).diffs.push(diff);
  return parts;
};

/**
 * Makes a snapshot of the thread as it is now and puts it behind its public
 * link: a new link, or the one there is. Resolves to the link's token.
 */
export const publishThread = async (
  userId: string,
  conversationId: Id<"conversations">,
) => {
  const args = { internalKey: getInternalKey(), userId, conversationId };
  const source = await convex.query(api.threadSharing.source, args);
  const { shareId, version, startedAt } = await convex.mutation(
    api.threadSharing.begin,
    args,
  );
  const { messages, truncated } = await readMessages(args, startedAt);
  const found: FoundSecrets = { variables: [], values: [] };
  const changes = await readChanges(args, source.branchId, found);
  const authors = messages.flatMap((message) => message.userId ?? []);
  const secrets = await loadSecrets(args, source, found, authors);

  const snapshot = buildSnapshot({
    title: source.title,
    messages,
    changes,
    redact: createRedactor(secrets),
    truncated,
  });
  if (snapshot.turns.length === 0) {
    throw new HttpError(
      400,
      "There's nothing to share yet. Wait for the first reply, then try again.",
    );
  }

  const share = { ...args, shareId, version };
  for (const part of toParts(snapshot)) {
    await convex.mutation(api.threadSharing.addPart, { ...share, ...part });
  }
  return convex.mutation(api.threadSharing.finish, {
    ...share,
    title: snapshot.title,
    publishedAt: startedAt,
    truncated: snapshot.truncated,
  });
};
