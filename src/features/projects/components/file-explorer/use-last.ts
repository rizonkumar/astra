import { useState } from "react";

/** The last value that wasn't null: what a dialog shows while it closes. */
export const useLast = <T>(value: T | null) => {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
};
