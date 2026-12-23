/*
 * Flint's service worker: it shows notifications and opens the thread they
 * are about. It has no fetch handler and keeps no caches, so it never serves
 * an old build or anyone's private pages.
 */

const APP_PAGE = /^\/(agent|projects)(\/|$)/;
/** Safari drops a subscription whose pushes show nothing. */
const MUST_SHOW = /^((?!chrome|chromium|android).)*safari/i;

const appWindows = async () => {
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  return windows.filter((client) =>
    APP_PAGE.test(new URL(client.url).pathname),
  );
};

const show = async ({ title, body, tag, thread }) => {
  // A visible Flint window tells the user itself, when it needs to.
  const visible = (await appWindows()).some(
    (client) => client.visibilityState === "visible",
  );
  const mustShow = MUST_SHOW.test(self.navigator.userAgent);
  if (visible && !mustShow) return;
  await self.registration.showNotification(title, {
    body,
    tag,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    data: { thread },
    silent: visible,
  });
  if (!visible) return;
  const shown = await self.registration.getNotifications({ tag });
  for (const notification of shown) notification.close();
};

const open = async (thread) => {
  const windows = await appWindows();
  const client = windows.find((w) => w.focused) ?? windows[0];
  if (client) {
    await client.focus();
    if (thread) client.postMessage({ type: "flint:open-thread", thread });
    return;
  }
  const path = thread
    ? `/agent/${encodeURIComponent(thread.projectId)}?thread=${encodeURIComponent(thread._id)}`
    : "/projects";
  await self.clients.openWindow(path);
};

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("push", (event) => {
  if (!event.data) return;
  event.waitUntil(show(event.data.json()));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(open(event.notification.data?.thread));
});
