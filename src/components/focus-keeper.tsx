"use client";

import { useEffect } from "react";

import { watchFocus } from "@/lib/keep-focus";

/** Keeps the keyboard focus in place, for the whole app. Renders nothing. */
export const FocusKeeper = () => {
  useEffect(() => watchFocus(), []);
  return null;
};
