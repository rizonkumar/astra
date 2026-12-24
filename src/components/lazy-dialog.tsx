"use client";

import {
  lazy,
  Suspense,
  useEffect,
  useState,
  type ComponentType,
  type JSX,
} from "react";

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
  let loaded: ComponentType<Props> | null = null;
  let loading: Promise<ComponentType<Props>> | null = null;
  const loadOnce = () =>
    (loading ??= load().then(
      (component) => (loaded = component),
      (error: unknown) => {
        // Offline while the page settled: opening it tries again.
        loading = null;
        throw error;
      },
    ));
  const Late = lazy(async () => ({ default: await loadOnce() }));

  const LazyDialog = (props: Props) => {
    const wanted = useIsWanted(props);
    // Chosen once: another component type would mount the dialog again.
    const [Dialog, setDialog] = useState<ComponentType<Props> | null>(null);
    if (wanted && !Dialog) {
      setDialog(() => loaded ?? (Late as unknown as ComponentType<Props>));
    }
    useEffect(() => onIdle(() => void loadOnce().catch(() => undefined)), []);

    return (
      Dialog && (
        <Suspense>
          <Dialog {...(props as Props & JSX.IntrinsicAttributes)} />
        </Suspense>
      )
    );
  };
  return LazyDialog;
};
