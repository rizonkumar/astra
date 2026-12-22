"use client";

import { Component, type ReactNode } from "react";

/**
 * Something the page works without, such as help while typing: when it
 * fails, for example on a project too large to read in one go, it goes away.
 */
export class Optional extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
