"use client";

import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { Switch } from "@/components/ui/switch";
import { SettingsRow } from "@/features/settings/components/settings-row";

import {
  notificationPermission,
  showNotification,
} from "../lib/browser-notification";
import { useNotificationPreference } from "../store/use-notification-preference";

const describe = (permission: ReturnType<typeof notificationPermission>) => {
  if (permission === "unsupported") {
    return "This browser can't show notifications.";
  }
  if (permission === "denied") {
    return "Blocked in this browser. Allow notifications for this site, then turn this on.";
  }
  return "When a run finishes, fails or waits for you while you're away from Flint. For this browser only.";
};

/** Turns browser notifications on, asking the browser for permission first. */
export const NotificationsField = () => {
  const enabled = useNotificationPreference((state) => state.enabled);
  const setEnabled = useNotificationPreference((state) => state.setEnabled);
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
    setAsking(false);
    setPermission(answer);
    if (answer !== "granted") {
      toast("Notifications weren't allowed");
      return;
    }
    const shown = showNotification("Notifications are on", {
      body: "You'll see one like this when a run needs you.",
      tag: "flint-test",
    });
    if (!shown) {
      setPermission("unsupported");
      return;
    }
    setEnabled(true);
  };

  return (
    <SettingsRow
      label="Notifications"
      description={describe(permission)}
      keywords="notify desktop browser finished done alert"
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
