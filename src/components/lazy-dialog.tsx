"use client";

import { useEffect, useState, type ComponentType, type JSX } from "react";
import { toast } from "sonner";

import { lazyModule } from "@/lib/lazy-module";
import { onIdle } from "@/lib/on-idle";

/**
 * A dialog whose code isn't part of the page: it loads once the page has
 * settled, so it is there before anyone opens it, or at once when it is opened
 * sooner. `useIsWanted` says when it must be mounted (it is open, mostly);
 * from then on it stays, so it can close with its own animation.
 */
export const lazyDialog = <Props extends object>(
  load: () => Promise<ComponentType<Props>>,
  useIsWanted: (props: Props) => boolean,
) => {
  const dialog = lazyModule(load);

  const LazyDialog = (props: Props) => {
    const wanted = useIsWanted(props);
    const [Dialog, setDialog] = useState<ComponentType<Props> | null>(null);
    if (wanted && !Dialog && dialog.loaded()) setDialog(() => dialog.loaded());

    useEffect(
      () => onIdle(() => void dialog.load().catch(() => undefined)),
      [],
    );
    // Opened before it was there.
    const isMissing = wanted && !Dialog;
    useEffect(() => {
      if (!isMissing) return;
      let isLeft = false;
      dialog.load().then(
        (component) => !isLeft && setDialog(() => component),
        () => {
          if (isLeft) return;
          toast.error("Couldn't open this.", {
            id: "lazy-dialog",
            description: "Check your connection and reload the page.",
          });
        },
      );
      return () => {
        isLeft = true;
      };
    }, [isMissing]);

    return Dialog && <Dialog {...(props as Props & JSX.IntrinsicAttributes)} />;
  };
  return LazyDialog;
};
