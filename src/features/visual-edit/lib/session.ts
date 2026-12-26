import type { PreviewMessage } from "@/features/preview/lib/preview-messages";
import type { TailwindLookup } from "./classes";
import { editsBetween } from "./edits";
import type { PageElement } from "./page-element";
import {
  describeProperties,
  editableText,
  findTarget,
  classNames,
  followTarget,
  OutOfStep,
  planChanges,
  type FileChange,
  type Plan,
  type Target,
} from "./plan";
import {
  CannotEdit,
  isSafeValue,
  type Changes,
  type StyleProperty,
  type StyleValue,
} from "./types";
import { isCodeFile, type ProjectFiles } from "./usages";

/** What Flint tells the page's script while editing. */
export type EditCommand =
  | { type: "edit"; on: boolean; selector?: string }
  | {
      type: "edit-show";
      styles: Record<string, string>;
      text?: string;
      /** More elements that look the same, by selector. */
      also?: string;
    }
  | { type: "edit-reset" | "edit-saved" | "edit-locate" | "edit-parent" }
  | { type: "edit-switch"; go: boolean };

export interface EditServices {
  send: (command: EditCommand) => void;
  /** The project as the preview runs it; null while it loads. */
  files: () => ProjectFiles | null;
  /** Null without Tailwind; waits while it loads. */
  tailwind: () => Promise<TailwindLookup | null>;
  write: (change: FileChange) => Promise<void>;
  canEdit: () => boolean;
  /** Why a write failed, for the user. */
  errorText: (error: unknown) => string;
}

const planError = (error: unknown) =>
  error instanceof CannotEdit || error instanceof OutOfStep
    ? error.message
    : "Flint couldn't read this project's styles. Try again.";

const NO_CHANGES: Changes = { styles: {} };

type Step =
  | { kind: "draft"; before: Changes; after: Changes; field: string }
  | { kind: "saved"; files: FileChange[] };

/** What waits for the user to save or drop the changes. */
export type Waiting = "select" | "parent" | "leave";

export interface EditState {
  on: boolean;
  element: PageElement | null;
  target: Target | null;
  locating: boolean;
  /** Why nothing about this element can be edited. */
  blocked: string | null;
  text: { text: string } | { reason: string } | null;
  changes: Changes;
  plan: Plan | null;
  planning: boolean;
  saving: boolean;
  error: string | null;
  /** Said after a save, e.g. that something else overrules it. */
  note: string | null;
  canUndo: boolean;
  canRedo: boolean;
  waiting: Waiting | null;
}

const INITIAL: EditState = {
  on: false,
  element: null,
  target: null,
  locating: false,
  blocked: null,
  text: null,
  changes: NO_CHANGES,
  plan: null,
  planning: false,
  saving: false,
  error: null,
  note: null,
  canUndo: false,
  canRedo: false,
  waiting: null,
};

const NOTHING_SELECTED = {
  element: null,
  target: null,
  locating: false,
  blocked: null,
  text: null,
  changes: NO_CHANGES,
  plan: null,
  planning: false,
  waiting: null,
} satisfies Partial<EditState>;

export const hasChanges = ({ text, styles }: Changes) =>
  text !== undefined || Object.keys(styles).length > 0;

/** The page and the files can be a moment apart after a save. */
const RETRY_MS = 500;
const MAX_RETRIES = 12;
const MAX_STEPS = 100;
/** Of one file, for elements on the page that older code made. */
const MAX_VERSIONS = 100;

type EditMessage = Extract<PreviewMessage, { type: `edit-${string}` }>;

/** One preview's visual editing: the selected element and its changes. */
export class EditSession {
  private state = INITIAL;
  private readonly listeners = new Set<() => void>();
  private past: Step[] = [];
  private future: Step[] = [];
  /** Selections and plans in flight; only the newest one counts. */
  private round = 0;
  private planRound = 0;
  /** Counts stops: what a stopped session still waits for is ignored. */
  private life = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  private services: EditServices = {
    send: () => {},
    files: () => null,
    tailwind: async () => null,
    write: async () => {},
    canEdit: () => false,
    errorText: String,
  };

