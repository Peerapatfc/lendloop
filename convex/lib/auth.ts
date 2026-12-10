import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;

/** Returns the signed-in user's row, or null if signed out / not yet stored. */
export async function getCurrentUser(ctx: Ctx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .unique();
}

/** Throws unless the caller is signed in and has a users row. */
export async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (user === null) throw new ConvexError("UNAUTHENTICATED");
  return user;
}

/** Throws unless the caller is an admin (role read from the database). */
export async function requireAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new ConvexError("FORBIDDEN");
  return user;
}

/**
 * Throws unless the caller owns the tool. Admins are NOT implicitly owners:
 * they get their own explicit admin paths, so ownership checks stay strict.
 */
export async function requireToolOwner(
  ctx: Ctx,
  toolId: Doc<"tools">["_id"],
): Promise<{ user: Doc<"users">; tool: Doc<"tools"> }> {
  const user = await requireUser(ctx);
  const tool = await ctx.db.get(toolId);
  if (tool === null) throw new ConvexError("NOT_FOUND");
  if (tool.ownerId !== user._id) throw new ConvexError("FORBIDDEN");
  return { user, tool };
}
