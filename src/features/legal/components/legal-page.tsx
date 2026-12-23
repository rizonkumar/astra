import Link from "next/link";

import { Wordmark } from "@/components/brand/logo";
import { SiteFooter } from "@/features/marketing/components/site-footer";
import { WRAP } from "@/features/marketing/components/section";
import { PRIVACY_HREF, TERMS_HREF } from "@/lib/routes";
import { cn } from "@/lib/utils";

import { ISSUES_URL, type Operator } from "../lib/operator";

export interface LegalSection {
  id: string;
  title: string;
  body: React.ReactNode;
}

const PAGES = [
  { href: PRIVACY_HREF, label: "Privacy" },
  { href: TERMS_HREF, label: "Terms" },
];

const NAV_LINK =
  "inline-flex min-h-11 items-center rounded-sm text-sm transition-colors duration-(--duration-fast) hover:text-foreground md:min-h-9";

export const TextLink = ({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) => {
  const className =
    "text-foreground underline underline-offset-4 decoration-muted-foreground/50 transition-colors duration-(--duration-fast) hover:decoration-foreground";
  return href.startsWith("/") ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <a href={href} className={className}>
      {children}
    </a>
  );
};

/** How to reach whoever runs this copy of Flint. */
export const Contact = ({ operator }: { operator: Operator }) =>
  operator.email ? (
    <>
      Write to{" "}
      <TextLink href={`mailto:${operator.email}`}>{operator.email}</TextLink>.
    </>
  ) : (
    <>
      Open an issue <TextLink href={ISSUES_URL}>on GitHub</TextLink>. Issues are
      public, so leave personal details out of them.
    </>
  );

/** The privacy policy and the terms: a list of sections and their text. */
export const LegalPage = ({
  href,
  title,
  updated,
  summary,
  sections,
}: {
  href: string;
  title: string;
  /** "22 December 2026" */
  updated: string;
  summary: React.ReactNode;
  sections: LegalSection[];
}) => (
  <div className="dark mk-ground text-foreground min-h-dvh overflow-x-clip">
    <header className="border-foreground/8 border-b">
      <div className={cn(WRAP, "flex h-14 items-center justify-between gap-6")}>
        <Link href="/" aria-label="Flint home" className="rounded-sm">
          <Wordmark className="text-xl" />
        </Link>
        <nav aria-label="Legal" className="flex gap-5">
          {PAGES.map((page) => (
            <Link
              key={page.href}
              href={page.href}
              aria-current={page.href === href ? "page" : undefined}
              className={cn(
                NAV_LINK,
                page.href === href
                  ? "text-foreground"
                  : "text-muted-foreground",
              )}
            >
              {page.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
    <main
      className={cn(
        WRAP,
        "grid gap-12 py-16 md:py-24 lg:grid-cols-12 lg:gap-x-6",
      )}
    >
      <div className="flex flex-col gap-5 lg:col-span-12">
        <p className="label-micro">Last updated {updated}</p>
        <h1 className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-none font-semibold tracking-[-0.04em]">
          {title}
        </h1>
        <p className="text-muted-foreground max-w-[42rem] text-[17px] leading-relaxed text-pretty">
          {summary}
        </p>
      </div>
      <nav
        aria-label="On this page"
        className="hidden self-start lg:sticky lg:top-10 lg:col-span-3 lg:block"
      >
        <ul className="flex flex-col">
          {sections.map(({ id, title: label }) => (
            <li key={id}>
              <a
                href={`#${id}`}
                className={cn(NAV_LINK, "text-muted-foreground")}
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex max-w-[42rem] flex-col gap-12 lg:col-span-8 lg:col-start-5">
        {sections.map(({ id, title: heading, body }) => (
          <section
            key={id}
            id={id}
            aria-labelledby={`${id}-title`}
            className="[&_li]:marker:text-muted-foreground text-muted-foreground [&_strong]:text-foreground flex scroll-mt-10 flex-col gap-4 text-[15px] leading-relaxed [&_strong]:font-medium [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-2.5 [&_ul]:pl-5"
          >
            <h2
              id={`${id}-title`}
              className="font-display text-foreground text-xl font-semibold tracking-[-0.02em]"
            >
              {heading}
            </h2>
            {body}
          </section>
        ))}
      </div>
    </main>
    <SiteFooter />
  </div>
);
