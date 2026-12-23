import type * as Sentry from "@sentry/nextjs";

import { redactSecrets } from "./redact-secrets";

type SentryOptions = NonNullable<Parameters<typeof Sentry.init>[0]>;

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

/**
 * Shared Sentry options for the browser, Node and edge runtimes. Sentry is
 * disabled entirely when `NEXT_PUBLIC_SENTRY_DSN` is not set. Prompts contain
 * users' source code, so request bodies, cookies and AI inputs/outputs are
 * never collected.
 */
export const baseSentryOptions = {
  dsn,
  enabled: Boolean(dsn),
  environment: process.env.NODE_ENV,
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpBodies: [],
    genAI: { inputs: false, outputs: false },
  },
  // Requests are kept with their address, which can itself be a secret.
  beforeBreadcrumb: (breadcrumb) => {
    const url: unknown = breadcrumb.data?.url;
    return typeof url === "string"
      ? { ...breadcrumb, data: { ...breadcrumb.data, url: redactSecrets(url) } }
      : breadcrumb;
  },
} satisfies SentryOptions;
