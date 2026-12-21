"use client";

import { useEffect, useState } from "react";

import type { SectionLink } from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

/**
 * Header links to the page's sections. The section in view sits on a filled
 * rounded step, the same quiet fill that marks active items inside the IDE.
 */
export const SectionNav = ({ links }: { links: SectionLink[] }) => {
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    const sections = links.flatMap(({ id }) => {
      const element = document.getElementById(id);
      return element ? [element] : [];
    });

    // Sections currently in the band; the first in page order is active, so
    // moving from one section to the next never passes through "none".
    const inBand = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (isIntersecting) inBand.add(target.id);
          else inBand.delete(target.id);
        }
        setActiveId(links.find(({ id }) => inBand.has(id))?.id ?? null);
      },
      // A thin band across the middle of the viewport decides the active section.
      { rootMargin: "-45% 0px -50% 0px" },
    );

    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [links]);

  return (
    <nav aria-label="Sections" className="hidden h-full lg:block">
      <ul className="flex h-full items-center gap-0.5">
        {links.map(({ id, label }) => (
          <li key={id} className="flex">
            <a
              href={`#${id}`}
              aria-current={activeId === id ? "location" : undefined}
              className={cn(
                "text-muted-foreground hover:text-foreground focus-visible:outline-ring flex h-8 items-center rounded-md px-3 text-[13px] font-medium transition-colors duration-(--duration-fast) focus-visible:outline-2",
                activeId === id && "bg-muted text-foreground",
              )}
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
};
