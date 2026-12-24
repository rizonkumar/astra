import { existsSync } from "node:fs";

import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

/**
 * WebContainers need a cross-origin isolated page (SharedArrayBuffer). The
 * headers are scoped to the IDE and the Agent layout (both run agent
 * commands) so Clerk's hosted flows and the rest of the app keep working
 * without isolation.
 */
const crossOriginIsolationHeaders = [
  { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

/**
 * Baseline hardening for every route. The Content-Security-Policy is made for
 * each request, with a nonce, in `src/proxy.ts`.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Flint is never embedded by another site.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(self), geolocation=(), payment=()",
  },
  // Browsers ignore this over plain http (local development).
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
];

/**
 * The Inngest middleware needs an older `@sentry/core`, so npm gives every
 * Sentry package a copy of its own, all the same version. In the browser they
 * share one. (Without the folder npm found a better layout by itself.)
 */
const SENTRY_CORE =
  "./node_modules/@sentry/nextjs/node_modules/@sentry/core/build/esm";
const oneSentryCore: Record<string, { browser: string }> = existsSync(
  SENTRY_CORE,
)
  ? {
      "@sentry/core": { browser: `${SENTRY_CORE}/index.js` },
      "@sentry/core/browser": { browser: `${SENTRY_CORE}/browser.js` },
    }
  : {};

const nextConfig: NextConfig = {
  turbopack: { resolveAlias: oneSentryCore },
  // The dev-only route badge sits over the IDE's activity bar and status bar.
  devIndicators: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // The notification worker: always the current one, and it may load
        // nothing from anywhere else.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Content-Security-Policy", value: "default-src 'self'" },
          crossOriginIsolationHeaders[0],
        ],
      },
      {
        // An isolated page may only start workers that carry this header too
        // (the editor's TypeScript service).
        source: "/_next/static/:path*",
        headers: [crossOriginIsolationHeaders[0]],
      },
      {
        source: "/projects/:path*",
        headers: crossOriginIsolationHeaders,
      },
      {
        source: "/agent/:path*",
        headers: crossOriginIsolationHeaders,
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG ?? "astra-9d",
  project: process.env.SENTRY_PROJECT ?? "astra",
  silent: !process.env.CI,
  widenClientFileUpload: true,
  tunnelRoute: "/monitoring",
  webpack: {
    automaticVercelMonitors: true,
    treeshake: {
      removeDebugLogging: true,
    },
  },
});
