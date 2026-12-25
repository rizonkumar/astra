"use client";

import { useState, type ReactNode } from "react";
import { CircleAlertIcon, PackageIcon, SearchIcon } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { ListSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { FilterField } from "@/features/preview/components/filter-field";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { useCreateFile } from "@/features/projects/hooks/use-files";
import { errorText } from "@/lib/error-text";
import { plural } from "@/lib/format";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useLatestVersions } from "../hooks/use-npm";
import {
  usePackages,
  type InstallState,
  type LockNotice,
} from "../hooks/use-packages";
import {
  newManifest,
  removePackage,
  SECTIONS,
  setPackage,
  type ListedPackage,
  type Section,
} from "../lib/manifest";
import { isRegistryRange, updateFor } from "../lib/versions";
import { usePackagesDialog } from "../store/use-packages-dialog";
import { PackageRow } from "./package-row";
import { SearchResults } from "./search-results";

const LABELS: Record<Section, string> = {
  dependencies: "Dependencies",
  devDependencies: "Dev dependencies",
};

const INSTALL_TEXT: Record<InstallState, string | null> = {
  off: "Changes are installed when the preview starts.",
  installing: "Installing in the preview…",
  failed: "The preview stopped. The Output panel says why.",
  installed: null,
};

const rowId = ({ section, name }: ListedPackage) => `${section}:${name}`;

const Line = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <div className="text-muted-foreground flex items-start gap-2 text-xs leading-5 [&>svg]:mt-[3px] [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:stroke-[1.5]">
    {icon}
    {children}
  </div>
);

const LockLine = ({
  notice,
  canEdit,
  onUpdate,
}: {
  notice: Extract<LockNotice, { kind: "stale" }>;
  canEdit: boolean;
  onUpdate: () => void;
}) => (
  <Line icon={<CircleAlertIcon aria-hidden />}>
    <p className="min-w-0 flex-1 break-words">
      <span className="text-foreground">
        {notice.path} is behind package.json.
      </span>{" "}
      {notice.why}
    </p>
    {canEdit && notice.canUpdate && (
      <Button variant="outline" size="xs" onClick={onUpdate}>
        {notice.why ? "Retry" : "Update it"}
      </Button>
    )}
  </Line>
);

const CreateManifest = ({
  projectId,
  projectName,
}: {
  projectId: Id<"projects">;
  projectName: string;
}) => {
  const createFile = useCreateFile();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      await createFile({
        projectId,
        name: "package.json",
        content: newManifest(projectName),
      });
    } catch (cause) {
      setError(
        getMutationErrorMessage(cause, "Couldn't create the file. Try again."),
      );
      setCreating(false);
    }
  };
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={creating}
        onClick={() => void create()}
      >
        {creating && <Spinner className="size-3" />}
        Create package.json
      </Button>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
    </>
  );
};

