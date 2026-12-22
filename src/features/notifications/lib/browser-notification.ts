/** Whether this browser can show notifications, and whether it may. */
export const notificationPermission = ():
  NotificationPermission | "unsupported" =>
  typeof window === "undefined" || !("Notification" in window)
    ? "unsupported"
    : Notification.permission;

/**
 * Shows a notification, or returns null where the browser refuses to:
 * Chrome on Android has the API but throws outside a service worker. The
 * same `tag` replaces an earlier one, so several open tabs show it once.
 */
export const showNotification = (
  title: string,
  options: { body: string; tag: string; onClick?: () => void },
) => {
  try {
    const notification = new Notification(title, {
      body: options.body,
      tag: options.tag,
      icon: "/apple-icon.png",
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
      options.onClick?.();
    };
    return notification;
  } catch {
    return null;
  }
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
