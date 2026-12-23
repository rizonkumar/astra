"use client";

import { useConvexAuth, useMutation } from "convex/react";
import { useEffect } from "react";

import { api } from "../../../../convex/_generated/api";
import { closeThreadNotifications } from "../lib/browser-notification";
import { forgetPush } from "../lib/push";

/**
 * A browser nobody is signed in to (signed out, or the account deleted) gets
 * no more pushes. Renders nothing.
 */
export const ForgetPushSignedOut = () => {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const unsubscribe = useMutation(api.push.unsubscribe);

  useEffect(() => {
    if (isLoading || isAuthenticated) return;
    void closeThreadNotifications()
      .then(() => forgetPush(unsubscribe))
      .catch(() => undefined);
  }, [isLoading, isAuthenticated, unsubscribe]);

  return null;
};
