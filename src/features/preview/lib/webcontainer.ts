import { WebContainer } from "@webcontainer/api";

/**
 * Only one WebContainer can exist per page, so boot and teardown are funneled
 * through these two module-level promises. A boot always waits for the
 * previous teardown to finish.
 */
let bootPromise: Promise<WebContainer> | null = null;
let teardownPromise: Promise<void> = Promise.resolve();

export const getWebContainer = () => {
  if (!bootPromise) {
    const pending = teardownPromise.then(() =>
      WebContainer.boot({
        coep: "credentialless",
        workdirName: "project",
        forwardPreviewErrors: "exceptions-only",
      }),
    );
    pending.catch(() => {
      if (bootPromise === pending) bootPromise = null;
    });
    bootPromise = pending;
  }
  return bootPromise;
};

export const teardownWebContainer = () => {
  const pending = bootPromise;
  bootPromise = null;
  if (pending) {
    teardownPromise = pending.then(
      (container) => container.teardown(),
      () => undefined,
    );
  }
  return teardownPromise;
};
