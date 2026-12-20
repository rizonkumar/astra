import Link from "next/link";

import { Wordmark } from "@/components/brand/logo";

interface StatusScreenProps {
  code: string;
  title: string;
  description: string;
  children?: React.ReactNode;
}

/** Full-page message used by not-found and error boundaries. */
export const StatusScreen = ({
  code,
  title,
  description,
  children,
}: StatusScreenProps) => (
  <main className="bg-background flex min-h-dvh flex-col px-5 md:px-10">
    <header className="flex h-14 items-center">
      <Link
        href="/"
        aria-label="Flint home"
        className="-mx-1.5 rounded-sm px-1.5 py-1"
      >
        <Wordmark className="text-xl" />
      </Link>
    </header>
    <div className="flex flex-1 items-center">
      <div className="flex max-w-lg flex-col items-start gap-4 pb-24">
        <p className="label-micro flex items-center gap-3">
          <span aria-hidden className="bg-primary h-0.5 w-8" />
          {code}
        </p>
        <h1 className="font-display text-[32px] leading-tight font-semibold tracking-[-0.02em] sm:text-5xl">
          {title}
        </h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed">
          {description}
        </p>
        {children ? (
          <div className="mt-2 flex flex-wrap gap-2">{children}</div>
        ) : null}
      </div>
    </div>
  </main>
);
