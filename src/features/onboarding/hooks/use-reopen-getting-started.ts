import { useMutation } from "convex/react";
import { useCallback } from "react";

import { api } from "../../../../convex/_generated/api";

/** Reopens Getting started on the dashboard (account menu). */
export const useReopenGettingStarted = () => {
  const update = useMutation(api.settings.update);
  return useCallback(() => update({ onboarding: "open" }), [update]);
};
