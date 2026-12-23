"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect } from "react";

import { api } from "../../../../convex/_generated/api";
import { notificationPermission } from "../lib/browser-notification";
import { forgetPush, registerWorker, subscribeToPush } from "../lib/push";
import { useNotificationPreference } from "../store/use-notification-preference";

/**
 * Keeps this browser's push subscription in step with the setting and the
 * server's key, also after either changed while Flint was closed.
 */
export const usePushSubscription = () => {
  const publicKey = useQuery(api.push.publicKey);
  const enabled = useNotificationPreference((state) => state.enabled);
  const setPush = useNotificationPreference((state) => state.setPush);
  const subscribe = useMutation(api.push.subscribe);
  const unsubscribe = useMutation(api.push.unsubscribe);

  useEffect(() => {
    void useNotificationPreference.persist.rehydrate();
  }, []);

  useEffect(() => {
    if (publicKey === undefined) return;
    // The saved setting hasn't been read yet.
    if (!useNotificationPreference.persist.hasHydrated()) return;
    // From the store: this render's `enabled` may be from before that.
    const wanted = useNotificationPreference.getState().enabled;
    let stale = false;
    const sync = async () => {
      if (!wanted || notificationPermission() !== "granted") {
        setPush("off");
        await forgetPush(unsubscribe);
        return;
      }
      // Notifications go through the worker, with or without push.
      await registerWorker();
      if (!publicKey) {
        setPush("off");
        await forgetPush(unsubscribe);
        return;
      }
      const keys = await subscribeToPush(publicKey);
      if (stale) return;
      if (!keys) return setPush("failed");
      await subscribe(keys);
      setPush("on");
    };
    void sync().catch(() => {
      if (!stale) setPush("failed");
    });
    return () => {
      stale = true;
    };
  }, [publicKey, enabled, setPush, subscribe, unsubscribe]);
};
