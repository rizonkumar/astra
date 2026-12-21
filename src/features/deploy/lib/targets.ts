/**
 * Deploy targets and framework detection, shared by the deploy dialog,
 * Settings → Providers and the server-side deploy job.
 */

export type DeployTargetId = "vercel" | "netlify";

export interface DeployTargetInfo {
  id: DeployTargetId;
  label: string;
  /** Where to create a token. */
  tokenUrl: string;
  /** One line on how to get it. */
  tokenHelp: string;
  tokenPlaceholder: string;
  /** Builds the source itself (Vercel) or serves files as uploaded (Netlify). */
  builds: boolean;
}

export const DEPLOY_TARGETS: Record<DeployTargetId, DeployTargetInfo> = {
  vercel: {
    id: "vercel",
    label: "Vercel",
    tokenUrl: "https://vercel.com/account/settings/tokens",
    tokenHelp:
      "In Vercel, open Account Settings → Tokens, create a token with your personal scope and paste it here.",
    tokenPlaceholder: "Vercel access token",
    builds: true,
  },
  netlify: {
    id: "netlify",
    label: "Netlify",
    tokenUrl:
      "https://app.netlify.com/user/applications#personal-access-tokens",
    tokenHelp:
      "In Netlify, open User settings → Applications → Personal access tokens, create one and paste it here.",
    tokenPlaceholder: "Netlify personal access token",
    builds: false,
  },
};

export const DEPLOY_TARGET_LIST = Object.values(DEPLOY_TARGETS);

export type FrameworkId = "nextjs" | "vite" | "static" | "other";

export interface BuildSettings {
  framework: FrameworkId;
  /** Empty means the host's default for the framework. */
  buildCommand: string;
  outputDirectory: string;
  installCommand: string;
}

export const FRAMEWORKS: Record<
  FrameworkId,
  { label: string; defaults: Omit<BuildSettings, "framework"> }
> = {
  nextjs: {
    label: "Next.js",
    defaults: {
      buildCommand: "next build",
      outputDirectory: ".next",
      installCommand: "npm install",
    },
  },
  vite: {
    label: "Vite",
    defaults: {
      buildCommand: "npm run build",
      outputDirectory: "dist",
      installCommand: "npm install",
    },
  },
  static: {
    label: "Static HTML",
    defaults: { buildCommand: "", outputDirectory: ".", installCommand: "" },
  },
  other: {
    label: "Other",
    defaults: {
      buildCommand: "npm run build",
      outputDirectory: "",
      installCommand: "npm install",
    },
  },
};

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** Vite, Next or plain HTML, from package.json and the root files. */
export const detectFramework = (
  paths: Iterable<string>,
  packageJson: string | null,
): FrameworkId => {
  if (packageJson) {
    try {
      const pkg = JSON.parse(packageJson) as PackageJson;
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if ("next" in deps) return "nextjs";
      if ("vite" in deps) return "vite";
    } catch {
      // Not valid JSON: decide by files.
    }
  }
  const all = new Set(paths);
  if (all.has("index.html") || all.has("public/index.html")) {
    return packageJson ? "other" : "static";
  }
  return "other";
};

/**
 * Netlify serves files as uploaded: the folder to publish. Static sites
 * publish the project root; built apps need their build output in Flint.
 */
export const netlifyPublishDir = (settings: BuildSettings) => {
  const dir = settings.outputDirectory.trim().replace(/^\.?\/+|\/+$/g, "");
  if (dir === "" || dir === ".") return "";
  return dir;
};

/** Vercel project names: lowercase letters, digits, ".", "_" and "-", ≤ 100. */
export const toVercelName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{3,}/g, "--")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, 100) || "flint-project";

/** Netlify site names are subdomains: lowercase letters, digits and "-", ≤ 63. */
export const toNetlifyName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63) || "flint-site";

export const normalizeDeployName = (target: DeployTargetId, name: string) =>
  target === "vercel" ? toVercelName(name) : toNetlifyName(name);

export type DeployStatus =
  "queued" | "uploading" | "building" | "ready" | "error" | "canceled";

export const isFinished = (status: DeployStatus) =>
  status === "ready" || status === "error" || status === "canceled";
