/**
 * Vercel REST API: upload files by SHA-1 (`POST /v2/files`), create a
 * deployment from them (`POST /v13/deployments`), then poll it
 * (`GET /v13/deployments/:id`) and its build log
 * (`GET /v3/deployments/:id/events`). Vercel builds the source itself.
 */

import "server-only";
import { createHash } from "node:crypto";

import { cleanLog } from "../lib/build-log";
import type { BuildSettings, DeployStatus } from "../lib/targets";
import { requestJson, type Fetch } from "./http";

export const VERCEL_API = "https://api.vercel.com";
const LABEL = "Vercel";
const UPLOAD_CONCURRENCY = 6;

export interface DeployFile {
  path: string;
  data: Uint8Array;
}

export interface VercelDeployment {
  id: string;
  url?: string;
  readyState?: string;
  inspectorUrl?: string;
  errorMessage?: string;
  alias?: string[];
}

interface VercelEvent {
  type?: string;
  created?: number;
  text?: string;
  payload?: { text?: string };
}

const sha1 = (data: Uint8Array) =>
  createHash("sha1").update(data).digest("hex");

/** A token check: who the token belongs to. */
export const verifyVercelToken = (fetchFn: Fetch, token: string) =>
  requestJson<{ user: { username?: string } }>(
    fetchFn,
    LABEL,
    `${VERCEL_API}/v2/user`,
    token,
  );

/** Uploads each file once (Vercel skips ones it already has) and returns the refs. */
export const uploadVercelFiles = async (
  fetchFn: Fetch,
  token: string,
  files: DeployFile[],
  onProgress?: (done: number) => void,
) => {
  const refs = files.map((file) => ({
    file: file.path,
    sha: sha1(file.data),
    size: file.data.byteLength,
  }));
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < files.length) {
      const index = next++;
      const { data } = files[index];
      await requestJson<unknown>(
        fetchFn,
        LABEL,
        `${VERCEL_API}/v2/files`,
        token,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(data.byteLength),
            "x-vercel-digest": refs[index].sha,
          },
          body: data as Uint8Array<ArrayBuffer>,
        },
      );
      done += 1;
      onProgress?.(done);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(UPLOAD_CONCURRENCY, files.length) }, worker),
  );
  return refs;
};

const VERCEL_FRAMEWORK: Record<BuildSettings["framework"], string | null> = {
  nextjs: "nextjs",
  vite: "vite",
  static: null,
  other: null,
};

const orNull = (value: string) => (value.trim() ? value.trim() : null);

export const createVercelDeployment = (
  fetchFn: Fetch,
  token: string,
  {
    name,
    files,
    settings,
    env,
  }: {
    name: string;
    files: { file: string; sha: string; size: number }[];
    settings: BuildSettings;
    /** Set for the build and for the running site. */
    env?: Record<string, string>;
  },
) =>
  requestJson<VercelDeployment>(
    fetchFn,
    LABEL,
    `${VERCEL_API}/v13/deployments?skipAutoDetectionConfirmation=1`,
    token,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        files,
        target: "production",
        ...(env && Object.keys(env).length > 0 && { env, build: { env } }),
        projectSettings: {
          framework: VERCEL_FRAMEWORK[settings.framework],
          buildCommand: orNull(settings.buildCommand),
          outputDirectory:
            settings.framework === "static"
              ? null
              : orNull(settings.outputDirectory),
          installCommand: orNull(settings.installCommand),
        },
      }),
    },
  );

export const getVercelDeployment = (
  fetchFn: Fetch,
  token: string,
  id: string,
) =>
  requestJson<VercelDeployment>(
    fetchFn,
    LABEL,
    `${VERCEL_API}/v13/deployments/${encodeURIComponent(id)}`,
    token,
  );

const LOG_EVENTS = new Set(["stdout", "stderr", "command", "fatal"]);

/**
 * The newest build log lines, oldest first, without colours. Builds print
 * secrets: `redactBuildText` must go over it before it is stored or shown.
 */
export const getVercelLog = async (
  fetchFn: Fetch,
  token: string,
  id: string,
  limit = 60,
  timeoutMs?: number,
) => {
  const events = await requestJson<VercelEvent[]>(
    fetchFn,
    LABEL,
    `${VERCEL_API}/v3/deployments/${encodeURIComponent(id)}/events?builds=1&direction=backward&limit=${limit}`,
    token,
    timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : undefined,
  );
  return cleanLog(
    events
      .filter((event) => LOG_EVENTS.has(event.type ?? ""))
      .map((event) => event.payload?.text ?? event.text ?? "")
      .filter(Boolean)
      .reverse()
      .join("\n"),
  );
};

/** Vercel's readyState as a Flint deploy status. */
export const vercelStatus = (readyState: string | undefined): DeployStatus => {
  switch (readyState) {
    case "READY":
      return "ready";
    case "ERROR":
      return "error";
    case "CANCELED":
      return "canceled";
    case "BUILDING":
    case "INITIALIZING":
      return "building";
    default:
      return "queued";
  }
};

export const vercelUrl = (deployment: VercelDeployment) => {
  const host = deployment.alias?.[0] ?? deployment.url;
  return host ? `https://${host.replace(/^https?:\/\//, "")}` : undefined;
};