const PackagesBody = ({
  projectId,
  model,
  text,
  setText,
  editing,
  setEditing,
}: {
  projectId: Id<"projects">;
  model: ReturnType<typeof usePackages>;
  /** What is searched for on npm. */
  text: string;
  setText: (text: string) => void;
  /** The package whose version is being changed, by `rowId`. */
  editing: string | null;
  setEditing: (id: string | null) => void;
}) => {
  const { canEdit: mayEdit, isLoading } = useProjectAccess(projectId);
  const canEdit = mayEdit && !isLoading;
  const { packages, change, install, notice } = model;
  const [updatingAll, setUpdatingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fromNpm = (packages ?? [])
    .filter(({ range }) => isRegistryRange(range))
    .map(({ name }) => name);
  const { latest, failed, retry } = useLatestVersions(fromNpm);
  const updates = (packages ?? []).flatMap((item) => {
    const range = updateFor(item.range, latest.get(item.name) ?? "");
    return range ? [{ ...item, range }] : [];
  });

  if (model.isLoading) {
    return <ListSkeleton rows={6} meta label="Loading the packages" />;
  }
  if (!model.hasManifest) {
    return (
      <EmptyState
        icon={PackageIcon}
        action={
          canEdit &&
          !model.isBranch && (
            <CreateManifest
              projectId={projectId}
              projectName={model.projectName}
            />
          )
        }
      >
        {model.isBranch
          ? "This branch has no package.json at the project root. Ask the agent to add one, or switch the editor to main."
          : "No package.json at the project root yet. It lists the packages a project uses."}
      </EmptyState>
    );
  }
  if (!packages) {
    return (
      <ErrorState title="Couldn't read package.json">
        It isn&apos;t valid JSON. Put it right in the editor, and the packages
        show here.
      </ErrorState>
    );
  }

  const updateAll = async () => {
    setUpdatingAll(true);
    setError(null);
    try {
      await change(`Updated ${plural(updates.length, "package")}`, (manifest) =>
        updates.reduce(
          (result, { name, range, section }) =>
            setPackage(result, name, range, section),
          manifest,
        ),
      );
    } catch (cause) {
      setError(errorText(cause, "Couldn't save package.json. Try again."));
    } finally {
      setUpdatingAll(false);
    }
  };

  const isBusy = notice?.kind === "updating" || install === "installing";
  const progress =
    notice?.kind === "updating"
      ? `Updating ${notice.path}…`
      : INSTALL_TEXT[install];
  return (
    <>
      {canEdit && (
        <FilterField
          label="Search npm to add a package"
          icon={SearchIcon}
          value={text}
          onChange={setText}
          className="h-8 shrink-0"
        />
      )}
      {(notice?.kind === "stale" || failed || error) && (
        <div className="flex flex-col gap-1.5">
          {notice?.kind === "stale" && (
            <LockLine
              notice={notice}
              canEdit={canEdit}
              onUpdate={model.updateLock}
            />
          )}
          {failed && (
            <Line icon={<CircleAlertIcon aria-hidden />}>
              <p className="min-w-0 flex-1">
                Couldn&apos;t ask npm for the latest versions.
              </p>
              <Button variant="outline" size="xs" onClick={retry}>
                Retry
              </Button>
            </Line>
          )}
          {error && (
            <p role="alert" className="text-destructive text-xs">
              {error}
            </p>
          )}
        </div>
      )}
      <div className="-mx-2 flex min-h-0 flex-1 flex-col overflow-y-auto">
        {text.trim() ? (
          <SearchResults
            text={text}
            listed={new Set(packages.map(({ name }) => name))}
            onAdd={({ name, version }, section) =>
              change(`Added ${name}`, (manifest) =>
                setPackage(manifest, name, `^${version}`, section),
              )
            }
          />
        ) : packages.length === 0 ? (
          <EmptyState icon={PackageIcon}>
            No packages yet.
            {canEdit && " Search npm above to add the first."}
          </EmptyState>
        ) : (
          SECTIONS.map((section) => {
            const items = packages.filter((item) => item.section === section);
            if (items.length === 0) return null;
            return (
              <section key={section} aria-label={LABELS[section]}>
                <h3 className="label-micro flex h-8 items-center gap-2 px-2">
                  {LABELS[section]}
                  <span className="tabular-nums">{items.length}</span>
                </h3>
                <ul>
                  {items.map((item) => (
                    <PackageRow
                      key={rowId(item)}
                      item={item}
                      latest={failed ? "" : latest.get(item.name)}
                      canEdit={canEdit}
                      isEditing={editing === rowId(item)}
                      onEditing={(open) =>
                        setEditing(open ? rowId(item) : null)
                      }
                      onVersion={(range) =>
                        change(`Changed ${item.name} to ${range}`, (manifest) =>
                          setPackage(manifest, item.name, range, section),
                        )
                      }
                      onRemove={() =>
                        change(`Removed ${item.name}`, (manifest) =>
                          removePackage(manifest, item.name, section),
                        )
                      }
                    />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
      <div className="flex min-h-7 items-center gap-3 max-sm:flex-wrap">
        <p
          role="status"
          className="text-muted-foreground flex min-w-0 flex-1 items-center gap-2 text-xs"
        >
          {isBusy && <Spinner className="size-3.5" />}
          {progress}
        </p>
        {canEdit && !text.trim() && updates.length > 1 && (
          <Button
            variant="outline"
            size="sm"
            disabled={updatingAll}
            onClick={() => void updateAll()}
          >
            {updatingAll && <Spinner className="size-3" />}
            Update all {updates.length}
          </Button>
        )}
      </div>
    </>
  );
};

/** Stays after closing, so a lock file that is being made is still saved. */
const ProjectPackages = ({
  projectId,
  open,
}: {
  projectId: Id<"projects">;
  open: boolean;
}) => {
  const close = usePackagesDialog((state) => state.close);
  const model = usePackages(projectId, open);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const leave = () => {
    setText("");
    setEditing(null);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        leave();
        close();
      }}
    >
      <DialogContent
        // Escape first clears the search or leaves the version being changed.
        onEscapeKeyDown={(event) => {
          if (!text && editing === null) return;
          event.preventDefault();
          leave();
        }}
        className="flex h-[min(90dvh,40rem)] flex-col sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>Packages</DialogTitle>
          <DialogDescription>
            What package.json{model.branch && ` on ${model.branch}`} asks npm
            for.
          </DialogDescription>
        </DialogHeader>
        <PackagesBody
          projectId={projectId}
          model={model}
          text={text}
          setText={setText}
          editing={editing}
          setEditing={setEditing}
        />
      </DialogContent>
    </Dialog>
  );
};

/** The packages of whichever project `usePackagesDialog` opened. Mount once per page. */
export const PackagesDialog = () => {
  const projectId = usePackagesDialog((state) => state.projectId);
  const [shown, setShown] = useState(projectId);
  if (projectId && projectId !== shown) setShown(projectId);
  return (
    shown && (
      <ProjectPackages
        key={shown}
        projectId={shown}
        open={projectId !== null}
      />
    )
  );
};
