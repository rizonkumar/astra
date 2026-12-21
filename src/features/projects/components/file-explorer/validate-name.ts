const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * Why `name` can't be used for a new or renamed entry, or null if it can.
 * `takenNames` are the other names in the folder; clashes ignore case, so the
 * project also syncs cleanly to case-insensitive disks.
 */
export const validateName = (name: string, takenNames: readonly string[]) => {
  if (/[/\\]/.test(name)) return "Names can't contain slashes.";
  if (CONTROL_CHARS.test(name))
    return "Names can't contain control characters.";
  if (name === "." || name === "..") return `"${name}" isn't a valid name.`;
  if (name.endsWith(".")) return "Names can't end with a dot.";
  const lower = name.toLowerCase();
  if (takenNames.some((taken) => taken.toLowerCase() === lower))
    return `"${name}" already exists in this folder.`;
  return null;
};
