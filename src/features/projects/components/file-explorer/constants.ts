export const ROW_BASE_PADDING = 16;
export const ROW_LEVEL_PADDING = 12;
/** Files have no chevron, so they shift right by its width plus gap (14 + 4) to line up with folders. */
const FILE_OFFSET = 18;
/** Indent guides sit under the parent folder's chevron. */
const GUIDE_OFFSET = 7;

export const getRowPadding = (level: number, isFile: boolean) =>
  ROW_BASE_PADDING + level * ROW_LEVEL_PADDING + (isFile ? FILE_OFFSET : 0);

export const getGuideLeft = (depth: number) =>
  ROW_BASE_PADDING + depth * ROW_LEVEL_PADDING + GUIDE_OFFSET;

/** The id of a row among the filter's matches, for its field to point at. */
export const filterRowId = (id: string) => `explorer-match-${id}`;

/** dataTransfer type used when dragging rows inside the tree. */
export const TREE_DRAG_TYPE = "application/x-flint-file";
