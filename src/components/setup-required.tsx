import { Wordmark } from "@/components/brand/logo";

interface SetupRequiredProps {
  missing: readonly string[];
}

/** Shown instead of the app when required public env vars are absent, so a fresh clone still renders. */
export const SetupRequired = ({ missing }: SetupRequiredProps) => (
  <main className="bg-background flex min-h-dvh items-center px-6 py-16">
    <div className="mx-auto w-full max-w-xl">
      <Wordmark className="text-2xl" />
      <p className="label-micro mt-10">Setup required</p>
      <h1 className="font-display mt-3 text-3xl font-semibold tracking-[-0.02em]">
        Flint needs a few environment variables
      </h1>
      <p className="text-muted-foreground mt-3 text-[15px] leading-relaxed">
        Copy <code className="text-foreground font-mono">.env.example</code> to{" "}
        <code className="text-foreground font-mono">.env.local</code>, fill in
        the values below, then restart the dev server.
      </p>
      <ul className="bg-card mt-8 divide-y rounded-lg border">
        {missing.map((name) => (
          <li
            key={name}
            className="flex items-center justify-between gap-4 px-4 py-3"
          >
            <code className="font-mono text-sm">{name}</code>
            <span className="label-micro text-warning">Missing</span>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground mt-6 text-sm">
        <code className="font-mono">npx convex dev</code> creates the Convex
        deployment; the Clerk key comes from dashboard.clerk.com.
      </p>
    </div>
  </main>
);
