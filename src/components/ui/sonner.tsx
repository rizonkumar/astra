"use client";

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

import { useColorScheme } from "@/lib/appearance/runtime";

const Toaster = (props: ToasterProps) => {
  const scheme = useColorScheme();

  return (
    <Sonner
      theme={scheme}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="text-success size-4" />,
        info: <InfoIcon className="text-muted-foreground size-4" />,
        warning: <TriangleAlertIcon className="text-warning size-4" />,
        error: <OctagonXIcon className="text-destructive size-4" />,
        loading: (
          <Loader2Icon className="text-muted-foreground size-4 animate-spin" />
        ),
      }}
      toastOptions={{
        classNames: {
          toast: "font-sans! text-[13px]! shadow-overlay!",
          description: "text-muted-foreground!",
          actionButton:
            "bg-primary! text-primary-foreground! rounded-sm! h-7! pointer-coarse:h-10! pointer-coarse:px-3!",
          cancelButton:
            "bg-muted! text-foreground! rounded-sm! h-7! pointer-coarse:h-10! pointer-coarse:px-3!",
        },
      }}
      style={
        {
          // An open dialog turns the rest of the page off for the pointer.
          pointerEvents: "auto",
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius-lg)",
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
