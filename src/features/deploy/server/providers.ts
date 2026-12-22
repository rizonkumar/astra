/**
 * One interface over the hosts for the deploy job: start a deploy from a
 * list of files, then poll it. Pure apart from `fetch`, which is passed in
 * (and mocked in `providers.test.ts`).
 */

import "server-only";
import { createZip } from "@/features/settings/lib/zip";

import type {
  BuildSettings,
  DeployStatus,
  DeployTargetId,
} from "../lib/targets";
import type { Fetch } from "./http";
import {
  createNetlifySite,
  deployNetlifyZip,
  getNetlifyDeploy,
  netlifyStatus,
  netlifyUrl,
} from "./netlify";
import {
  createVercelDeployment,
  getVercelDeployment,
  getVercelLog,
  uploadVercelFiles,
  vercelStatus,
  vercelUrl,
  type DeployFile,
} from "./vercel";

export interface StartedDeploy {
  providerDeployId: string;
  url?: string;
  inspectUrl?: string;
  siteId?: string;
  status: DeployStatus;
}

export interface DeployProgress {
  status: DeployStatus;
  url?: string;
  /** Full log tail (replaces the previous one) when the host has logs. */
  log?: string;
  error?: string;
}

export const startDeploy = async (
  fetchFn: Fetch,
  {
    target,
    token,
    name,
    files,
    settings,
    env,
    siteId,
    onLog,
    onSite,
  }: {
    target: DeployTargetId;
    token: string;
    name: string;
    files: DeployFile[];
    settings: BuildSettings;
    /** Vercel: the project's variables. Netlify gets built files only. */
    env?: Record<string, string>;
    /** Netlify: the site earlier deploys of this project went to. */
    siteId?: string | null;
    onLog?: (line: string) => Promise<unknown> | void;
    /** Called as soon as a Netlify site exists, so a retry reuses it. */
    onSite?: (siteId: string) => Promise<unknown> | void;
  },
): Promise<StartedDeploy> => {
  if (target === "vercel") {
    await onLog?.(`Uploading ${files.length} files to Vercel…`);
    const refs = await uploadVercelFiles(fetchFn, token, files);
    await onLog?.("Creating the deployment…");
    const deployment = await createVercelDeployment(fetchFn, token, {
      name,
      files: refs,
      settings,
      env,
    });
    return {
      providerDeployId: deployment.id,
      url: vercelUrl(deployment),
      inspectUrl: deployment.inspectorUrl,
      status: vercelStatus(deployment.readyState),
    };
  }

  let site = siteId ?? null;
  let inspectUrl: string | undefined;
  if (!site) {
    await onLog?.(`Creating the Netlify site ${name}…`);
    const created = await createNetlifySite(fetchFn, token, name);
    site = created.id;
    inspectUrl = created.admin_url;
    await onSite?.(site);
  }
  await onLog?.(`Uploading ${files.length} files as a zip…`);
  const zip = createZip(files.map(({ path, data }) => ({ path, data })));
  const deploy = await deployNetlifyZip(fetchFn, token, site, zip);
  return {
    providerDeployId: deploy.id,
    url: netlifyUrl(deploy),
    inspectUrl: deploy.admin_url ?? inspectUrl,
    siteId: site,
    status: netlifyStatus(deploy.state),
  };
};

export const pollDeploy = async (
  fetchFn: Fetch,
  {
    target,
    token,
    providerDeployId,
  }: { target: DeployTargetId; token: string; providerDeployId: string },
): Promise<DeployProgress> => {
  if (target === "vercel") {
    const deployment = await getVercelDeployment(
      fetchFn,
      token,
      providerDeployId,
    );
    const status = vercelStatus(deployment.readyState);
    // The log is a nice-to-have: a failed read keeps the last tail.
    const log = await getVercelLog(fetchFn, token, providerDeployId).catch(
      () => undefined,
    );
    return {
      status,
      url: vercelUrl(deployment),
      log: log || undefined,
      error:
        status === "error"
          ? (deployment.errorMessage ?? "The build failed. See the log.")
          : undefined,
    };
  }
  const deploy = await getNetlifyDeploy(fetchFn, token, providerDeployId);
  const status = netlifyStatus(deploy.state);
  return {
    status,
    url: netlifyUrl(deploy),
    error:
      status === "error"
        ? (deploy.error_message ?? "Netlify couldn't publish the files.")
        : undefined,
  };
};
