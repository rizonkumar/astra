"use client";

import { useQuery } from "convex/react";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { Switch } from "@/components/ui/switch";
import { isAppleMobile } from "@/features/install/lib/install-state";
import { SettingsRow } from "@/features/settings/components/settings-row";

import { api } from "../../../../convex/_generated/api";
import {
  notificationPermission,
  showNotification,
} from "../lib/browser-notification";
import { registerWorker } from "../lib/push";
import { describeNotifications } from "../lib/describe";
import { useNotificationPreference } from "../store/use-notification-preference";

const subscribeNever = () => () => undefined;
/** iPhone and iPad only allow notifications for installed web apps. */
const needsHomeScreen = () =>
  isAppleMobile(navigator.userAgent, navigator.maxTouchPoints > 1) &&
  !window.matchMedia("(display-mode: standalone)").matches;

/** Turns browser notifications on, asking the browser for permission first. */
export const NotificationsField = () => {
  const enabled = useNotificationPreference((state) => state.enabled);
  const setEnabled = useNotificationPreference((state) => state.setEnabled);
  const push = useNotificationPreference((state) => state.push);
  const publicKey = useQuery(api.push.publicKey);
  const homeScreen = useSyncExternalStore(
    subscribeNever,
    needsHomeScreen,
    () => false,
  );
  const [permission, setPermission] = useState(notificationPermission);
  const [asking, setAsking] = useState(false);
  const id = useId();

  useEffect(() => {
    void useNotificationPreference.persist.rehydrate();
    // The user may change the site's permission while Settings is open.
    const refresh = () => setPermission(notificationPermission());
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  const toggle = async (on: boolean) => {
    if (!on) {
      setEnabled(false);
      return;
    }
    setAsking(true);
    const answer = await Notification.requestPermission();
    setPermission(answer);
    if (answer !== "granted") {
      setAsking(false);
      toast("Notifications weren't allowed");
      return;
    }
    // Android only shows notifications from a service worker.
    await registerWorker().catch(() => null);
    const shown = await showNotification("Notifications are on", {
      body: "You'll see one like this when a run needs you.",
      tag: "flint-test",
    });
    setAsking(false);
    if (!shown) {
      setPermission("unsupported");
      return;
    }
    setEnabled(true);
  };

  return (
    <SettingsRow
      label="Notifications"
      description={describeNotifications({
        permission,
        homeScreen,
        enabled,
        push,
        serverPush: publicKey === undefined ? undefined : publicKey !== null,
      })}
      keywords="notify desktop browser push closed finished done alert"
      htmlFor={id}
      inline
    >
      <Switch
        id={id}
        checked={enabled && permission === "granted"}
        disabled={
          asking || permission === "unsupported" || permission === "denied"
        }
        onCheckedChange={(on) => void toggle(on)}
      />
    </SettingsRow>
  );
};
