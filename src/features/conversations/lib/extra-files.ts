/**
 * Files that don't fit in a message, on their way into the project instead:
 * where each goes, what is left out and what is said beforehand. Pure.
 */
import { validateName } from "@/features/projects/components/file-explorer/validate-name";
import {
  MAX_FILE_BYTES,
  MAX_TEXT_BYTES,
} from "@/features/projects/lib/file-limits";
import { plural } from "@/lib/format";
import { isInNeverDeployedDir, isSecretFile } from "@/lib/secret-paths";

import {
  isImageMimeType,
  TEXT_MIME_TYPE,
} from "../../../../convex/lib/attachments";
import { attachableType } from "./attachments";
import type { ThreadDraft } from "./drafts";

export const DEFAULT_FOLDER = "attachments";

/** The most files one offer holds; more belong in the file explorer. */
export const MAX_EXTRA_FILES = 100;

/** What the message's context accepts; see `server/message-schema.ts`. */
const MAX_PATH_CHARS = 500;

/** More names than this in the message's text would only be noise. */
const MAX_NAMED = 10;

type Picked = Pick<File, "name" | "size" | "type">;

/** "./docs//img/" → "docs/img"; "" is the project's top level. */
export const readFolder = (
  typed: string,
): { path: string; problem: string | null } => {
  const segments = typed
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment && segment !== ".");
  const path = segments.join("/");
  for (const segment of segments) {
    const problem = validateName(segment, []);
    if (problem) return { path, problem };
  }
  if (isInNeverDeployedDir(path)) {
    return {
      path,
      problem: "Files can't be added there. Pick another folder.",
    };
  }
  return { path, problem: null };
};

/** `name`, or "name-2.png", "name-3.png" … when it is taken, whatever the case. */
export const freeName = (name: string, taken: ReadonlySet<string>) => {
  if (!taken.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  const [stem, extension] =
    dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let n = 2; ; n++) {
    const next = `${stem}-${n}${extension}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
};

export interface PlannedFile {
  id: string;
  /** Its name in the project. */
  name: string;
  path: string;
  /** Its own name was taken. */
  renamed: boolean;
}

export interface ExtraPlan {
  adds: PlannedFile[];
  /** Files that can't be added, by id, and why. */
  refused: Map<string, string>;
}

const refusal = (file: Picked, name: string, path: string) => {
  if (isSecretFile(name)) return "May hold secrets";
  if (file.size > MAX_FILE_BYTES) return "Larger than 20 MB";
  if (path.length > MAX_PATH_CHARS) return "Name is too long";
  return name ? validateName(name, []) : "Has no name";
};

/** Where each file goes. `taken` are the names already in the folder. */
export const planExtras = (
  files: readonly { id: string; file: Picked }[],
  folder: string,
  taken: readonly string[],
): ExtraPlan => {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  const plan: ExtraPlan = { adds: [], refused: new Map() };
  for (const { id, file } of files) {
    const own = file.name.trim();
    const name = freeName(own, used);
    const path = folder ? `${folder}/${name}` : name;
    const why = refusal(file, own, path);
    if (why) {
      plan.refused.set(id, why);
      continue;
    }
    used.add(name.toLowerCase());
    plan.adds.push({ id, name, path, renamed: name !== own });
  }
  return plan;
};

/** Whether the agent can look inside it once it is in the project. */
export const isReadable = (file: Picked) => {
  const type = attachableType(file);
  if (type === TEXT_MIME_TYPE) return file.size <= MAX_TEXT_BYTES;
  return type !== null && isImageMimeType(type);
};

export const countFiles = (count: number) => plural(count, "file");

export const folderLabel = (folder: string) =>
  folder ? `${folder}/` : "the project's top level";

/** The line in the message for files its context has no room for. */
export const mentionLine = (paths: readonly string[], folder: string) => {
  if (paths.length === 0) return "";
  return paths.length <= MAX_NAMED
    ? `Also in the project: ${paths.map((path) => `\`${path}\``).join(", ")}`
    : `${paths.length} more files are at ${folder ? `\`${folder}/\`` : "the project's top level"}.`;
};

/** Everything "Add to project" does, said before it is done. */
export const describeExtras = ({
  count,
  folder,
  isNew,
  room,
  unreadable,
  onBranch,
}: {
  count: number;
  folder: string;
  /** The folder isn't there yet. */
  isNew: boolean;
  /** Context places left in the message. */
  room: number;
  /** How many the agent can't look inside. */
  unreadable: number;
  onBranch: boolean;
}) => {
  const attached = Math.min(count, Math.max(room, 0));
  const named = count - attached;
  const one = count === 1;
  let mention = `${one ? "It goes" : "They go"} with this message as context.`;
  if (attached === 0) {
    mention = `This message has no room for more context, so ${one ? "it is" : "they are"} only mentioned in its text.`;
  } else if (named > 0) {
    mention = `${plural(attached, "goes", "go")} with this message as context, the other ${named === 1 ? "one is" : `${named} are`} mentioned in its text.`;
  }
  let unseen = "";
  if (unreadable > 0) {
    const which = one ? "this one" : `${unreadable} of them`;
    unseen = `The agent can see that ${unreadable === count && !one ? "they are" : `${which} ${unreadable === 1 ? "is" : "are"}`} there, but can't read PDFs, very large text or other binary files.`;
  }
  return [
    `Adds ${countFiles(count)} to ${folderLabel(folder)}${isNew ? " (a new folder)" : ""}. Files already there stay as they are.`,
    mention,
    unseen,
    onBranch &&
      "This thread works on a branch, but these go to the project itself: the agent finds them here too, and they stay if you discard the branch.",
  ]
    .filter(Boolean)
    .join(" ");
};

/** The draft with the added files: `room` as context, the rest as `line`. */
export const mentionFiles = (
  draft: ThreadDraft,
  paths: readonly string[],
  room: number,
  line: string,
): ThreadDraft => ({
  ...draft,
  paths: [...new Set([...draft.paths, ...paths.slice(0, Math.max(room, 0))])],
  text: line
    ? [draft.text.trimEnd(), line].filter(Boolean).join("\n\n")
    : draft.text,
});

/** The draft without them again. What was typed since stays. */
export const unmentionFiles = (
  draft: ThreadDraft,
  paths: readonly string[],
  line: string,
): ThreadDraft => {
  const at = line ? draft.text.indexOf(line) : -1;
  return {
    ...draft,
    paths: draft.paths.filter((path) => !paths.includes(path)),
    text:
      at === -1
        ? draft.text
        : [
            draft.text.slice(0, at).trimEnd(),
            draft.text.slice(at + line.length).trimStart(),
          ]
            .filter(Boolean)
            .join("\n\n"),
  };
};
