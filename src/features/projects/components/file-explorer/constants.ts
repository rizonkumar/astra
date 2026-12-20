export const ROW_BASE_PADDING = 8;
export const ROW_LEVEL_PADDING = 12;
/** Files have no chevron, so they shift right to line up with folder names. */
const FILE_OFFSET = 16;

export const getRowPadding = (level: number, isFile: boolean) =>
  ROW_BASE_PADDING + level * ROW_LEVEL_PADDING + (isFile ? FILE_OFFSET : 0);

/** dataTransfer type used when dragging rows inside the tree. */
export const TREE_DRAG_TYPE = "application/x-flint-file";
