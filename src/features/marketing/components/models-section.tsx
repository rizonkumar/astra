import { FALLBACK_MODEL_REFS } from "@/lib/ai/model-ref";
import {
  PROVIDER_COUNT,
  PROVIDER_ROWS,
  type ProviderAccess,
} from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { Section } from "./section";

const ACCESS_LABEL: Record<ProviderAccess, string> = {
  default: "Default · free tier",
  free: "Your key · free tier",
  key: "Your key",
  local: "Local · no key",
};

export const ModelsSection = () => (
  <Section
    id="models"
    index="02"
    name="Models"
    readout={`${PROVIDER_COUNT} providers · keys encrypted with AES-GCM`}
    title="Free on Gemini, or on the model you already pay for"
    lede="Pick one model for chat and another for autocomplete. Keys you add in settings are encrypted before they reach the database."
  >
    <div className="overflow-hidden rounded-lg border">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">
          Model providers Flint supports, how each is accessed, and example
          models
        </caption>
        <thead className="bg-sidebar">
          <tr className="border-b">
            <th scope="col" className="label-micro h-10 px-4 font-medium">
              Provider
            </th>
            <th scope="col" className="label-micro h-10 px-4 font-medium">
              Access
            </th>
            <th
              scope="col"
              className="label-micro hidden h-10 px-4 font-medium md:table-cell"
            >
              Models
            </th>
            <th
              scope="col"
              className="label-micro hidden h-10 px-4 text-right font-medium sm:table-cell"
            >
              Context
            </th>
          </tr>
        </thead>
        <tbody>
          {PROVIDER_ROWS.map((row) => (
            <tr
              key={row.id}
              className={cn(
                "hover:bg-muted/50 border-b transition-colors duration-(--duration-fast) last:border-b-0",
                row.access === "default" && "bg-muted/40 keel-left",
              )}
            >
              <th scope="row" className="h-12 px-4 font-medium">
                {row.label}
              </th>
              <td
                className={cn(
                  "px-4 font-mono text-[12px]",
                  row.access === "default"
                    ? "text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {ACCESS_LABEL[row.access]}
              </td>
              <td className="text-muted-foreground hidden px-4 py-3 font-mono text-[12px] md:table-cell">
                {row.models.length ? (
                  <>
                    {row.models.join("  ·  ")}
                    {row.moreModels ? <span> +{row.moreModels}</span> : null}
                  </>
                ) : (
                  "any model you pull · needs Flint running on your machine"
                )}
              </td>
              <td className="text-muted-foreground hidden px-4 text-right font-mono text-[12px] tabular-nums sm:table-cell">
                {row.context ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="bg-sidebar text-muted-foreground flex flex-wrap items-center gap-x-6 gap-y-1 border-t px-4 py-2.5 font-mono text-[11px]">
        <span>
          <span className="label-micro mr-2">chat</span>
          {FALLBACK_MODEL_REFS.chat}
        </span>
        <span>
          <span className="label-micro mr-2">autocomplete</span>
          {FALLBACK_MODEL_REFS.completion}
        </span>
        <span className="sm:ml-auto">Settings → Models &amp; keys · ⌘,</span>
      </div>
    </div>
  </Section>
);
