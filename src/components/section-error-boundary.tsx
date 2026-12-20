"use client";

import * as Sentry from "@sentry/nextjs";
import { Component, type ErrorInfo, type ReactNode } from "react";

import { ErrorState } from "@/components/error-state";
import { describeLoadError } from "@/lib/load-error";

interface SectionErrorBoundaryProps {
  /** What the section shows, for "Couldn't load {label}". */
  label: string;
  /** A new value clears the error, e.g. the project or section id. */
  resetKey?: unknown;
  size?: "pane" | "inline";
  className?: string;
  children: ReactNode;
}

interface SectionErrorBoundaryState {
  error: unknown;
  attempt: number;
  resetKey: unknown;
}

/**
 * Keeps one failing panel (a sidebar view, a settings section, a bottom-panel
 * tab) from taking the whole page down with it: the rest of the workspace
 * stays usable and the failed part offers Retry, which remounts it so its
 * queries subscribe again.
 */
export class SectionErrorBoundary extends Component<
  SectionErrorBoundaryProps,
  SectionErrorBoundaryState
> {
  state: SectionErrorBoundaryState = {
    error: null,
    attempt: 0,
    resetKey: this.props.resetKey,
  };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  static getDerivedStateFromProps(
    props: SectionErrorBoundaryProps,
    state: SectionErrorBoundaryState,
  ) {
    if (props.resetKey === state.resetKey) return null;
    return { error: null, resetKey: props.resetKey };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    Sentry.captureException(error, {
      extra: { section: this.props.label, stack: info.componentStack },
    });
  }

  private retry = () =>
    this.setState(({ attempt }) => ({ error: null, attempt: attempt + 1 }));

  render() {
    const { error, attempt } = this.state;
    const { label, size, className, children } = this.props;
    if (error) {
      return (
        <ErrorState
          title={`Couldn't load ${label}`}
          onRetry={this.retry}
          size={size}
          className={className}
        >
          {describeLoadError(error)}
        </ErrorState>
      );
    }
    // A new key remounts the subtree, so its queries subscribe afresh.
    return <SectionAttempt key={attempt}>{children}</SectionAttempt>;
  }
}

const SectionAttempt = ({ children }: { children: ReactNode }) => children;
