/** This browser's side of Web Push: the service worker and its subscription. */
export const SERVICE_WORKER_URL = "/sw.js";

export interface PushKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const toBase64Url = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** Registers the worker, or null where there is none (plain http, old browsers). */
export const registerWorker = async () => {
  if (!("serviceWorker" in navigator)) return null;
  await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
    updateViaCache: "none",
  });
  return navigator.serviceWorker.ready;
};

const currentSubscription = async () => {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  const registration =
    await navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL);
  return (await registration?.pushManager?.getSubscription()) ?? null;
};

/**
 * Subscribes this browser with the server's key, replacing a subscription
 * made with an older one. Null where push isn't available.
 */
export const subscribeToPush = async (
  publicKey: string,
): Promise<PushKeys | null> => {
  const registration = await registerWorker();
  if (!registration?.pushManager) return null;
  let subscription = await registration.pushManager.getSubscription();
  const key = subscription?.options.applicationServerKey;
  if (subscription && key && toBase64Url(key) !== publicKey) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: publicKey,
  });
  const p256dh = subscription.getKey("p256dh");
  const auth = subscription.getKey("auth");
  if (!p256dh || !auth) return null;
  return {
    endpoint: subscription.endpoint,
    p256dh: toBase64Url(p256dh),
    auth: toBase64Url(auth),
  };
};

/**
 * Ends this browser's subscription and has the server forget it: on turning
 * notifications off, signing out or deleting the account.
 */
export const forgetPush = async (
  remove: (args: { endpoint: string }) => Promise<unknown>,
) => {
  const subscription = await currentSubscription();
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  // Failing only leaves a dead row, which the next push removes.
  await remove({ endpoint });
};
