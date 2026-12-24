import { useMemo, useState } from "react";

import { share } from "@/lib/share";

/** A query's result that keeps its objects where they read the same as before. */
export const useShared = <T>(value: T): T => {
  const [kept, setKept] = useState<{ value: T }>({ value });
  const shared = useMemo(() => share(kept.value, value), [kept, value]);
  // Kept to compare the next update with; settles after one more render.
  if (!Object.is(shared, kept.value)) setKept({ value: shared });
  return shared;
};
