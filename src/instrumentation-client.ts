import * as Sentry from "@sentry/nextjs";

import { baseSentryOptions } from "@/lib/sentry-options";

Sentry.init({
  ...baseSentryOptions,
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: baseSentryOptions.enabled ? 1 : 0,
  integrations: baseSentryOptions.enabled
    ? [Sentry.replayIntegration({ maskAllText: true, blockAllMedia: true })]
    : [],
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
