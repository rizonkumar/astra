"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect } from "react";

import { api } from "../../../../convex/_generated/api";

/** Notes the first time someone opens the app (see `convex/milestones.ts`). */
export const Arrival = () => {
  const arrived = useQuery(api.milestones.hasArrived);
  const arrive = useMutation(api.milestones.arrive);
  useEffect(() => {
    // Only a number for the operator: a failure is not the user's concern.
    if (arrived === false) void arrive().catch(() => undefined);
  }, [arrived, arrive]);
  return null;
};
