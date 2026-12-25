"use client";

import {
  AlignCenterIcon,
  AlignJustifyIcon,
  AlignLeftIcon,
  AlignRightIcon,
  ChevronRightIcon,
  CornerLeftUpIcon,
  Redo2Icon,
  SquareMousePointerIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { useEffect, type KeyboardEvent, type ReactNode } from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useReturnFocus } from "@/hooks/use-return-focus";
import { cn } from "@/lib/utils";

import type { VisualEdit } from "../hooks/use-visual-edit";
import type { PageElement } from "../lib/page-element";
import type { Target } from "../lib/plan";
import { hasChanges } from "../lib/session";
import { placesChanged, placesOf, reachOf, refusalsOf } from "../lib/summary";
import type { StyleProperty } from "../lib/types";
import { currentValue, readAlign } from "../lib/values";
import { usePanelStore, type SectionId } from "../store/use-panel-store";
import { BoxField } from "./box-field";
import { ColorField } from "./color-field";
import { LengthField } from "./length-field";

const WEIGHTS = [
  ["100", "Thin"],
  ["200", "Extra light"],
  ["300", "Light"],
  ["400", "Regular"],
  ["500", "Medium"],
  ["600", "Semibold"],
  ["700", "Bold"],
  ["800", "Extra bold"],
  ["900", "Black"],
];

const ALIGNMENTS = [
  { value: "left", label: "Align left", icon: AlignLeftIcon },
  { value: "center", label: "Align centre", icon: AlignCenterIcon },
  { value: "right", label: "Align right", icon: AlignRightIcon },
  { value: "justify", label: "Justify", icon: AlignJustifyIcon },
];

/** A part of the panel that folds. Its fields stay, so nothing typed is lost. */
const Section = ({
  id,
  title,
  changed,
  children,
}: {
  id: SectionId;
  title: string;
  /** It has unsaved changes, which is said while it is folded. */
  changed: boolean;
  children: ReactNode;
}) => {
  const folded = usePanelStore((store) => store.folded.includes(id));
  const setFolded = usePanelStore((store) => store.setFolded);
  return (
    <Collapsible
      asChild
      open={!folded}
      onOpenChange={(open) => setFolded(id, !open)}
    >
      <section aria-label={title} className="px-1 py-1.5">
        <h3>
          <CollapsibleTrigger className="label-micro text-faint-foreground hover:text-foreground focus-visible:outline-ring flex h-7 w-full items-center gap-1 rounded-sm px-1 outline-none focus-visible:outline-2 pointer-coarse:h-10">
            <ChevronRightIcon
              aria-hidden
              className={cn("size-3 shrink-0", !folded && "rotate-90")}
            />
            {title}
            {folded && changed && (
              <span className="text-muted-foreground ml-auto pr-1 font-sans text-[11px] tracking-normal normal-case">
                Changed
              </span>
            )}
          </CollapsibleTrigger>
        </h3>
        <CollapsibleContent
          forceMount
          className="flex flex-col gap-1.5 pt-0.5 pb-1.5 data-[state=closed]:hidden"
        >
          {children}
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
};

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center gap-2 px-2">
    <span className="text-muted-foreground w-18 shrink-0 text-[13px]">
      {label}
    </span>
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);

