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

/** iPhone, iPod or iPad. An iPad calls itself a Mac, but has a touch screen. */
export const isAppleMobile = (userAgent: string, touch: boolean) =>
  /iPhone|iPad|iPod/.test(userAgent) || (touch && /Macintosh/.test(userAgent));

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
  if (isAppleMobile(userAgent, touch)) return "ios";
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
    "Use Install in your browser's menu. If it isn't there, Flint is already installed or this browser can't install apps.",
};
