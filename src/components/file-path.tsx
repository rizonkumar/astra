import { cn } from "@/lib/utils";

/**
 * A file's path on one line. Too long for it, the folders are cut off first:
 * the name is what tells files apart.
 */
export const FilePath = ({
  path,
  className,
  folderClassName = "text-faint-foreground",
}: {
  path: string;
  className?: string;
  folderClassName?: string;
}) => {
  const slash = path.lastIndexOf("/");
  return (
    <span
      title={path}
      className={cn("flex min-w-0 font-mono text-xs", className)}
    >
      {slash > 0 && (
        <span className={cn("min-w-0 shrink-9999 truncate", folderClassName)}>
          {path.slice(0, slash)}
        </span>
      )}
      <span className="min-w-0 truncate">
        {slash > -1 && <span className={folderClassName}>/</span>}
        {path.slice(slash + 1)}
      </span>
    </span>
  );
};
