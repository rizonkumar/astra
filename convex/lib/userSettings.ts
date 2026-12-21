import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** A user's settings row (one per owner), found by owner id. */
export const findSettings = (ctx: QueryCtx | MutationCtx, ownerId: string) =>
  ctx.db
    .query("userSettings")
    .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
    .unique();

export const getOrCreateSettings = async (
  ctx: MutationCtx,
  ownerId: string,
): Promise<Doc<"userSettings">> => {
  const existing = await findSettings(ctx, ownerId);
  if (existing) return existing;
  const id = await ctx.db.insert("userSettings", {
    ownerId,
    providerKeys: [],
    updatedAt: Date.now(),
  });
  const created = await ctx.db.get(id);
  if (!created) throw new Error("Failed to create settings");
  return created;
};
