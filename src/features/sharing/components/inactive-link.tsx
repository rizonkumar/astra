import Link from "next/link";

import { Wordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

/** Shown in place of a page whose link was turned off. */
export const InactiveLink = ({
  label,
  text,
}: {
  label: string;
  text: string;
}) => (
  <main className="bg-background flex min-h-dvh items-center px-6 py-16">
    <div className="mx-auto w-full max-w-md">
      <Link href="/" aria-label="Flint home" className="inline-flex rounded-sm">
        <Wordmark className="text-2xl" />
      </Link>
      <p className="label-micro mt-10">{label}</p>
      <h1 className="font-display mt-3 text-3xl font-semibold tracking-[-0.02em]">
        This link is no longer active
      </h1>
      <p className="text-muted-foreground mt-3 text-[15px] leading-relaxed">
        {text}
      </p>
      <Button size="lg" className="mt-8" asChild>
        <Link href="/">Open Flint</Link>
      </Button>
    </div>
  </main>
);
