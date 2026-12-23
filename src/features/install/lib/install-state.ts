/** How Flint can be installed here. */
export type InstallState =
  /** Running in its own window already. */
  | "installed"
  /** The browser offers to install it from a button. */
  | "prompt"
  /** Safari on iPhone and iPad: by hand, from the Share menu. */
  | "ios"
  /** Safari on a Mac: by hand, from the File menu. */
  | "safari"
  /** Through the browser's own menu, if it can at all. */
  | "manual";

export const installState = ({
  standalone,
  canPrompt,
  userAgent,
  touch,
}: {
  standalone: boolean;
  canPrompt: boolean;
  userAgent: string;
  /** Tells an iPad, which calls itself a Mac, from a Mac. */
  touch: boolean;
}): InstallState => {
  if (standalone) return "installed";
  if (canPrompt) return "prompt";
  if (
    /iPhone|iPad|iPod/.test(userAgent) ||
    (touch && /Macintosh/.test(userAgent))
  ) {
    return "ios";
  }
  if (/^((?!chrome|chromium|android).)*safari/i.test(userAgent))
    return "safari";
  return "manual";
};

export const INSTALL_HINTS: Record<InstallState, string> = {
  installed: "Installed. Flint opens in its own window.",
  prompt: "Give Flint its own window and icon.",
  ios: "Tap Share in your browser, then Add to Home Screen.",
  safari: "In Safari, choose File, then Add to Dock.",
  manual:
    "Choose Install in your browser's menu. Some browsers can't, and it may already be installed.",
};
