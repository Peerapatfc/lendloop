import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireToolOwner, requireUser } from "./lib/auth";
import { conditionValidator } from "./schema";

const MAX_NAME = 80;
const MAX_CATEGORY = 40;
const MAX_DESCRIPTION = 1000;

function clean(value: string, max: number, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max) {
    throw new ConvexError(`INVALID_${field}`);
  }
  return trimmed;
}

/**
 * Public, no login. Data minimisation: returns ONLY name and category, never
 * the owner, description, condition or ids that identify a person.
 */
export const listPublic = query({
  args: { category: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const category = args.category;
    const rows =
      category === undefined
        ? await ctx.db.query("tools").order("desc").take(100)
        : await ctx.db
            .query("tools")
            .withIndex("by_category", (q) => q.eq("category", category))
            .order("desc")
            .take(100);
    return rows.map((t) => ({ name: t.name, category: t.category }));
  },
});

/** Signed-in users: full details of tools available to borrow. */
export const listAll = query({
  args: { category: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const category = args.category;
    const rows =
      category === undefined
        ? await ctx.db.query("tools").order("desc").take(100)
        : await ctx.db
            .query("tools")
            .withIndex("by_category", (q) => q.eq("category", category))
            .order("desc")
            .take(100);
    return await Promise.all(
      rows.map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          ownerName: owner?.name ?? "Unknown",
          ownerTrusted: owner?.trustedLender ?? false,
          isMine: t.ownerId === user._id,
        };
      }),
    );
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(100);
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: v.string(),
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ownerId: user._id, // always the caller, never client-supplied
      name: clean(args.name, MAX_NAME, "NAME"),
      category: clean(args.category, MAX_CATEGORY, "CATEGORY"),
      condition: args.condition,
      description: clean(args.description, MAX_DESCRIPTION, "DESCRIPTION"),
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.optional(v.string()),
    category: v.optional(v.string()),
    condition: v.optional(conditionValidator),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireToolOwner(ctx, args.toolId);
    const patch: {
      name?: string;
      category?: string;
      condition?: typeof args.condition;
      description?: string;
    } = {};
    if (args.name !== undefined) patch.name = clean(args.name, MAX_NAME, "NAME");
    if (args.category !== undefined) {
      patch.category = clean(args.category, MAX_CATEGORY, "CATEGORY");
    }
    if (args.condition !== undefined) patch.condition = args.condition;
    if (args.description !== undefined) {
      patch.description = clean(args.description, MAX_DESCRIPTION, "DESCRIPTION");
    }
    await ctx.db.patch(args.toolId, patch);
  },
});

/** Owner or admin may delete. Blocked while a loan is pending or active. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (tool === null) throw new ConvexError("NOT_FOUND");
    if (tool.ownerId !== user._id && user.role !== "admin") {
      throw new ConvexError("FORBIDDEN");
    }
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .take(200);
    if (loans.some((l) => l.status === "requested" || l.status === "approved")) {
      throw new ConvexError("TOOL_HAS_ACTIVE_LOANS");
    }
    await ctx.db.delete(args.toolId);
  },
});
