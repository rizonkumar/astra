import { Skeleton } from "@/components/ui/skeleton";

import { getRowPadding } from "./constants";

export const LoadingRow = ({ level }: { level: number }) => (
  <div
    aria-hidden
    className="flex h-7 items-center"
    style={{ paddingLeft: getRowPadding(level, true) }}
  >
    <Skeleton className="h-3 w-24" />
  </div>
);
