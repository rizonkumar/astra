import { cn } from "@/lib/utils";

/**
 * A file's path on one line. Too long for it, the folders are cut off first:
 * the name is what tells files apart.
 */
export const FilePath = ({
  path,
  className,
  folderClassName = "text-faint-foreground",
  nameClassName,
}: {
  path: string;
  className?: string;
  folderClassName?: string;
  nameClassName?: string;
}) => {
  const slash = path.lastIndexOf("/");
  return (
    <span
      title={path}
      className={cn("flex min-w-0 font-mono text-xs", className)}
    >
      {slash > 0 && (
        <span
          className={cn(
            "shrink-9999 truncate",
            // At least "…", so a cut folder doesn't read as the root.
            slash > 2 ? "min-w-[2ch]" : "shrink-0",
            folderClassName,
          )}
        >
          {path.slice(0, slash)}
        </span>
      )}
      <span className={cn("min-w-0 truncate", nameClassName)}>
        {slash > -1 && <span className={folderClassName}>/</span>}
        {path.slice(slash + 1)}
      </span>
    </span>
  );
};
