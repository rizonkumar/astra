import type { PushState } from "../store/use-notification-preference";

const WHEN = "When a run finishes, fails or waits for you while you're away";

/** The line under the Notifications switch. */
export const describeNotifications = ({
  permission,
  homeScreen,
  enabled,
  push,
  serverPush,
}: {
  permission: NotificationPermission | "unsupported";
  /** An iPhone or iPad where Flint isn't on the Home Screen. */
  homeScreen: boolean;
  enabled: boolean;
  push: PushState;
  /** Whether the server has push keys; undefined while loading. */
  serverPush: boolean | undefined;
}) => {
  if (permission === "unsupported") {
    return homeScreen
      ? "Add Flint to your Home Screen to get notifications here."
      : "This browser can't show notifications.";
  }
  if (permission === "denied") {
    return "Blocked in this browser. Allow notifications for this site, then turn this on.";
  }
  if (serverPush === false) {
    return `${WHEN}, as long as a Flint tab is open. Notifications while Flint is closed aren't set up on this server.`;
  }
  if (enabled && push === "failed") {
    return `${WHEN}, as long as a Flint tab is open. This browser couldn't turn on notifications while Flint is closed.`;
  }
  return `${WHEN}, even when Flint is closed. For this browser only.`;
};
