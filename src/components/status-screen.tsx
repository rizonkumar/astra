import Link from "next/link";

import { Wordmark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

interface StatusScreenProps {
  code: string;
  title: string;
  description: string;
  /** Shown beside the agent sidebar, which has the logo already. */
  besideNav?: boolean;
  children?: React.ReactNode;
}

/** Full-page message used by not-found and error boundaries. */
export const StatusScreen = ({
  code,
  title,
  description,
  besideNav = false,
  children,
}: StatusScreenProps) => (
  <main className="bg-background flex min-h-dvh flex-col px-5 md:px-10">
    <header
      className={cn("flex h-14 items-center", besideNav && "md:invisible")}
    >
      <Link
        href="/"
        aria-label="Flint home"
        className="-mx-1.5 rounded-sm px-1.5 py-1"
      >
        <Wordmark className="text-xl" />
      </Link>
    </header>
    <div className="flex flex-1 items-center">
      <div className="flex max-w-2xl flex-col items-start gap-4 pb-24">
        <p className="label-micro">{code}</p>
        <h1 className="font-display text-[32px] leading-tight font-semibold tracking-[-0.02em] sm:text-5xl">
          {title}
        </h1>
        <p className="text-muted-foreground max-w-lg text-[15px] leading-relaxed">
          {description}
        </p>
        {children ? (
          <div className="mt-2 flex flex-wrap gap-2">{children}</div>
        ) : null}
      </div>
    </div>
  </main>
);
