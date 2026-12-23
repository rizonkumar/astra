/**
 * Keeps the browser's offer to install Flint. It comes once, soon after the
 * page loads, so this listens as soon as the module does.
 */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

let offer: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

const keep = (next: InstallPromptEvent | null) => {
  offer = next;
  for (const listener of listeners) listener();
};

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    // Flint offers it from Settings instead of the browser's own banner.
    event.preventDefault();
    keep(event as InstallPromptEvent);
  });
  window.addEventListener("appinstalled", () => keep(null));
}

export const subscribeInstall = (listener: () => void) => {
  listeners.add(listener);
  const standalone = window.matchMedia("(display-mode: standalone)");
  standalone.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    standalone.removeEventListener("change", listener);
  };
};

export const canPromptInstall = () => offer !== null;

/** Shows the browser's install dialog; an offer works once. */
export const promptInstall = async () => {
  const current = offer;
  if (!current) return;
  try {
    await current.prompt();
  } finally {
    keep(null);
  }
};
