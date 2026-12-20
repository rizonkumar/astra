import { LogoMark } from "@/components/brand/logo";

export const AuthLoadingView = () => (
  <div
    role="status"
    aria-label="Loading Flint"
    className="bg-background flex min-h-dvh items-center justify-center"
  >
    <LogoMark className="size-8 animate-pulse" />
  </div>
);
