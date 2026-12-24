"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { formatDistanceToNowStrict } from "date-fns";
import { CheckIcon, CopyIcon, LinkIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { DASHBOARD_HREF } from "@/lib/routes";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { INVITE_DAYS } from "../../../../convex/lib/memberLimits";
import { usePresent } from "../hooks/use-presence";
import { inviteUrl, ROLE_LABEL, type MemberRole } from "../lib/roles";
import { usePeopleDialog } from "../store/use-people-dialog";
import { PersonAvatar } from "./person-avatar";

type People = NonNullable<FunctionReturnType<typeof api.members.list>>;
type Member = People["members"][number];
type Invite = FunctionReturnType<typeof api.members.invites>[number];

const COPIED_MS = 1600;
const REMOVE = "remove";

const failed = (error: unknown) =>
  toast.error(getMutationErrorMessage(error, "That didn't work. Try again."));

/** What a link of each role lets people do, under the role picker. */
const ROLE_HINT: Record<MemberRole, string> = {
  editor:
    "They can change files and use the agent, with their own model keys. Code they write runs in your preview with your environment variables, so only invite people you trust.",
  viewer:
    "They can read the files and the agent's threads, and run the preview. They can't change anything.",
};

const RoleSelect = ({
  label,
  value,
  onChange,
  onRemove,
}: {
  label: string;
  value: MemberRole;
  onChange: (role: MemberRole) => void;
  onRemove?: () => void;
}) => (
  <Select
    value={value}
    onValueChange={(next) =>
      next === REMOVE ? onRemove?.() : onChange(next as MemberRole)
    }
  >
    <SelectTrigger
      size="sm"
      aria-label={label}
      className="w-28 shrink-0 px-2.5 text-xs pointer-coarse:h-10!"
    >
      <SelectValue />
    </SelectTrigger>
    <SelectContent position="popper" align="end">
      <SelectItem value="editor">{ROLE_LABEL.editor}</SelectItem>
      <SelectItem value="viewer">{ROLE_LABEL.viewer}</SelectItem>
      {onRemove && (
        <>
          <SelectSeparator />
          <SelectItem value={REMOVE}>Remove…</SelectItem>
        </>
      )}
    </SelectContent>
  </Select>
);

const InviteRow = ({
  invite,
  copied,
  onCopy,
}: {
  invite: Invite;
  copied: boolean;
  onCopy: () => void;
}) => {
  const removeInvite = useMutation(api.members.removeInvite);
  const kind = invite.role === "editor" ? "edit" : "view";
  return (
    <li className="flex min-h-10 items-center gap-2 max-sm:min-h-12">
      <span className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-full">
        <LinkIcon aria-hidden className="size-3.5" />
      </span>
      <p className="min-w-0 flex-1 text-[13px]">
        Link to {kind}
        <span className="text-faint-foreground text-xs">
          {/* On a phone there is only room for it on a line of its own. */}
          <span className="max-sm:hidden"> · </span>
          <br className="sm:hidden" />
          ends in {formatDistanceToNowStrict(invite.expiresAt)}
        </span>
      </p>
      <Button
        variant="ghost"
        size="sm"
        aria-label={copied ? "Link copied" : `Copy the link to ${kind}`}
        onClick={onCopy}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
        {copied ? "Copied" : "Copy"}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Turn off the link to ${kind}`}
        title="Turn off"
        className="text-muted-foreground"
        onClick={() => void removeInvite({ id: invite._id }).catch(failed)}
      >
        <Trash2Icon />
      </Button>
    </li>
  );
};

/** The owner's part: a link that lets people in, and the ones still on. */
const InvitePeople = ({ projectId }: { projectId: Id<"projects"> }) => {
  const invites = useQuery(api.members.invites, { projectId });
  const createInvite = useMutation(api.members.createInvite);
  const [role, setRole] = useState<MemberRole>("editor");
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(null), COPIED_MS);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(inviteUrl(token));
      setCopied(token);
    } catch {
      toast.error("Couldn't copy the link", { description: inviteUrl(token) });
    }
  };

  const create = async () => {
    setCreating(true);
    try {
      await copy(await createInvite({ projectId, role }));
    } catch (error) {
      failed(error);
    } finally {
      setCreating(false);
    }
  };

  return (
    <section aria-label="Invite" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <RoleSelect
          label="What people with the link can do"
          value={role}
          onChange={setRole}
        />
        <Button
          disabled={creating}
          onClick={() => void create()}
          className="flex-1"
        >
          <LinkIcon />
          Create invite link
        </Button>
      </div>
      <p className="text-muted-foreground text-xs leading-4.5">
        {ROLE_HINT[role]} The link works for {INVITE_DAYS} days.
      </p>
      <span aria-live="polite" className="sr-only">
        {copied ? "Invite link copied" : ""}
      </span>
      {invites && invites.length > 0 && (
        <ul aria-label="Invite links" className="flex flex-col">
          {invites.map((invite) => (
            <InviteRow
              key={invite._id}
              invite={invite}
              copied={copied === invite.token}
              onCopy={() => void copy(invite.token)}
            />
          ))}
        </ul>
      )}
    </section>
  );
};

/** Someone about to be taken out, or the reader about to leave. */
type Leaving = { userId: string; name: string; self: boolean };

const PeopleBody = ({ projectId }: { projectId: Id<"projects"> }) => {
  const router = useRouter();
  const close = usePeopleDialog((state) => state.close);
  const people = useQuery(api.members.list, { projectId });
  const present = usePresent(projectId);
  const setRole = useMutation(api.members.setRole);
  const remove = useMutation(api.members.remove);
  const leave = useMutation(api.members.leave);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const isOwner = people?.role === "owner";

  const whereIs = (userId: string) => {
    const there = present.find((person) => person.userId === userId);
    if (!there) return null;
    return there.fileName ? `In ${there.fileName}` : "Here now";
  };

  const confirm = async ({ userId, name, self }: Leaving) => {
    try {
      if (!self) {
        await remove({ projectId, userId });
        toast(`Removed ${name}`);
        return;
      }
      close();
      // First away from the project, so it doesn't close under the reader.
      router.push(DASHBOARD_HREF);
      await leave({ projectId });
      toast("You left the project");
    } catch (error) {
      failed(error);
    }
  };

  const nameOf = ({ userId, name }: Pick<Member, "userId" | "name">) =>
    userId === people?.userId ? `${name} (you)` : name;

  return (
    <>
      <DialogHeader>
        <DialogTitle>People</DialogTitle>
        <DialogDescription>
          {isOwner
            ? "Work on this project together. Everyone sees the same files and threads."
            : "Who works on this project. Its owner invites people."}
        </DialogDescription>
      </DialogHeader>
      {isOwner && <InvitePeople projectId={projectId} />}
      {people === undefined && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      )}
      {people && (
        <ul
          aria-label="People in this project"
          className="-mx-2 min-h-0 overflow-y-auto border-t px-2 pt-2"
        >
          <PersonRow
            name={
              isOwner
                ? people.owner.name
                  ? `${people.owner.name} (you)`
                  : "You"
                : (people.owner.name ?? "The owner")
            }
            where={whereIs(people.owner.userId)}
          >
            <span className="text-muted-foreground pr-2.5 text-xs">
              {ROLE_LABEL.owner}
            </span>
          </PersonRow>
          {people.members.map((member) => {
            const { userId, name, role } = member;
            const self = userId === people.userId;
            return (
              <PersonRow
                key={userId}
                name={nameOf(member)}
                imageUrl={member.imageUrl}
                where={whereIs(userId)}
              >
                {isOwner ? (
                  <RoleSelect
                    label={`What ${name} can do`}
                    value={role}
                    onChange={(next) =>
                      void setRole({ projectId, userId, role: next }).catch(
                        failed,
                      )
                    }
                    onRemove={() => setLeaving({ userId, name, self: false })}
                  />
                ) : (
                  <>
                    <span className="text-muted-foreground text-xs">
                      {ROLE_LABEL[role]}
                    </span>
                    {self && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setLeaving({ userId, name, self })}
                      >
                        Leave…
                      </Button>
                    )}
                  </>
                )}
              </PersonRow>
            );
          })}
        </ul>
      )}
      <AlertDialog
        open={leaving !== null}
        onOpenChange={(open) => !open && setLeaving(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {leaving?.self
                ? "Leave this project?"
                : `Remove ${leaving?.name}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {leaving?.self
                ? "You need a new invite link to come back. Your changes and threads stay in the project."
                : "They can't open the project anymore, and any reply the agent is writing for them stops. Their changes and threads stay."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => leaving && void confirm(leaving)}
            >
              {leaving?.self ? "Leave" : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

const PersonRow = ({
  name,
  imageUrl,
  where,
  children,
}: {
  name: string;
  imageUrl?: string | null;
  /** Where they are in the project right now, if they have it open. */
  where: string | null;
  children: React.ReactNode;
}) => (
  <li className="flex min-h-11 items-center gap-2.5">
    <PersonAvatar name={name} imageUrl={imageUrl} />
    <div className="min-w-0 flex-1">
      <p className="truncate text-[13px] font-medium" title={name}>
        {name}
      </p>
      {where && (
        <p className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs">
          <span
            aria-hidden
            className="bg-success size-1.5 shrink-0 rounded-full"
          />
          <span className="truncate">{where}</span>
        </p>
      )}
    </div>
    {children}
  </li>
);

/** The people of whichever project `usePeopleDialog` opened. Mount once per page. */
export const PeopleDialog = () => {
  const projectId = usePeopleDialog((state) => state.projectId);
  const close = usePeopleDialog((state) => state.close);
  return (
    <Dialog open={projectId !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex max-h-[min(90dvh,42rem)] flex-col sm:max-w-md">
        {projectId && <PeopleBody key={projectId} projectId={projectId} />}
      </DialogContent>
    </Dialog>
  );
};
