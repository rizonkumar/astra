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

const nextConfig: NextConfig = {
  // The dev-only route badge sits over the IDE's activity bar and status bar.
  devIndicators: false,
  async headers() {
    return [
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
