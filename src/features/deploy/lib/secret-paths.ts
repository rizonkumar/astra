/** Example env files carry no secrets and are fine to deploy. */
const ENV_TEMPLATE = /\.(example|sample|template|dist)$/i;

const CREDENTIAL_FILES = new Set([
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

/** Folders that hold host state or dependencies, never part of a site. */
const NEVER_DEPLOYED_DIRS = new Set([
  "node_modules",
  ".git",
  // Per-user credential stores.
  ".ssh",
  ".aws",
  ".kube",
  ".gnupg",
  ".netlify",
  ".vercel",
  ".turbo",
  ".ds_store",
]);

/**
 * Whether a file could hold credentials: `.env` and `.env.*` (except
 * templates), npm/netrc-style config, private keys and certificates. A
 * zip deploy serves its files publicly, so none of these go up.
 */
export const isSecretFile = (path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  if (name === ".env" || name.startsWith(".env.")) {
    return !ENV_TEMPLATE.test(name);
  }
  return CREDENTIAL_FILES.has(name) || CREDENTIAL_EXTENSIONS.test(name);
};

/** Whether any folder on the path is host state or dependencies. */
export const isInNeverDeployedDir = (path: string) =>
  path.split("/").some((name) => NEVER_DEPLOYED_DIRS.has(name.toLowerCase()));