const Header = ({ edit }: { edit: VisualEdit }) => {
  const { state, session, openSource } = edit;
  const { element, target, saving } = state;
  const place = target && `${target.path}:${target.line}`;
  return (
    <header className="shrink-0 border-b px-1 pb-1.5">
      <div className="flex h-9 items-center gap-0.5 pl-2 pointer-coarse:h-11">
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-medium">
          {element ? (
            <>
              <span className="font-mono text-xs">&lt;{element.tag}&gt;</span>
              {target?.component && (
                <span className="text-muted-foreground font-normal">
                  {" "}
                  in {target.component}
                </span>
              )}
            </>
          ) : (
            "Edit the page"
          )}
        </h2>
        <IconButton
          label="Select the parent"
          shortcut="⌥↑"
          onClick={session.selectParent}
          disabled={!element?.hasParent || saving}
          disabledReason={
            element ? "This is the outermost element" : "Nothing is selected"
          }
        >
          <CornerLeftUpIcon strokeWidth={1.5} />
        </IconButton>
        <IconButton
          label="Undo"
          shortcut="⌘Z"
          onClick={() => void session.undo()}
          disabled={!state.canUndo || saving}
          disabledReason="Nothing to undo"
        >
          <Undo2Icon strokeWidth={1.5} />
        </IconButton>
        <IconButton
          label="Redo"
          shortcut="⇧⌘Z"
          onClick={() => void session.redo()}
          disabled={!state.canRedo || saving}
          disabledReason="Nothing to redo"
        >
          <Redo2Icon strokeWidth={1.5} />
        </IconButton>
        <IconButton
          label="Stop editing"
          shortcut="Esc"
          onClick={session.leave}
          disabled={saving}
        >
          <XIcon strokeWidth={1.5} />
        </IconButton>
      </div>
      {place &&
        (openSource ? (
          <button
            type="button"
            onClick={openSource}
            title={`Open ${place}`}
            className="text-faint-foreground hover:text-foreground focus-visible:outline-ring block max-w-full truncate rounded-sm px-2 text-left font-mono text-[11px] underline-offset-2 outline-none hover:underline focus-visible:outline-2 pointer-coarse:min-h-8"
          >
            {place}
          </button>
        ) : (
          <p
            title={place}
            className="text-faint-foreground truncate px-2 font-mono text-[11px]"
          >
            {place}
          </p>
        ))}
    </header>
  );
};

const AskAgentButton = ({
  edit,
  reason,
  onlyThisOne,
  children = "Ask the agent",
}: {
  edit: VisualEdit;
  reason: string | null;
  onlyThisOne?: boolean;
  children?: ReactNode;
}) =>
  useAiFeatures() ? (
    <Button
      variant="outline"
      size="sm"
      onClick={() => edit.askAgent(reason, onlyThisOne)}
    >
      {children}
    </Button>
  ) : null;

