/**
 * For `onCloseAutoFocus` of a menu or dialog: what was picked in it already put
 * the focus somewhere, so it isn't taken back to where it was before.
 */
export const keepMovedFocus = (event: Event) => {
  const active = document.activeElement;
  if (active && active !== document.body) event.preventDefault();
};
