"use client";

import { useState } from "react";
import { PackageSearchIcon } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { errorText } from "@/lib/error-text";
import type { FoundPackage } from "@/lib/npm-versions";
import { cn } from "@/lib/utils";

import { usePackageSearch } from "../hooks/use-npm";
import type { Section } from "../lib/manifest";

const ResultRow = ({
  found: { name, version, description },
  isListed,
  onAdd,
}: {
  found: FoundPackage;
  isListed: boolean;
  onAdd: (section: Section) => Promise<void>;
}) => {
  const [adding, setAdding] = useState<Section | null>(null);
  const [error, setError] = useState<string | null>(null);
  const add = async (section: Section) => {
    setAdding(section);
    setError(null);
    try {
      await onAdd(section);
    } catch (cause) {
      setError(errorText(cause, `Couldn't add ${name}. Try again.`));
    } finally {
      setAdding(null);
    }
  };
  return (
    <li className="hover:bg-muted/60 rounded-sm px-2 py-1.5">
      <div className="flex items-center gap-2 max-sm:flex-wrap">
        <div className="min-w-0 flex-1 max-sm:basis-full">
          <p className="flex min-w-0 items-baseline gap-2">
            <span title={name} className="min-w-0 truncate text-[13px]">
              {name}
            </span>
            <span className="text-faint-foreground max-w-1/3 shrink-0 truncate font-mono text-xs">
              {version}
            </span>
          </p>
          <p
            title={description}
            className="text-muted-foreground truncate text-xs"
          >
            {description || "No description"}
          </p>
        </div>
        {isListed ? (
          <span className="text-faint-foreground shrink-0 px-2 text-xs max-sm:px-0">
            In the project
          </span>
        ) : (
          <>
            <Button
              variant="outline"
              size="xs"
              aria-label={`Add ${name}`}
              disabled={adding !== null}
              onClick={() => void add("dependencies")}
            >
              {adding === "dependencies" && <Spinner className="size-3" />}
              Add
            </Button>
            <Button
              variant="ghost"
              size="xs"
              title="For building and testing, not for the app itself"
              aria-label={`Add as dev: ${name}`}
              disabled={adding !== null}
              onClick={() => void add("devDependencies")}
            >
              {adding === "devDependencies" && <Spinner className="size-3" />}
              Add as dev
            </Button>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-destructive pt-1 text-xs">
          {error}
        </p>
      )}
    </li>
  );
};

/** What npm has for the search text, in place of the project's own list. */
export const SearchResults = ({
  text,
  listed,
  onAdd,
}: {
  text: string;
  listed: ReadonlySet<string>;
  onAdd: (found: FoundPackage, section: Section) => Promise<void>;
}) => {
  const { search, retry } = usePackageSearch(text);
  if (search.state === "idle") return null;
  if (search.state === "failed") {
    return (
      <ErrorState title="Couldn't search npm" onRetry={retry}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  const packages = search.state === "found" ? search.packages : search.before;
  if (packages.length === 0 && search.state === "searching") {
    return (
      <div aria-busy="true" className="flex flex-col gap-3 px-2 py-2">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex flex-col gap-1.5">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3 w-3/4" />
          </div>
        ))}
      </div>
    );
  }
  if (packages.length === 0) {
    return (
      <EmptyState icon={PackageSearchIcon}>
        No package on npm matches “{text.trim()}”.
      </EmptyState>
    );
  }
  return (
    <ul
      aria-label="Packages on npm"
      aria-busy={search.state === "searching"}
      className={cn(search.state === "searching" && "opacity-60")}
    >
      {packages.map((found) => (
        <ResultRow
          key={found.name}
          found={found}
          isListed={listed.has(found.name)}
          onAdd={(section) => onAdd(found, section)}
        />
      ))}
    </ul>
  );
};
