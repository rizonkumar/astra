/** A message's Undo button is above a drawer or sheet, not outside it. */
export const keepOpenForToasts = (event: Event) => {
  if (
    event.target instanceof Element &&
    event.target.closest("[data-sonner-toaster]")
  ) {
    event.preventDefault();
  }
};
