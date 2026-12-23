import { createPrivateKey, createSign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

import { test as base, expect, type Page } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  DEV_AUTH_AUDIENCE,
  DEV_AUTH_ISSUER,
  DEV_AUTH_KEY_ID,
} from "../../src/features/auth/lib/dev-auth-shared";
import type { AvailableModelsResponse } from "../../src/lib/ai/model-ref";

/**
 * Shared setup for the specs. They run against the local, no-login mode
 * (FLINT_DEV_AUTH): the app's dev token route signs a Convex JWT for the
 * local user, so specs can seed and clean up data straight through Convex
 * instead of clicking through setup every time.
 */

const CONVEX_URL =
  process.env.E2E_CONVEX_URL ??
  process.env.NEXT_PUBLIC_CONVEX_URL ??
  "http://127.0.0.1:3210";

/** Every project a spec creates is named with this prefix, then removed. */
export const E2E_PREFIX = "e2e-";

export const uniqueName = (label: string) =>
  `${E2E_PREFIX}${label}-${Date.now().toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;

export type TemplateId = "vite-react" | "nextjs" | "express" | "static";

export interface Backend {
  client: ConvexHttpClient;
  /** Creates a project from a starter; it is deleted after the test. */
  seedProject: (
    template: TemplateId,
    label?: string,
  ) => Promise<Id<"projects">>;
  /** Removes a project created through the UI after the test. */
  track: (projectId: string) => void;
  /**
   * Removes projects with this name created during the test, for flows that
   * create a project before its id shows in the URL (e.g. folder imports).
   */
  trackByName: (name: string) => void;
}

/** The project id in an `/projects/<id>` or `/agent/<id>` URL. */
export const projectIdFromUrl = (url: string) => {
  const match = /\/(?:projects|agent)\/([a-z0-9]+)/.exec(new URL(url).pathname);
  if (!match) throw new Error(`No project id in ${url}`);
  return match[1];
};

/** How the page says that its security policy blocked something. */
const CSP_MARK = "[csp blocked]";

export const test = base.extend<{ backend: Backend; policy: string[] }>({
  // In every spec: nothing the app does itself may break its security policy.
  // The value is what was blocked so far.
  policy: [
    async ({ page }, provide) => {
      const blocked: string[] = [];
      page.on("console", (message) => {
        if (message.text().startsWith(CSP_MARK)) blocked.push(message.text());
      });
      await page.addInitScript((mark) => {
        // The app in the preview has its own rules, or none.
        if (window.top !== window) return;
        document.addEventListener("securitypolicyviolation", (event) => {
          console.log(
            `${mark} ${event.effectiveDirective} ${event.blockedURI} from ${event.sourceFile}:${event.lineNumber} on ${location.pathname}`,
          );
        });
      }, CSP_MARK);
      await provide(blocked);
      expect(blocked).toEqual([]);
    },
    { auto: true },
  ],
  backend: async ({ baseURL, request }, provide) => {
    const response = await request.get(`${baseURL}/api/dev-auth/token`);
    if (!response.ok()) {
      throw new Error(
        `Dev auth token route answered ${response.status()}: run the app in local mode (npm run dev:local).`,
      );
    }
    const { token } = (await response.json()) as { token: string };
    const client = new ConvexHttpClient(CONVEX_URL);
    client.setAuth(token);

    const created = new Set<string>();
    const names = new Set<string>();
    // Projects that already exist, by id. Comparing creation times with this
    // machine's clock would trip over clock skew against the backend.
    const existing = new Set(
      (await client.query(api.projects.get, {})).map((project) => project._id),
    );
    await provide({
      client,
      seedProject: async (template, label = template) => {
        const id = await client.mutation(api.projects.createFromTemplate, {
          templateId: template,
          name: uniqueName(label),
        });
        created.add(id);
        return id;
      },
      track: (projectId) => created.add(projectId),
      trackByName: (name) => names.add(name),
    });

    if (names.size > 0) {
      const projects = await client.query(api.projects.get, {});
      for (const project of projects) {
        if (names.has(project.name) && !existing.has(project._id)) {
          created.add(project._id);
        }
      }
    }

    for (const id of created) {
      await client
        .mutation(api.trash.deleteProject, { id: id as Id<"projects"> })
        .catch(() => {
          // Already gone (e.g. the spec deleted it).
        });
    }
  },
});

export { expect };

/** A value from the environment, else from `.env.local`. */
const localEnv = (name: string) => {
  const file = existsSync(".env.local")
    ? readFileSync(".env.local", "utf8")
    : "";
  const value =
    process.env[name] ??
    new RegExp(`^${name}=["']?([^"'\\n]+)`, "m").exec(file)?.[1];
  if (!value) throw new Error(`Set ${name} to run this spec.`);
  return value;
};

/** What the app's server uses to talk to Convex, so the spec can act as the agent. */
export const internalKey = () => localEnv("FLINT_CONVEX_INTERNAL_KEY");

const base64url = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

/** A Convex client signed in as someone other than the browser's user. */
export const signInAs = (id: string, name: string) => {
  const key = createPrivateKey(
    localEnv("FLINT_DEV_AUTH_PRIVATE_KEY").replace(/\\n/g, "\n"),
  );
  const now = Math.floor(Date.now() / 1000);
  const input = [
    { alg: "RS256", typ: "JWT", kid: DEV_AUTH_KEY_ID },
    {
      iss: DEV_AUTH_ISSUER,
      aud: DEV_AUTH_AUDIENCE,
      sub: id,
      name,
      iat: now,
      exp: now + 3600,
    },
  ]
    .map(base64url)
    .join(".");
  const signature = createSign("RSA-SHA256")
    .update(input)
    .sign(key)
    .toString("base64url");
  const client = new ConvexHttpClient(CONVEX_URL);
  client.setAuth(`${input}.${signature}`);
  return client;
};

/** Waits for the dashboard's hero, i.e. the app is signed in and loaded. */
export const openDashboard = async (page: Page) => {
  await page.goto("/projects");
  await expect(
    page.getByRole("heading", { name: "What are we building?" }),
  ).toBeVisible();
};

/** Offers every hosted model as if its key was saved, so pickers have something to list. */
export const offerAllModels = (page: Page) =>
  page.route("**/api/models", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as AvailableModelsResponse;
    await route.fulfill({
      json: {
        ...body,
        providers: body.providers.map((provider) => ({
          ...provider,
          available: provider.available || provider.id !== "ollama",
        })),
        models: body.models.map((model) => ({
          ...model,
          available: true,
          reason: undefined,
        })),
      },
    });
  });
