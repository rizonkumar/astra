"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";

import { Command } from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import {
  useWorkbenchStore,
  type WorkbenchOverlay,
} from "../store/use-workbench-store";

interface CloseOptions {
  /**
   * `then` moves focus itself (e.g. into the editor): never hand focus back
   * to where it was before the overlay opened.
   */
  movesFocus?: boolean;
}

type CloseOverlay = (then?: () => void, options?: CloseOptions) => void;

const CloseOverlayContext = createContext<CloseOverlay>(() => undefined);

/** Closes the surrounding workbench overlay, then runs `then`. */
export const useCloseOverlay = () => useContext(CloseOverlayContext);

/**
 * Top-anchored on desktop, a full-width sheet from the top edge on mobile
 * (the overlay below stays tappable to dismiss).
 */
const SHEET_CLASSES =
  "top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl max-sm:top-0 max-sm:max-w-full max-sm:rounded-t-none max-sm:border-x-0 max-sm:border-t-0";

interface WorkbenchDialogProps {
  overlay: WorkbenchOverlay;
  title: string;
  description: string;
  className?: string;
  children: ReactNode;
}

/** Modal shell shared by the palette, quick open, go to line and shortcuts sheet. */
export const WorkbenchDialog = ({
  overlay,
  title,
  description,
  className,
  children,
}: WorkbenchDialogProps) => {
  const open = useWorkbenchStore((store) => store.overlay === overlay);
  const closeOverlay = useWorkbenchStore((store) => store.closeOverlay);
  const contentRef = useRef<HTMLDivElement>(null);
  // What had focus before the dialog opened (usually the editor). Radix only
  // returns focus to a DialogTrigger, and these dialogs open from shortcuts.
  const returnFocus = useRef<HTMLElement | null>(null);

  // Read in the store update itself: by the time the dialog renders, its
  // autofocused input already has focus.
  useEffect(
    () =>
      useWorkbenchStore.subscribe((next, previous) => {
        if (next.overlay !== overlay || previous.overlay === overlay) return;
        const active = document.activeElement;
        returnFocus.current =
          active instanceof HTMLElement && active !== document.body
            ? active
            : null;
      }),
    [overlay],
  );
  // How the last close asked to treat focus once the dialog has gone.
  const pending = useRef<{ movesFocus: boolean } | null>(null);

  const close = useCallback<CloseOverlay>(
    (then, { movesFocus = false } = {}) => {
      pending.current = then ? { movesFocus } : null;
      closeOverlay();
      // Run once the close has rendered, not after the exit animation: an
      // animation that ends late (or never, when the page isn't painting)
      // must not hold up or swallow the command.
      if (then) setTimeout(then, 0);
    },
    [closeOverlay],
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeOverlay()}>
      <DialogContent
        showCloseButton={false}
        className={cn(SHEET_CLASSES, className)}
        ref={contentRef}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const request = pending.current;
          const target = returnFocus.current;
          pending.current = null;
          returnFocus.current = null;
          if (request?.movesFocus) return;
          // Keep focus where a command put it (the editor, the agent
          // composer); otherwise hand it back to where it was.
          const active = document.activeElement;
          const moved =
            !!active &&
            active !== document.body &&
            !contentRef.current?.contains(active);
          if (!moved && target?.isConnected)
            target.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <CloseOverlayContext.Provider value={close}>
          {children}
        </CloseOverlayContext.Provider>
      </DialogContent>
    </Dialog>
  );
};

/** cmdk root sized for workbench overlays: 36px rows, 44px on touch. */
export const WorkbenchCommand = ({
  className,
  ...props
}: React.ComponentProps<typeof Command>) => (
  <Command
    loop
    className={cn(
      "rounded-none bg-transparent **:data-[slot=command-input-wrapper]:h-11 [&_[cmdk-group]]:px-1.5 [&_[cmdk-input]]:h-11 [&_[cmdk-item]]:h-9 [&_[cmdk-item]]:px-2 pointer-coarse:[&_[cmdk-item]]:h-11 [&_[cmdk-list]]:max-h-[min(26rem,60dvh)]",
      className,
    )}
    {...props}
  />
);
