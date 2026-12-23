/**
 * The file to open under the editor's review bar, with its entry among those
 * the editor can review. Null means the review belongs in the side sheet: the
 * file asked for can't be shown in the editor or, with none asked for, some
 * file of the run still to review can't (a deleted one, say) and opening
 * another would hide it.
 */
export const reviewTarget = <
  File extends { _id: string; path: string; status: string },
  Waiting extends { path: string },
>(
  files: File[],
  waiting: Waiting[],
  fileId?: string,
) => {
  const asked = fileId
    ? files.filter((file) => file._id === fileId)
    : files.filter((file) => file.status === "pending");
  const targets = asked.map((file) => ({
    file,
    entry:
      file.status === "pending"
        ? waiting.find((item) => item.path === file.path)
        : undefined,
  }));
  if (targets.some((target) => !target.entry)) return null;
  const [first] = targets;
  return first?.entry ? { file: first.file, entry: first.entry } : null;
};
