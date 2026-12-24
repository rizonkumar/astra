"use client";

import { Component, type ReactNode } from "react";

import { ErrorState } from "@/components/error-state";

export class UsageErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean; attempt: number }
> {
  state = { failed: false, attempt: 0 };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) {
      return <div key={this.state.attempt}>{this.props.children}</div>;
    }
    return (
      <ErrorState
        title="Couldn't load usage"
        onRetry={() =>
          this.setState((s) => ({ failed: false, attempt: s.attempt + 1 }))
        }
        className="bg-card edge-paper rounded-lg"
      >
        Check your connection and try again.
      </ErrorState>
    );
  }
}
