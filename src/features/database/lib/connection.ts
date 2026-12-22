/** Reads a Postgres connection string from Supabase or Neon. */

export type DatabaseProvider = "supabase" | "neon" | "postgres";

export const PROVIDER_LABELS: Record<DatabaseProvider, string> = {
  supabase: "Supabase",
  neon: "Neon",
  postgres: "Postgres",
};

export interface DatabaseConnection {
  provider: DatabaseProvider;
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  /** The project's id at Supabase, which its web address starts with. */
  supabaseRef?: string;
}

/** Shown to the user as it is. */
export class ConnectionStringError extends Error {}

const DEFAULT_PORT = 5432;
/** Postgres, and Supabase's connection pooler. */
const PORTS = new Set([DEFAULT_PORT, 6543]);
const PATTERN =
  /^postgres(?:ql)?:\/\/([^:/?#]+):(.*)@([^@:/?#]+)(?::(\d+))?\/([^/?#]+)(?:\?.*)?$/s;

const decode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    // A password with a bare "%" was pasted as it is.
    return value;
  }
};

const providerOf = (host: string): DatabaseProvider | null => {
  if (host.endsWith(".neon.tech")) return "neon";
  if (
    host.endsWith(".pooler.supabase.com") ||
    /^db\.[a-z0-9]+\.supabase\.co$/.test(host)
  ) {
    return "supabase";
  }
  return null;
};

/** Copied from docs a string may come as `psql "postgres://…"` or in quotes. */
export const cleanConnectionString = (text: string) =>
  text
    .trim()
    .replace(/^psql\s+/, "")
    .replace(/^(['"])(.*)\1$/s, "$2")
    .trim();

/**
 * The parts of a connection string. Only hosts of Supabase and Neon are let
 * through, so it can't point the server at anything else; `extraHosts` are
 * ones whoever runs this copy of Flint allows too. Options in the string are
 * left out on purpose: some name files on the server.
 */
export const parseConnectionString = (
  text: string,
  extraHosts: readonly string[] = [],
): DatabaseConnection => {
  const match = PATTERN.exec(cleanConnectionString(text));
  if (!match) {
    throw new ConnectionStringError(
      "That isn't a connection string. It starts with postgresql:// and has a user, a password, a host and a database.",
    );
  }
  const [, rawUser, rawPassword, rawHost, rawPort, rawDatabase] = match;
  const password = decode(rawPassword);
  if (/^\[.*\]$/.test(password) || !password) {
    throw new ConnectionStringError(
      "Replace the password placeholder with your database password.",
    );
  }
  const host = rawHost.toLowerCase();
  const user = decode(rawUser);
  const provider =
    providerOf(host) ?? (extraHosts.includes(host) ? "postgres" : null);
  if (!provider) {
    throw new ConnectionStringError(
      "Flint connects to Supabase and Neon databases. Copy the connection string from their dashboard.",
    );
  }
  const port = rawPort ? Number(rawPort) : DEFAULT_PORT;
  if (provider !== "postgres" && !PORTS.has(port)) {
    throw new ConnectionStringError("The port should be 5432 or 6543.");
  }
  const supabaseRef =
    provider === "supabase"
      ? (/^db\.([a-z0-9]+)\./.exec(host)?.[1] ??
        /^[^.]+\.([a-z0-9]+)$/.exec(user)?.[1])
      : undefined;
  return {
    provider,
    host,
    port,
    user,
    password,
    database: decode(rawDatabase),
    ...(supabaseRef && { supabaseRef }),
  };
};

/** The provider a string being typed points at, for the form. */
export const guessProvider = (text: string): DatabaseProvider | null => {
  const host = /@([^@:/?#]+)/.exec(text)?.[1];
  return host ? providerOf(host.toLowerCase()) : null;
};

/** What is wrong with a Supabase key for the browser, or null when it fits. */
export const browserKeyError = (key: string) => {
  const secret =
    "That is a secret key, which must never reach a browser. Use the publishable (or anon) key.";
  if (key.startsWith("sb_secret_")) return secret;
  if (key.startsWith("sb_publishable_")) return null;
  const payload = /^eyJ[\w-]+\.([\w-]+)\.[\w-]+$/.exec(key)?.[1];
  if (payload) {
    try {
      const { role } = JSON.parse(
        atob(payload.replace(/-/g, "+").replace(/_/g, "/")),
      ) as { role?: string };
      return role === "anon" ? null : secret;
    } catch {
      // Not a token after all.
    }
  }
  return "That doesn't look like a Supabase key. It starts with sb_publishable_ or eyJ.";
};

/** What a framework wants before the names of variables the browser gets. */
const publicPrefix = (packageJson: string | null) => {
  if (!packageJson) return "";
  try {
    const { dependencies, devDependencies } = JSON.parse(packageJson) as Record<
      string,
      Record<string, string> | undefined
    >;
    const has = (name: string) =>
      Boolean(dependencies?.[name] ?? devDependencies?.[name]);
    if (has("next")) return "NEXT_PUBLIC_";
    return has("vite") ? "VITE_" : "";
  } catch {
    return "";
  }
};

/** The environment variables the project's own code connects with. */
export const appVariables = (
  { provider, supabaseRef }: DatabaseConnection,
  {
    connectionString,
    browserKey,
    packageJson,
  }: {
    connectionString: string;
    browserKey?: string;
    packageJson: string | null;
  },
): Record<string, string> => {
  if (provider !== "supabase") {
    return { DATABASE_URL: cleanConnectionString(connectionString) };
  }
  // Its database password isn't for the app: supabase-js uses the web API.
  const prefix = publicPrefix(packageJson);
  return {
    ...(supabaseRef && {
      [`${prefix}SUPABASE_URL`]: `https://${supabaseRef}.supabase.co`,
    }),
    ...(browserKey && { [`${prefix}SUPABASE_PUBLISHABLE_KEY`]: browserKey }),
  };
};
