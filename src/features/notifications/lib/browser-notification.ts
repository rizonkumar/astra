import { SERVICE_WORKER_URL } from "./push";

/** Whether this browser can show notifications, and whether it may. */
export const notificationPermission = ():
  NotificationPermission | "unsupported" =>
  typeof window === "undefined" || !("Notification" in window)
    ? "unsupported"
    : Notification.permission;

const worker = async () => {
  const registration =
    await navigator.serviceWorker?.getRegistration(SERVICE_WORKER_URL);
  return registration?.active ? registration : null;
};

/**
 * Shows a notification, or returns false where the browser refuses to. It
 * goes through the service worker when there is one, so it and a push about
 * the same thread share a `tag` and show once (as do several open tabs).
 * Without one, Chrome on Android has the API but throws.
 */
export const showNotification = async (
  title: string,
  options: {
    body: string;
    tag: string;
    thread?: { _id: string; projectId: string };
    onClick?: () => void;
  },
) => {
  const { body, tag, thread, onClick } = options;
  const icon = "/icons/icon-192.png";
  try {
    const registration = await worker();
    if (registration) {
      // The worker opens the thread: see `public/sw.js`.
      await registration.showNotification(title, {
        body,
        tag,
        icon,
        badge: "/icons/badge-96.png",
        data: { thread },
      });
      return true;
    }
    const notification = new Notification(title, { body, tag, icon });
    notification.onclick = () => {
      window.focus();
      notification.close();
      onClick?.();
    };
    return true;
  } catch {
    return false;
  }
};

/** Clears what is still in the tray once the user is looking at Flint. */
export const closeThreadNotifications = async () => {
  const shown = await (await worker())?.getNotifications();
  for (const notification of shown ?? []) notification.close();
};

const FOCUS_LOCK = "flint-focused";

/**
 * Lets other tabs know while this one has the user's focus, by holding a
 * shared Web Lock. Returns a cleanup.
 */
export const trackFocus = () => {
  // Absent on plain http; then each tab only knows about itself.
  if (!navigator.locks) return () => undefined;
  let release: (() => void) | null = null;
  const sync = () => {
    if (document.hasFocus() && !release) {
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      void navigator.locks
        .request(FOCUS_LOCK, { mode: "shared" }, () => held)
        .catch(() => undefined);
    } else if (!document.hasFocus() && release) {
      release();
      release = null;
    }
  };
  // Focus moving into the preview's iframe also blurs the window; by the
  // next task the document reports itself focused again.
  const syncSoon = () => window.setTimeout(sync, 0);
  sync();
  window.addEventListener("focus", sync);
  window.addEventListener("blur", syncSoon);
  return () => {
    window.removeEventListener("focus", sync);
    window.removeEventListener("blur", syncSoon);
    release?.();
    release = null;
  };
};

/** Whether the user is looking at Flint, in this tab or another. */
export const isFlintFocused = async () => {
  if (document.hasFocus()) return true;
  if (!navigator.locks) return false;
  const { held } = await navigator.locks.query();
  return held?.some((lock) => lock.name === FOCUS_LOCK) ?? false;
};
