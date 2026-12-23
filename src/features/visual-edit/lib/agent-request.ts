import type { PageElement } from "./page-element";
import type { Target } from "./plan";
import { PROPERTY_LABELS, type Changes, type StyleProperty } from "./types";

/** The change in words, e.g. `font size: 20px`. */
export const describeChanges = ({ text, styles }: Changes) => [
  ...(text === undefined ? [] : [`text: "${text}"`]),
  ...Object.entries(styles).map(
    ([name, { css, token }]) =>
      `${PROPERTY_LABELS[name as StyleProperty]}: ${token ? `${token} (${css})` : css}`,
  ),
];

/** What the agent gets when Flint can't make a change itself. */
export const agentRequest = ({
  element,
  target,
  changes,
  reason,
  onlyThisOne,
}: {
  element: PageElement;
  target: Target | null;
  changes: Changes;
  reason: string | null;
  onlyThisOne: boolean;
}) => {
  const { source } = element;
  const place = target
    ? `${target.path}:${target.line}`
    : source.kind === "module"
      ? `${source.file}:${source.line}`
      : null;
  const wanted = describeChanges(changes);
  const lines = [
    wanted.length > 0
      ? `Change this <${element.tag}> on ${element.path}:`
      : `Change this <${element.tag}> on ${element.path}: `,
    ...wanted.map((line) => `- ${line}`),
    onlyThisOne &&
      wanted.length > 0 &&
      "Change only this one, not the other places that share its code.",
    reason && wanted.length > 0 && `Visual editing couldn't do it: ${reason}`,
  ];
  const about = [
    `Element selected in the preview: <${element.tag}> on ${element.path}`,
    place && `Source: ${place}`,
    element.components.length > 0 &&
      `Components, inner to outer: ${element.components.join(" < ")}`,
    `Selector: ${element.selector}`,
    "HTML:",
    element.html,
  ];
  return {
    title: `<${element.tag}>`,
    request: lines.filter(Boolean).join("\n"),
    output: about.filter(Boolean).join("\n"),
  };
};