const Fields = ({
  edit,
  element,
}: {
  edit: VisualEdit;
  element: PageElement;
}) => {
  const { state, session, swatches } = edit;
  const { text, changes, saving } = state;
  const { setStyles, endStep } = session;
  const valueOf = (property: StyleProperty) =>
    currentValue(element, changes, property);
  const setOne = (property: StyleProperty, css: string) =>
    setStyles({ [property]: { css } }, property);
  const weight = valueOf("font-weight");
  const changed = (...properties: string[]) =>
    Object.keys(changes.styles).some((name) =>
      properties.some((property) => name.startsWith(property)),
    );
  const color = (property: StyleProperty, label: string) => (
    <ColorField
      label={label}
      value={valueOf(property)}
      token={changes.styles[property]?.token}
      swatches={swatches}
      disabled={saving}
      onChange={(value) => setStyles({ [property]: value }, property)}
      onEnd={endStep}
    />
  );

  return (
    <div className="divide-y">
      <Section id="text" title="Text" changed={changes.text !== undefined}>
        {text && "text" in text ? (
          <div className="px-2">
            <Textarea
              aria-label="Text"
              rows={1}
              disabled={saving}
              value={changes.text ?? text.text}
              onChange={(event) =>
                session.setText(event.target.value.replace(/\s*\n\s*/g, " "))
              }
              onBlur={endStep}
              onKeyDown={(event) => {
                // The page shows the text as one paragraph.
                if (
                  event.key === "Enter" &&
                  !isComposingKey(event.nativeEvent)
                ) {
                  event.preventDefault();
                  endStep();
                }
              }}
              className="max-h-40 min-h-8 px-2 py-1.5 pointer-coarse:min-h-10"
            />
          </div>
        ) : (
          <p className="text-faint-foreground px-2 text-xs leading-5">
            {text?.reason}
          </p>
        )}
      </Section>
      <Section id="type" title="Type" changed={changed("font", "text-align")}>
        <Row label="Size">
          <LengthField
            label="Font size"
            value={valueOf("font-size")}
            limits={{ min: 1 }}
            disabled={saving}
            onChange={(css) => setOne("font-size", css)}
            onEnd={endStep}
          />
        </Row>
        <Row label="Weight">
          <Select
            value={weight}
            disabled={saving}
            onValueChange={(value) => {
              setOne("font-weight", value);
              endStep();
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label="Font weight"
              className="w-full rounded-sm px-2 text-[13px] data-[size=sm]:h-7 pointer-coarse:data-[size=sm]:h-10"
            >
              <SelectValue placeholder={weight} />
            </SelectTrigger>
            <SelectContent position="popper">
              {WEIGHTS.map(([value, name]) => (
                <SelectItem key={value} value={value} className="text-[13px]">
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row label="Align">
          <ToggleGroup
            type="single"
            aria-label="Text alignment"
            disabled={saving}
            value={readAlign(valueOf("text-align"))}
            onValueChange={(value) => {
              if (!value) return;
              setOne("text-align", value);
              endStep();
            }}
            className="bg-muted/40 w-full rounded-sm border"
          >
            {ALIGNMENTS.map(({ value, label, icon: Icon }) => (
              <ToggleGroupItem
                key={value}
                value={value}
                aria-label={label}
                title={label}
                className="text-muted-foreground data-[state=on]:bg-muted data-[state=on]:text-foreground h-6.5 flex-1 px-0 pointer-coarse:h-9.5"
              >
                <Icon strokeWidth={1.5} />
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Row>
      </Section>
      <Section
        id="colour"
        title="Colour"
        changed={changed("color", "background-color", "border-color")}
      >
        {color("color", "Text")}
        {color("background-color", "Background")}
        {element.hasBorder && color("border-color", "Border")}
      </Section>
      <Section
        id="spacing"
        title="Spacing"
        changed={changed("padding", "margin")}
      >
        {(["padding", "margin"] as const).map((box) => (
          <BoxField
            key={box}
            box={box}
            valueOf={valueOf}
            disabled={saving}
            onChange={setStyles}
            onEnd={endStep}
          />
        ))}
      </Section>
      <Section id="corners" title="Corners" changed={changed("border-radius")}>
        <Row label="Radius">
          <LengthField
            label="Corner radius"
            value={valueOf("border-radius")}
            limits={{ min: 0 }}
            disabled={saving}
            onChange={(css) => setOne("border-radius", css)}
            onEnd={endStep}
          />
        </Row>
      </Section>
    </div>
  );
};

/** What a save will do, before it does it. */
const Outcome = ({
  edit,
  element,
  target,
}: {
  edit: VisualEdit;
  element: PageElement;
  target: Target;
}) => {
  const { plan, changes, error, note } = edit.state;
  const changed = hasChanges(changes);
  const reach = reachOf(element, target, plan);
  const refusals = plan ? refusalsOf(plan) : [];
  const places = plan ? placesOf(plan) : [];
  return (
    <div className="flex flex-col gap-2 text-xs leading-5 empty:hidden">
      {places.length > 0 && (
        <ul className="text-muted-foreground flex flex-col">
          {places.map(({ place, detail }) => (
            <li key={place} className="min-w-0 break-words">
              {place}
              {detail && (
                <>
                  {": "}
                  <code className="text-foreground font-mono text-[11px]">
                    {detail}
                  </code>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {plan?.notes.map((text) => (
        <p key={text} className="text-muted-foreground">
          {text}
        </p>
      ))}
      {reach && (
        <div className="flex flex-col items-start gap-1.5">
          <p>{reach}</p>
          {changed && (
            <AskAgentButton edit={edit} reason={null} onlyThisOne>
              Ask the agent to change only this one
            </AskAgentButton>
          )}
        </div>
      )}
      {refusals.map(({ what, reason }) => (
        <div key={reason} className="flex flex-col items-start gap-1.5">
          <p>
            Can&apos;t change the {what} here. {reason}
          </p>
          <AskAgentButton edit={edit} reason={reason} />
        </div>
      ))}
      {error && refusals.length === 0 && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {note && <p className="text-muted-foreground">{note}</p>}
    </div>
  );
};

const Footer = ({
  edit,
  element,
  target,
}: {
  edit: VisualEdit;
  element: PageElement;
  target: Target;
}) => {
  const { state, session } = edit;
  const { changes, plan, planning, saving, waiting } = state;
  const changed = hasChanges(changes);
  const places = placesChanged(element, target, plan);
  const nothingToSave = plan !== null && plan.changes.length === 0;
  return (
    <footer className="flex max-h-[45%] shrink-0 flex-col gap-2 overflow-y-auto has-[p,li,button]:border-t has-[p,li,button]:p-3">
      <div aria-live="polite" className="contents">
        <Outcome edit={edit} element={element} target={target} />
        {waiting && (
          <p className="text-xs leading-5">
            This element has unsaved changes. Save them first?
          </p>
        )}
      </div>
      {changed && (
        <div className="flex flex-wrap justify-end gap-2">
          {waiting && (
            <Button
              variant="ghost"
              size="sm"
              onClick={session.keepEditing}
              disabled={saving}
            >
              Keep editing
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={session.discard}
            disabled={saving}
          >
            Discard
          </Button>
          <Button
            size="sm"
            onClick={() => void session.save()}
            disabled={saving || planning || nothingToSave}
          >
            {saving && <Spinner className="size-3" />}
            {saving
              ? "Saving…"
              : places > 1
                ? `Save in ${places} places`
                : "Save"}
          </Button>
        </div>
      )}
    </footer>
  );
};

/** Changes the element selected in the page. Beside it, or below on a phone. */
export const VisualEditPanel = ({
  edit,
  below,
  size,
  handle,
}: {
  edit: VisualEdit;
  /** Under the page, for a narrow pane. */
  below: boolean;
  /** Its height below the page, or its width beside it, in pixels. */
  size: number;
  /** The edge that resizes it. */
  handle?: ReactNode;
}) => {
  const { state, session } = edit;
  const { element, target, blocked, locating, note } = state;
  const ref = useReturnFocus<HTMLElement>("[data-visual-edit-toggle]");
  // On opening, and when what had focus went away or was turned off, so the
  // keyboard shortcuts keep working.
  useEffect(() => {
    const active = document.activeElement;
    const lost =
      !active ||
      active === document.body ||
      active.matches(":disabled, [data-visual-edit-toggle]");
    if (lost) ref.current?.focus({ preventScroll: true });
  }, [ref, state]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || isComposingKey(event.nativeEvent)) return;
    const key = event.key.toLowerCase();
    const mod = event.metaKey || event.ctrlKey;
    const action =
      key === "escape"
        ? "leave"
        : mod && key === "z"
          ? event.shiftKey
            ? "redo"
            : "undo"
          : mod && key === "y"
            ? "redo"
            : mod && key === "s"
              ? "save"
              : event.altKey && key === "arrowup"
                ? "parent"
                : null;
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    if (action === "leave" && state.waiting) session.keepEditing();
    else session.run(action);
  };

  return (
    <aside
      ref={ref}
      tabIndex={-1}
      aria-label="Edit the page"
      data-own-save=""
      onKeyDown={onKeyDown}
      className={cn(
        "bg-sidebar relative flex min-h-0 shrink-0 flex-col outline-none",
        below
          ? "rounded-t-lg border-t pb-[env(safe-area-inset-bottom)]"
          : "border-l",
      )}
      style={below ? { height: size } : { width: size }}
    >
      {handle}
      <Header edit={edit} />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {!element ? (
          <EmptyState icon={SquareMousePointerIcon}>
            {state.error ??
              note ??
              "Select an element in the page to change it."}
          </EmptyState>
        ) : locating ? (
          <EmptyState media={<Spinner />}>Finding its code…</EmptyState>
        ) : target ? (
          // Fields start over with another element.
          <Fields
            key={`${target.path}:${element.selector}`}
            edit={edit}
            element={element}
          />
        ) : (
          <EmptyState
            title="Can't edit this here"
            action={<AskAgentButton edit={edit} reason={blocked} />}
          >
            {blocked}
          </EmptyState>
        )}
      </div>
      {element && target && !locating && (
        <Footer edit={edit} element={element} target={target} />
      )}
    </aside>
  );
};
