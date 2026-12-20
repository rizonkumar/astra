"use client";

import { useEffect } from "react";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";

import { StatusScreen } from "@/components/status-screen";
import { Button } from "@/components/ui/button";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

const ErrorPage = ({ error, reset }: ErrorPageProps) => {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <StatusScreen
      code={error.digest ? `Error ${error.digest}` : "Error"}
      title="Something went wrong"
      description="Flint hit an unexpected error. Your files are saved; try again or head back to your projects."
    >
      <Button onClick={reset}>Try again</Button>
      <Button variant="outline" asChild>
        <Link href="/">Back to projects</Link>
      </Button>
    </StatusScreen>
  );
};

export default ErrorPage;
