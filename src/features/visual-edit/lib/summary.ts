import type { PageElement } from "./page-element";
import { describeProperties, type Plan, type Target } from "./plan";

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Where a change goes, one line per place: "Tailwind in Hero.tsx: p-6". */
export const placesOf = ({ changes }: Plan) => {
  const places = new Map<string, Set<string>>();
  for (const { place, path, detail } of changes) {
    const file = fileName(path);
    const key = {
      text: `Text in ${file}`,
      tailwind: `Tailwind classes in ${file}`,
      css: `CSS rule in ${file}`,
      inline: `Inline style in ${file}`,
    }[place];
    const details = places.get(key) ?? new Set();
    if (detail && place !== "inline") details.add(detail);
    places.set(key, details);
  }
  return [...places].map(([place, details]) => ({
    place,
    detail: [...details].join(" "),
  }));
};

/** What else changes along with this element; null when nothing does. */
export const reachOf = (
  element: PageElement,
  target: Target,
  plan: Plan | null,
) => {
  const parts: string[] = [];
  if (target.component && target.usages > 1) {
    parts.push(
      `${target.component} is used in ${target.usages} places, and all of them change.`,
    );
  }
  if (target.isLayout) {
    parts.push("This layout shows on every page under it.");
  }
  if (plan?.sharedRule) {
    parts.push(
      `${plan.sharedRule} styles ${plan.onPage} elements on this page, and any other that uses it.`,
    );
  } else if (parts.length === 0 && element.count > 1) {
    parts.push(
      `The same code makes ${element.count} elements on this page, and all of them change.`,
    );
  }
  return parts.length > 0 ? parts.join(" ") : null;
};

/** How many places a save changes, for its button. */
export const placesChanged = (
  element: PageElement,
  target: Target,
  plan: Plan | null,
) => Math.max(target.usages, element.count, plan?.onPage ?? 1);

/** Refusals with the same reason are said once. */
export const refusalsOf = ({ refusals }: Plan) => {
  const reasons = new Map<string, Parameters<typeof describeProperties>[0]>();
  for (const { what, reason } of refusals) {
    reasons.set(reason, [...(reasons.get(reason) ?? []), what]);
  }
  return [...reasons].map(([reason, what]) => ({
    reason,
    what: describeProperties(what),
  }));
};
