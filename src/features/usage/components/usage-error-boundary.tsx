"use client";

import { Component, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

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
      <div
        role="alert"
        className="bg-card edge-paper flex flex-col items-start gap-3 rounded-lg p-5"
      >
        <div className="flex flex-col gap-1">
          <p className="font-display text-[15px] font-semibold">
            Couldn’t load usage
          </p>
          <p className="text-muted-foreground text-[13px]">
            Check your connection and try again.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            this.setState((s) => ({ failed: false, attempt: s.attempt + 1 }))
          }
        >
          Try again
        </Button>
      </div>
    );
  }
}
