import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser, requireAdmin } from "./lib/auth";
import { roleValidator } from "./schema";

/**
 * Call once after sign-in. Creates the users row from the verified Clerk
 * identity (nothing is taken from the client). Never changes role or
 * trustedLender: new users are always plain `user`.
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) throw new ConvexError("UNAUTHENTICATED");

    const name = identity.name ?? identity.email ?? "Neighbour";
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (existing !== null) {
      if (existing.name !== name) await ctx.db.patch(existing._id, { name });
      return existing._id;
    }
    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      name,
      role: "user",
      trustedLender: false,
    });
  },
});

/** The caller's own profile, or null when signed out / not stored yet. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (user === null) return null;
    return {
      _id: user._id,
      name: user.name,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});

/** Admin only: award or remove the Trusted Lender badge. */
export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trustedLender: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (target === null) throw new ConvexError("NOT_FOUND");
    await ctx.db.patch(args.userId, { trustedLender: args.trustedLender });
  },
});

/**
 * Not callable from clients (internal). Bootstrap the first admin from the
 * CLI or dashboard:
 *   npx convex run users:setRole '{"clerkId":"user_...","role":"admin"}'
 */
export const setRole = internalMutation({
  args: { clerkId: v.string(), role: roleValidator },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId))
      .unique();
    if (user === null) throw new ConvexError("NOT_FOUND");
    await ctx.db.patch(user._id, { role: args.role });
  },
});
