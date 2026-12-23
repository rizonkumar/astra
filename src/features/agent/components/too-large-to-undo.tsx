/** Said in a revert's confirmation when there will be no Undo afterwards. */
export const TooLargeToUndo = () => (
  <span role="status" className="text-foreground mt-2 block font-medium">
    This is too large to undo once it is reverted.
  </span>
);
