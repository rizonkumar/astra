import {
  addIntegration,
  captureRouterTransitionStart,
  init,
} from "@sentry/nextjs";

import { onIdle } from "@/lib/on-idle";
import { baseSentryOptions } from "@/lib/sentry-options";

init({
  ...baseSentryOptions,
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: baseSentryOptions.enabled ? 1 : 0,
});

// The recorder is a third of Sentry and only fills a buffer until something
// fails, so it starts once the page has settled. Errors are caught from the
// first moment; one before that has no recording.
if (baseSentryOptions.enabled) {
  onIdle(() => {
    import("@/lib/sentry-replay")
      .then(({ replayIntegration }) =>
        addIntegration(
          replayIntegration({ maskAllText: true, blockAllMedia: true }),
        ),
      )
      .catch(() => undefined);
  });
}

export const onRouterTransitionStart = captureRouterTransitionStart;
