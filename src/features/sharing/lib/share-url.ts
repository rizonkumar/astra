/** Public URL of a share link, on whatever origin the app is served from. */
export const shareUrl = (token: string) =>
  `${window.location.origin}/share/${encodeURIComponent(token)}`;

/** Public URL of a shared thread. */
export const threadShareUrl = (token: string) =>
  `${window.location.origin}/share/thread/${encodeURIComponent(token)}`;
