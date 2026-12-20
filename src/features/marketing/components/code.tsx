import { cn } from "@/lib/utils";

export type TokenTone = "kw" | "str" | "fn";

export interface Token {
  text: string;
  tone?: TokenTone;
}

const TONE_CLASS: Record<TokenTone, string> = {
  kw: "text-muted-foreground",
  str: "text-warning/85",
  fn: "text-foreground font-medium",
};

export const CodeTokens = ({ tokens }: { tokens: Token[] }) =>
  tokens.map((token, index) => (
    <span
      key={index}
      className={token.tone ? TONE_CLASS[token.tone] : undefined}
    >
      {token.text}
    </span>
  ));

interface CodeLineProps extends React.ComponentProps<"div"> {
  /** Line number; omit for a gutter-less line. */
  n?: number;
  /** Diff marker shown before the code. */
  marker?: "+" | "-" | " ";
}

/** One line of a mock editor: gutter number, optional diff marker, code. */
export const CodeLine = ({
  n,
  marker,
  className,
  children,
  ...props
}: CodeLineProps) => (
  <div className={cn("flex", className)} {...props}>
    <span className="text-muted-foreground/50 w-8 shrink-0 pr-3 text-right tabular-nums select-none">
      {n}
    </span>
    {marker ? (
      <span className="w-4 shrink-0 opacity-70 select-none">{marker}</span>
    ) : null}
    <span className="min-w-0 [overflow-wrap:anywhere] whitespace-pre-wrap">
      {children}
    </span>
  </div>
);
