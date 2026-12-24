"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { DatabaseIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { applyToPreview } from "@/features/env/lib/apply-to-preview";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { getApiErrorMessage } from "@/features/projects/utils/api-error";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { connectDatabase, disconnectDatabase } from "../lib/client";
import {
  browserKeyError,
  guessProvider,
  PROVIDER_LABELS,
} from "../lib/connection";
import { useDatabaseDialog } from "../store/use-database-dialog";

const linkClass =
  "text-foreground focus-visible:outline-ring rounded-sm underline underline-offset-2 focus-visible:outline-2";

const list = (names: string[]) => names.join(" and ");

const ConnectForm = ({
  projectId,
  onCancel,
  onDone,
}: {
  projectId: Id<"projects">;
  onCancel: () => void;
  onDone: () => void;
}) => {
  const [connectionString, setConnectionString] = useState("");
  const [browserKey, setBrowserKey] = useState("");
  const [shown, setShown] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isSupabase = guessProvider(connectionString) === "supabase";
  const keyIsWrong =
    isSupabase &&
    browserKey.trim() !== "" &&
    browserKeyError(browserKey.trim()) !== null;

  const connect = async () => {
    setConnecting(true);
    setError(null);
    try {
      const { provider, added, kept, env } = await connectDatabase({
        projectId,
        connectionString: connectionString.trim(),
        ...(isSupabase &&
          browserKey.trim() && { browserKey: browserKey.trim() }),
      });
      if (added.length > 0) await applyToPreview(projectId, env);
      const notes = [
        added.length > 0 && `Your app can use ${list(added)}.`,
        kept.length > 0 &&
          `${list(kept)} already had another value, so it stayed.`,
      ].filter(Boolean);
      toast.success(`Connected to ${PROVIDER_LABELS[provider]}`, {
        description: notes.join(" ") || undefined,
      });
      onDone();
    } catch (cause) {
      setError(
        getApiErrorMessage(cause, "Couldn't connect the database. Try again."),
      );
      setConnecting(false);
    }
  };

  // Under the field it is about.
  const errorText = error && (
    <p
      id="database-url-error"
      role="alert"
      className="text-destructive text-xs leading-5"
    >
      {error}
    </p>
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (connectionString.trim() && !connecting) void connect();
      }}
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="database-url">Connection string</Label>
        <div className="flex items-center gap-1.5">
          <Input
            id="database-url"
            type={shown ? "text" : "password"}
            value={connectionString}
            placeholder="postgresql://…"
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            aria-invalid={error !== null && !keyIsWrong}
            aria-describedby={
              error
                ? "database-url-error database-url-help"
                : "database-url-help"
            }
            onChange={(event) => {
              setConnectionString(event.target.value);
              setError(null);
            }}
            className="font-mono text-xs md:text-xs pointer-coarse:h-10"
          />
          <IconButton
            type="button"
            label={shown ? "Hide connection string" : "Show connection string"}
            aria-pressed={shown}
            className="text-muted-foreground -mr-2 size-8 shrink-0 pointer-coarse:size-10"
            onClick={() => setShown(!shown)}
          >
            {shown ? <EyeOffIcon /> : <EyeIcon />}
          </IconButton>
        </div>
        {!keyIsWrong && errorText}
        <p
          id="database-url-help"
          className="text-muted-foreground text-xs leading-5"
        >
          From{" "}
          <a
            href="https://supabase.com/dashboard/project/_?showConnect=true"
            target="_blank"
            rel="noreferrer"
            className={linkClass}
          >
            Supabase
          </a>{" "}
          (Connect, then Session pooler) or{" "}
          <a
            href="https://console.neon.tech/app/projects"
            target="_blank"
            rel="noreferrer"
            className={linkClass}
          >
            Neon
          </a>{" "}
          (Connect). Use a development database.
        </p>
      </div>
      {isSupabase && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="database-key">
            Publishable key{" "}
            <span className="text-faint-foreground font-normal">Optional</span>
          </Label>
          <Input
            id="database-key"
            value={browserKey}
            placeholder="sb_publishable_…"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-invalid={error !== null && keyIsWrong}
            aria-describedby="database-key-help"
            onChange={(event) => {
              setBrowserKey(event.target.value);
              setError(null);
            }}
            className="font-mono text-xs md:text-xs pointer-coarse:h-10"
          />
          {keyIsWrong && errorText}
          <p
            id="database-key-help"
            className="text-muted-foreground text-xs leading-5"
          >
            Your app reads its data with this key. It is under Project settings,
            API keys.
          </p>
        </div>
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          className="pointer-coarse:h-10"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          className="pointer-coarse:h-10"
          disabled={!connectionString.trim() || connecting}
        >
          {connecting && <Spinner className="size-3.5" />}
          {connecting ? "Connecting…" : "Connect"}
        </Button>
      </DialogFooter>
    </form>
  );
};

const DatabaseDialogBody = ({
  projectId,
  onClose,
}: {
  projectId: Id<"projects">;
  onClose: () => void;
}) => {
  const summary = useQuery(api.projectDatabases.summary, { projectId });
  const [replacing, setReplacing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {summary && !replacing ? "Database" : "Connect a database"}
        </DialogTitle>
        <DialogDescription>
          The agent can read your tables and rows, and sends what it reads to
          the model you picked. It asks before every change. The connection is
          stored encrypted, only for you.
        </DialogDescription>
      </DialogHeader>
      {summary === undefined ? (
        <Skeleton className="h-14 w-full" aria-busy="true" />
      ) : summary && !replacing ? (
        <>
          <div className="border-border/70 bg-muted/30 flex min-w-0 items-center gap-3 rounded-lg border p-3">
            <DatabaseIcon
              aria-hidden
              className="text-muted-foreground size-4 shrink-0 stroke-[1.5]"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium">
                {PROVIDER_LABELS[summary.provider]}
                <span className="text-muted-foreground font-normal">
                  {" "}
                  · {summary.database}
                </span>
              </p>
              <p className="text-muted-foreground truncate font-mono text-[11px]">
                {summary.host}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground sm:mr-auto pointer-coarse:h-10"
              onClick={() => setConfirming(true)}
            >
              Disconnect…
            </Button>
            <Button
              type="button"
              variant="outline"
              className="pointer-coarse:h-10"
              onClick={() => setReplacing(true)}
            >
              Connect another
            </Button>
          </DialogFooter>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={`Disconnect ${summary.database}?`}
            action="Disconnect database"
            onConfirm={async () => {
              await disconnectDatabase(projectId);
              onClose();
            }}
            describeError={(error) =>
              getApiErrorMessage(error, "Couldn't disconnect. Try again.")
            }
          >
            To connect again you need its address and password. The data in it
            and your environment variables stay as they are.
          </ConfirmDialog>
        </>
      ) : (
        <ConnectForm
          projectId={projectId}
          onCancel={() => (replacing ? setReplacing(false) : onClose())}
          onDone={onClose}
        />
      )}
    </>
  );
};

/** The database of whichever project `useDatabaseDialog` opened. Mount once per page. */
export const DatabaseDialog = () => {
  const projectId = useDatabaseDialog((state) => state.projectId);
  const close = useDatabaseDialog((state) => state.close);
  return (
    <Dialog
      open={projectId !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        {projectId && (
          <DatabaseDialogBody
            key={projectId}
            projectId={projectId}
            onClose={close}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};
