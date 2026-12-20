"use client";

import { useEffect } from "react";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";

import { StatusScreen } from "@/components/status-screen";
import { Button } from "@/components/ui/button";
import { DASHBOARD_HREF } from "@/lib/routes";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * A link with a malformed id (a typo, a truncated paste) fails Convex's
 * argument validation before any lookup: that's a missing page, not a crash.
 */
const isBadIdError = (error: Error) =>
  /ArgumentValidationError|Value does not match validator|Invalid ID/i.test(
    error.message,
  ) && /v\.id\(/.test(error.message);

const ErrorPage = ({ error, reset }: ErrorPageProps) => {
  const badId = isBadIdError(error);
  useEffect(() => {
    if (!badId) Sentry.captureException(error);
  }, [error, badId]);

  if (badId) {
    return (
      <StatusScreen
        code="404"
        title="Page not found"
        description="This link points to a project or thread that doesn't exist. Check the address, or open it from your projects."
      >
        <Button asChild>
          <Link href={DASHBOARD_HREF}>Back to projects</Link>
        </Button>
      </StatusScreen>
    );
  }

  return (
    <StatusScreen
      code={error.digest ? `Error ${error.digest}` : "Error"}
      title="Something went wrong"
      description="Flint hit an unexpected error. Your files are saved; try again or head back to your projects."
    >
      <Button onClick={reset}>Try again</Button>
      <Button variant="outline" asChild>
        <Link href={DASHBOARD_HREF}>Back to projects</Link>
      </Button>
    </StatusScreen>
  );
};

export default ErrorPage;
