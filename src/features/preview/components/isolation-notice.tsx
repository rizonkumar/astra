"use client";

import { ShieldAlertIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

/** Shown when the page isn't cross-origin isolated, so WebContainers can't boot. */
export const IsolationNotice = () => (
  <Empty>
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <ShieldAlertIcon strokeWidth={1.5} />
      </EmptyMedia>
      <EmptyTitle className="font-display">Preview unavailable here</EmptyTitle>
      <EmptyDescription>
        The live preview runs Node.js in your browser with WebContainers, which
        need a cross-origin isolated page. This tab isn&apos;t isolated. Reload
        the page, or use a recent Chromium browser (Chrome, Edge, Arc) or
        Firefox. Safari support is limited.
      </EmptyDescription>
    </EmptyHeader>
    <EmptyContent>
      <Button
        variant="outline"
        size="sm"
        onClick={() => window.location.reload()}
      >
        Reload page
      </Button>
    </EmptyContent>
  </Empty>
);
