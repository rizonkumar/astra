/**
 * Netlify API: create a site once per project (`POST /api/v1/sites`), deploy
 * a zip of the files to publish (`POST /api/v1/sites/:id/deploys` with
 * `Content-Type: application/zip`), then poll `GET /api/v1/deploys/:id`.
 * Netlify serves the zip as is: it doesn't run a build for zip deploys.
 */

import "server-only";
import type { DeployStatus } from "../lib/targets";
import { DeployApiError, requestJson, type Fetch } from "./http";

export const NETLIFY_API = "https://api.netlify.com/api/v1";
const LABEL = "Netlify";

export interface NetlifySite {
  id: string;
  name?: string;
  ssl_url?: string;
  url?: string;
  admin_url?: string;
}

export interface NetlifyDeploy {
  id: string;
  site_id?: string;
  state?: string;
  ssl_url?: string;
  deploy_ssl_url?: string;
  admin_url?: string;
  error_message?: string | null;
}

export const verifyNetlifyToken = (fetchFn: Fetch, token: string) =>
  requestJson<{ email?: string }>(fetchFn, LABEL, `${NETLIFY_API}/user`, token);

/**
 * Creates a site named after the project; site names are global, so a
 * taken name (422) is retried once with a random suffix.
 */
export const createNetlifySite = async (
  fetchFn: Fetch,
  token: string,
  name: string,
): Promise<NetlifySite> => {
  const create = (siteName: string) =>
    requestJson<NetlifySite>(fetchFn, LABEL, `${NETLIFY_API}/sites`, token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: siteName }),
    });
  try {
    return await create(name);
  } catch (error) {
    if (!(error instanceof DeployApiError) || error.status !== 422) throw error;
    const suffix = crypto.randomUUID().slice(0, 5);
    return await create(`${name.slice(0, 57)}-${suffix}`);
  }
};

export const deployNetlifyZip = (
  fetchFn: Fetch,
  token: string,
  siteId: string,
  zip: Blob,
) =>
  requestJson<NetlifyDeploy>(
    fetchFn,
    LABEL,
    `${NETLIFY_API}/sites/${encodeURIComponent(siteId)}/deploys`,
    token,
    {
      method: "POST",
      headers: { "Content-Type": "application/zip" },
      body: zip,
    },
  );

export const getNetlifyDeploy = (fetchFn: Fetch, token: string, id: string) =>
  requestJson<NetlifyDeploy>(
    fetchFn,
    LABEL,
    `${NETLIFY_API}/deploys/${encodeURIComponent(id)}`,
    token,
  );

/** Netlify's deploy state as a Flint deploy status. */
export const netlifyStatus = (state: string | undefined): DeployStatus => {
  switch (state) {
    case "ready":
      return "ready";
    case "error":
    case "rejected":
      return "error";
    case "new":
    case "enqueued":
      return "queued";
    case "uploading":
    case "uploaded":
      return "uploading";
    default:
      // preparing, prepared, processing, processed, building, retrying…
      return "building";
  }
};

export const netlifyUrl = (deploy: NetlifyDeploy) =>
  deploy.ssl_url ?? deploy.deploy_ssl_url ?? undefined;
