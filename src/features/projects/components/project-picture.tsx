"use client";

import { AppWindowIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

/** The same with and without a picture, so the grid never moves. */
export const PICTURE_BOX =
  "bg-muted/50 relative w-24 shrink-0 overflow-hidden border-r sm:aspect-[16/10] sm:w-full sm:border-r-0 sm:border-b";

/** The project's page as its last preview showed it, or a quiet stand-in. */
export const ProjectPicture = ({
  url,
  loading,
}: {
  url: string | null | undefined;
  loading: boolean;
}) => {
  const [failed, setFailed] = useState<string | null>(null);
  const shown = url && url !== failed ? url : null;
  return (
    <div className={PICTURE_BOX}>
      {!shown && !loading && (
        <AppWindowIcon
          aria-hidden
          className="text-faint-foreground/50 absolute inset-0 m-auto size-5 stroke-[1.25] sm:size-6"
        />
      )}
      {shown && (
        // A signed storage URL: next/image can't optimize it. The card's link
        // already says which project it is.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={shown}
          alt=""
          width={640}
          height={400}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(shown)}
          className={cn(
            "absolute inset-0 size-full object-cover object-top",
            // A white page would glare on a dark dashboard.
            "dark:brightness-90",
          )}
        />
      )}
    </div>
  );
};
