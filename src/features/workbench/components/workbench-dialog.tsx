"use client";

import {
  createContext,
  useCallback,
  useContext,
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
   * `then` moves focus itself (e.g. into the editor): run it right away and
   * don't hand focus back to where it was before the overlay opened.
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
  const pending = useRef<{ then?: () => void; movesFocus: boolean } | null>(
    null,
  );

  const close = useCallback<CloseOverlay>(
    (then, { movesFocus = false } = {}) => {
      pending.current = { then: movesFocus ? undefined : then, movesFocus };
      closeOverlay();
      if (movesFocus && then) requestAnimationFrame(then);
    },
    [closeOverlay],
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeOverlay()}>
      <DialogContent
        showCloseButton={false}
        className={cn(SHEET_CLASSES, className)}
        onCloseAutoFocus={(event) => {
          const request = pending.current;
          pending.current = null;
          if (request?.movesFocus) event.preventDefault();
          // Run after focus returns to where it was, so actions that move
          // focus (e.g. into the agent composer) keep it.
          else if (request?.then) setTimeout(request.then, 0);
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
