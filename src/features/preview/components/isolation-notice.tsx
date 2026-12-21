"use client";

import { ShieldAlertIcon } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

/**
 * Shown when WebContainers can't boot because the page isn't cross-origin
 * isolated: a stale tab, a proxy that drops the headers, or a browser
 * without support.
 */
export const IsolationNotice = () => (
  <EmptyState
    icon={ShieldAlertIcon}
    title="Preview can't run in this tab"
    className="size-full"
    action={
      <Button
        variant="outline"
        size="sm"
        onClick={() => window.location.reload()}
      >
        Reload page
      </Button>
    }
  >
    The preview and terminal run Node in your browser, which needs a
    cross-origin isolated page. Reload, or open Flint in Chrome, Edge, Arc or
    Firefox. Editing and the agent work here either way.
  </EmptyState>
);