  /** What it works with now, e.g. after the project's files changed. */
  connect = (services: EditServices) => {
    this.services = services;
  };

  /** Saved here, but not in the files Flint has been sent yet. */
  private readonly written = new Map<string, FileChange>();

  private files() {
    const files = this.services.files();
    if (!files || this.written.size === 0) return files;
    const current = new Map(files);
    for (const [path, { before, after }] of this.written) {
      if (files.get(path) === before) current.set(path, after);
      else this.written.delete(path);
    }
    return current;
  }

  /** Texts each file has had, since the page can still run older ones. */
  private readonly versions = new Map<string, string[]>();
  private keepVersion(path: string, text: string) {
    const kept = this.versions.get(path);
    if (!kept) this.versions.set(path, [text]);
    else if (kept.at(-1) !== text) {
      this.versions.set(path, [...kept, text].slice(-MAX_VERSIONS));
    }
  }
  private keepVersions(files: ProjectFiles | null) {
    if (!files) return;
    for (const [path, text] of files) {
      if (isCodeFile(path)) this.keepVersion(path, text);
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.state;

  private set(patch: Partial<EditState>) {
    this.state = {
      ...this.state,
      ...patch,
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
    };
    this.listeners.forEach((listener) => listener());
  }

  start = () => {
    if (this.state.on || !this.services.canEdit()) return;
    this.past = [];
    this.future = [];
    this.written.clear();
    this.keepVersions(this.files());
    this.state = INITIAL;
    this.set({ on: true });
    this.services.send({ type: "edit", on: true });
  };

  /** Leaves at once; `leave` asks about unsaved changes first. */
  stop = () => {
    if (!this.state.on) return;
    this.life++;
    this.round++;
    this.planRound++;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.services.send({ type: "edit", on: false });
    this.past = [];
    this.future = [];
    this.set(INITIAL);
  };

  leave = () => {
    if (this.guard("leave")) this.stop();
  };

  selectParent = () => {
    if (!this.state.element?.hasParent || this.state.saving) return;
    if (this.guard("parent")) this.services.send({ type: "edit-parent" });
  };

  /** False when unsaved changes have to be decided about first. */
  private guard(waiting: Waiting) {
    if (this.state.saving) return false;
    if (!hasChanges(this.state.changes)) return true;
    this.set({ waiting });
    return false;
  }

  keepEditing = () => {
    if (this.state.waiting === "select") {
      this.services.send({ type: "edit-switch", go: false });
    }
    this.set({ waiting: null });
  };

  private proceed(waiting: Waiting | null) {
    this.set({ waiting: null });
    if (waiting === "leave") this.stop();
    if (waiting === "parent") this.services.send({ type: "edit-parent" });
    if (waiting === "select") {
      this.services.send({ type: "edit-switch", go: true });
    }
  }

  /** The page loaded again, e.g. a static site after a save. */
  pageLoaded = () => {
    if (!this.state.on) return;
    this.services.send({
      type: "edit",
      on: true,
      selector: this.state.element?.selector,
    });
  };

  receive = (message: EditMessage) => {
    if (!this.state.on) return;
    switch (message.type) {
      case "edit-selected":
        this.select(
          message.element,
          message.why !== "click",
          message.why === "refresh" ? this.retries : 0,
        );
        return;
      case "edit-switch":
        if (this.state.saving) {
          this.services.send({ type: "edit-switch", go: false });
        } else if (hasChanges(this.state.changes)) {
          this.set({ waiting: "select" });
        } else this.services.send({ type: "edit-switch", go: true });
        return;
      case "edit-gone": {
        const lost = hasChanges(this.state.changes);
        this.round++;
        this.planRound++;
        this.dropDrafts();
        this.set({
          ...NOTHING_SELECTED,
          note: lost
            ? "That element left the page, so its unsaved changes are gone."
            : "That element isn't on the page anymore.",
        });
        return;
      }
      case "edit-settled":
        this.set({
          note:
            message.missing.length > 0
              ? `Saved, but something else on the page still decides the ${describeProperties(message.missing)}.`
              : null,
        });
        return;
      case "edit-key":
        this.run(message.action);
    }
  };

  run = (action: "leave" | "undo" | "redo" | "save" | "parent") => {
    if (action === "leave") this.leave();
    if (action === "undo") void this.undo();
    if (action === "redo") void this.redo();
    if (action === "save") void this.save();
    if (action === "parent") this.selectParent();
  };

  private dropDrafts() {
    this.past = this.past.filter(({ kind }) => kind === "saved");
    this.future = this.future.filter(({ kind }) => kind === "saved");
  }

  /** An HTML page shows its old self until it has loaded again. */
  private changedAt = -Infinity;
  private pageIsBehind = (element: PageElement) =>
    element.source.kind === "html" && Date.now() - this.changedAt < 5_000;

  /**
   * Finds the selected element in the project's files. `again`: it is the
   * element that was selected already, so its unsaved changes stay.
   */
  private select(element: PageElement, again: boolean, tries = 0) {
    const round = ++this.round;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    const files = this.files();
    let target: Target | null = null;
    let text: EditState["text"] = null;
    let blocked: string | null = null;
    try {
      if (!files) throw new OutOfStep("The project is still loading.");
      target = findTarget(
        files,
        element,
        (path) => this.versions.get(path) ?? [],
      );
      text = editableText(target, element);
      if ("reason" in text && this.pageIsBehind(element)) {
        throw new OutOfStep(text.reason);
      }
    } catch (error) {
      const wait =
        error instanceof OutOfStep ||
        (error instanceof CannotEdit && this.pageIsBehind(element));
      if (wait && tries < MAX_RETRIES) {
        // The page is about to get the newer code, or Flint its newer text.
        if (!again || !this.state.element) {
          this.dropDrafts();
          this.set({
            ...NOTHING_SELECTED,
            element,
            locating: true,
            note: null,
          });
        }
        this.retryTimer = setTimeout(() => {
          if (round !== this.round) return;
          this.retries = tries + 1;
          this.services.send({ type: "edit-locate" });
        }, RETRY_MS);
        return;
      }
      if (!(error instanceof CannotEdit || error instanceof OutOfStep)) {
        throw error;
      }
      // A slow build doesn't cost the user their changes: Flint has followed
      // the element in the files itself.
      if (wait && again && this.state.target) {
        this.retries = 0;
        return;
      }
      target = null;
      text = null;
      blocked = error.message;
    }
    this.retries = 0;
    const previous = this.state.target;
    const same =
      again &&
      previous !== null &&
      target !== null &&
      previous.path === target.path &&
      previous.tag === target.tag &&
      (previous.at === target.at || previous.text !== target.text);
    if (!same) this.dropDrafts();
    this.set({
      element,
      target,
      blocked,
      locating: false,
      text,
      changes: same ? this.state.changes : NO_CHANGES,
      plan: same ? this.state.plan : null,
      waiting: same ? this.state.waiting : null,
      error: same ? this.state.error : null,
      note: same ? this.state.note : null,
    });
    if (same && hasChanges(this.state.changes)) {
      this.showChanges();
      void this.replan();
    }
  }

  private retries = 0;

  /** The project's files changed: the element may be somewhere else now. */
  filesChanged = () => {
    const { target, element, saving } = this.state;
    const files = this.files();
    if (this.state.on) this.keepVersions(files);
    if (!files || !target || !element || saving) return;
    const text = files.get(target.path);
    if (text === target.text) {
      // Another file, e.g. the stylesheet the plan writes to.
      if (hasChanges(this.state.changes)) void this.replan();
      return;
    }
    const next =
      text === undefined
        ? null
        : followTarget(target, text, editsBetween(target.text, text));
    this.changedAt = Date.now();
    if (next) {
      const old = new Set(classNames(target));
      const now = classNames(next);
      this.set({
        target: next,
        // As the page will have them: its own answer comes a moment later.
        element: {
          ...element,
          classes: [
            ...element.classes.filter(
              (name) => !old.has(name) || now.includes(name),
            ),
            ...now.filter((name) => !element.classes.includes(name)),
          ],
        },
      });
      if (hasChanges(this.state.changes)) void this.replan();
    }
    // The page knows its new text and classes once it has the new code.
    this.services.send({ type: "edit-locate" });
  };

  setStyles = (
    styles: Partial<Record<StyleProperty, StyleValue>>,
    field: string,
  ) => {
    const safe = Object.entries(styles).filter(([name, value]) =>
      isSafeValue(name as StyleProperty, value.css),
    );
    if (safe.length === 0) return;
    const next = { ...this.state.changes.styles, ...Object.fromEntries(safe) };
    this.change({ ...this.state.changes, styles: next }, field);
  };

  setText = (text: string) => {
    const now = this.state.text;
    if (!now || !("text" in now)) return;
    const { styles } = this.state.changes;
    this.change(text === now.text ? { styles } : { text, styles }, "text");
  };

  private change(after: Changes, field: string) {
    if (!this.state.target || this.state.saving) return;
    const before = this.state.changes;
    const last = this.past.at(-1);
    // Typing or holding an arrow key is one step.
    if (last?.kind === "draft" && last.field === field && !this.stepEnded) {
      last.after = after;
    } else this.past.push({ kind: "draft", before, after, field });
    this.past = this.past.slice(-MAX_STEPS);
    this.stepEnded = false;
    this.future = [];
    this.applyChanges(after);
  }

  private stepEnded = true;
  /** The next change of the same field is a step of its own. */
  endStep = () => {
    this.stepEnded = true;
  };

  private applyChanges(changes: Changes) {
    this.set({ changes, error: null, note: null, waiting: null });
    this.showChanges();
    void this.replan();
  }

  private showChanges() {
    const { changes, plan } = this.state;
    if (!hasChanges(changes)) {
      this.services.send({ type: "edit-reset" });
      return;
    }
    this.services.send({
      type: "edit-show",
      styles: Object.fromEntries(
        Object.entries(changes.styles).map(([name, { css, live }]) => [
          name,
          live ?? css,
        ]),
      ),
      ...(changes.text !== undefined && { text: changes.text }),
      ...(plan?.sharedRule && { also: plan.sharedRule }),
    });
  }

  private async makePlan() {
    const { target, element, changes } = this.state;
    const files = this.files();
    if (!target || !element) return null;
    if (!files) throw new OutOfStep("The project is still loading. Try again.");
    const tailwind = await this.services.tailwind();
    return planChanges({ files, target, element, changes, tailwind });
  }

  private async replan() {
    const round = ++this.planRound;
    if (!hasChanges(this.state.changes)) {
      this.set({ plan: null, planning: false });
      return;
    }
    this.set({ planning: true });
    try {
      const plan = await this.makePlan();
      if (round !== this.planRound) return;
      const before = this.state.plan?.sharedRule ?? null;
      this.set({ plan, planning: false });
      if (plan && plan.sharedRule !== before) this.showChanges();
    } catch (error) {
      if (round !== this.planRound) return;
      this.set({ plan: null, planning: false, error: planError(error) });
    }
  }

  discard = () => {
    const { waiting, saving } = this.state;
    if (saving) return;
    this.planRound++;
    this.dropDrafts();
    this.set({
      changes: NO_CHANGES,
      plan: null,
      planning: false,
      error: null,
    });
    this.services.send({ type: "edit-reset" });
    this.proceed(waiting);
  };

  /** Writes files in order; what was written before one failed can be undone. */
  private async writeAll(files: FileChange[]) {
    const done: FileChange[] = [];
    try {
      for (const file of files) {
        await this.services.write(file);
        this.written.set(file.path, file);
        done.push(file);
      }
      return { done, error: null };
    } catch (error) {
      return { done, error: this.services.errorText(error) };
    }
  }

  save = async () => {
    const { saving, waiting, changes } = this.state;
    if (saving || !hasChanges(changes) || !this.services.canEdit()) return;
    const { life } = this;
    this.planRound++;
    this.set({ saving: true, planning: false, error: null, note: null });
    let plan: Plan | null;
    try {
      // Made again from the files as they are now.
      plan = await this.makePlan();
    } catch (error) {
      if (life === this.life) {
        this.set({ saving: false, error: planError(error) });
      }
      return;
    }
    if (life !== this.life) return;
    if (!plan || plan.files.length === 0) {
      const refused = plan?.refusals[0]?.reason ?? null;
      this.set({ saving: false, plan, error: refused });
      if (!refused) this.discard();
      return;
    }
    const { done, error } = await this.writeAll(plan.files);
    if (life !== this.life) return;
    if (error) {
      if (done.length > 0) this.recordSave(done);
      this.set({ saving: false, plan, error });
      this.filesChanged();
      return;
    }
    // What couldn't be done stays, with the reason and the way to the agent.
    const refused = new Set(plan.refusals.map(({ what }) => what));
    const left: Changes = {
      ...(refused.has("text") && { text: changes.text }),
      styles: Object.fromEntries(
        Object.entries(changes.styles).filter(([name]) =>
          refused.has(name as StyleProperty),
        ),
      ),
    };
    this.recordSave(done);
    const { element } = this.state;
    const saved = Object.entries(changes.styles).filter(
      ([name]) => !refused.has(name as StyleProperty),
    );
    this.set({
      saving: false,
      element: element && {
        ...element,
        styles: {
          ...element.styles,
          ...Object.fromEntries(saved.map(([name, { css }]) => [name, css])),
        },
      },
      changes: left,
      plan: null,
      text:
        changes.text !== undefined && !refused.has("text")
          ? { text: changes.text.replace(/\s+/g, " ").trim() }
          : this.state.text,
    });
    this.services.send({ type: "edit-saved" });
    this.filesChanged();
    if (hasChanges(left)) {
      this.showChanges();
      void this.replan();
      this.keepEditing();
    } else this.proceed(waiting);
  };

  private recordSave(files: FileChange[]) {
    this.past = this.past.filter(({ kind }) => kind === "saved");
    this.past.push({ kind: "saved", files });
    this.future = [];
    this.stepEnded = true;
  }

  undo = () => this.step("undo");
  redo = () => this.step("redo");

  private async step(direction: "undo" | "redo") {
    if (this.state.saving) return;
    const [from, to] =
      direction === "undo"
        ? [this.past, this.future]
        : [this.future, this.past];
    const step = from.at(-1);
    if (!step) return;
    this.stepEnded = true;
    if (step.kind === "draft") {
      from.pop();
      to.push(step);
      this.applyChanges(direction === "undo" ? step.before : step.after);
      return;
    }
    const files =
      direction === "undo"
        ? step.files
            .map(({ path, before, after }) => ({
              path,
              before: after,
              after: before,
            }))
            .reverse()
        : step.files;
    this.set({ saving: true, error: null, note: null });
    this.services.send({ type: "edit-reset" });
    const { life } = this;
    const { error } = await this.writeAll(files);
    if (life !== this.life) return;
    if (!error) {
      // Not `from` and `to`: a lost element can have replaced the lists.
      const others = (steps: Step[]) => steps.filter((item) => item !== step);
      this.past = others(this.past);
      this.future = others(this.future);
      (direction === "undo" ? this.future : this.past).push(step);
    }
    this.set({ saving: false, error });
    this.filesChanged();
    if (hasChanges(this.state.changes)) this.showChanges();
  }
}
