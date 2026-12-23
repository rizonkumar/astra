/** Example env files carry no secrets and are fine to publish. */
const ENV_TEMPLATE = /\.(example|sample|template|dist)$/i;

const CREDENTIAL_FILES = new Set([
  ".envrc",
  ".dev.vars",
  ".npmrc",
  ".yarnrc",
  ".yarnrc.yml",
  ".pypirc",
  ".netrc",
  ".git-credentials",
  ".htpasswd",
  "id_rsa",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519",
  "credentials.json",
  "service-account.json",
]);

const CREDENTIAL_EXTENSIONS =
  /\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx|ovpn)$/i;

/** Folders that hold credentials: a Git config can have a token in it too. */
const CREDENTIAL_DIRS = new Set([".git", ".ssh", ".aws", ".kube", ".gnupg"]);

/** Folders that hold host state or dependencies, never part of a site. */
const NEVER_DEPLOYED_DIRS = new Set([
  ...CREDENTIAL_DIRS,
  "node_modules",
  ".netlify",
  ".vercel",
  ".turbo",
  ".ds_store",
]);

/**
 * Whether a file could hold credentials: `.env`, `.env.*` and `*.env`
 * (except templates), npm/netrc-style config, private keys and certificates.
 * Deploys and share links make files public, so none of these go into them.
 */
export const isSecretFile = (path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  if (name === ".env" || name.startsWith(".env.") || name.endsWith(".env")) {
    return !ENV_TEMPLATE.test(name);
  }
  return CREDENTIAL_FILES.has(name) || CREDENTIAL_EXTENSIONS.test(name);
};

/** Whether any folder on the path is host state or dependencies. */
export const isInNeverDeployedDir = (path: string) =>
  path.split("/").some((name) => NEVER_DEPLOYED_DIRS.has(name.toLowerCase()));

/** Whether a folder of this name holds credentials, whatever is in it. */
export const isSecretDir = (name: string) =>
  CREDENTIAL_DIRS.has(name.toLowerCase());

/** Whether a file, or a folder around it, may hold secrets. */
export const isSecretPath = (path: string) =>
  isSecretFile(path) || path.split("/").some(isSecretDir);
