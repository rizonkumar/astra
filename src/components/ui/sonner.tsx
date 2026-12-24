"use client";

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

import { useColorScheme } from "@/lib/appearance/runtime";
import { createToastFocus, letMessagesTakeFocus } from "@/lib/toast-focus";

const elementOf = (target: EventTarget | null) =>
  target instanceof HTMLElement && target !== document.body ? target : null;

/**
 * Puts the keyboard focus back where it was when a message goes away with it:
 * before its button acts, so that a dialog the button opens takes focus and
 * later returns it to that place too, and when a message times out.
 */
const ReturnFocus = ({ children }: { children: ReactNode }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [focus] = useState(createToastFocus<HTMLElement>);

  // A layout effect, so that it comes before a dialog that opens at once.
  useLayoutEffect(() => letMessagesTakeFocus(document, window), []);

  useEffect(() => {
    if (!ref.current) return;
    const observer = new MutationObserver(() => {
      if (document.activeElement === document.body) focus.giveBack();
    });
    observer.observe(ref.current, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [focus]);

  return (
    <div
      ref={ref}
      className="contents"
      onFocusCapture={(event: FocusEvent) => {
        // sonner also gives focus back, but whenever it moves on: it would
        // take it from what the button just opened. It never hears of this.
        event.stopPropagation();
        const from = elementOf(event.relatedTarget);
        if (!from || !ref.current?.contains(from)) focus.enter(from);
      }}
      onBlurCapture={(event: FocusEvent) => {
        const to = elementOf(event.relatedTarget);
        if (to && ref.current?.contains(to)) return;
        // Another window took it, or the button is about to go away.
        if (!to && (!document.hasFocus() || !event.target.isConnected)) return;
        focus.leave();
      }}
      onClickCapture={(event) => {
        const button = elementOf(event.target)?.closest("button");
        if (button) focus.giveBack();
      }}
      onKeyDownCapture={(event) => {
        // After sonner's own Escape, which folds the messages if focus is there.
        if (event.key === "Escape") requestAnimationFrame(focus.giveBack);
      }}
    >
      {children}
    </div>
  );
};

const Toaster = (props: ToasterProps) => {
  const scheme = useColorScheme();

  return (
    <ReturnFocus>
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
    </ReturnFocus>
  );
};

export { Toaster };
