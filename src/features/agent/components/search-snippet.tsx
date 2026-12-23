import { Fragment } from "react";

/** A message's words around what matched, the matches emphasised. */
export const SearchSnippetText = ({
  text,
  ranges,
}: {
  text: string;
  ranges: readonly (readonly number[])[];
}) => (
  <>
    {ranges.map(([from, to], index) => (
      <Fragment key={from}>
        {text.slice(index === 0 ? 0 : ranges[index - 1][1], from)}
        <mark className="text-foreground bg-transparent font-semibold">
          {text.slice(from, to)}
        </mark>
      </Fragment>
    ))}
    {text.slice(ranges.at(-1)?.[1] ?? 0)}
  </>
);
