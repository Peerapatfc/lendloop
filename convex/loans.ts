import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { requireUser } from "./lib/auth";
import { assertValidRange, rangesOverlap } from "./lib/dates";

/** True if another APPROVED loan on this tool overlaps the given dates. */
async function hasApprovedOverlap(
  ctx: MutationCtx,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
  ignoreLoanId?: Id<"loans">,
): Promise<boolean> {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .take(500);
  return loans.some(
    (l) =>
      l._id !== ignoreLoanId &&
      l.status === "approved" &&
      rangesOverlap(l.startDate, l.endDate, startDate, endDate),
  );
}

/** Adds tool name, the other party's name and the latest reminder time. */
async function decorate(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, borrower, owner, lastReminder] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.borrowerId),
    ctx.db.get(loan.ownerId),
    ctx.db
      .query("reminders")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .first(),
  ]);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "(deleted tool)",
    borrowerName: borrower?.name ?? "Unknown",
    ownerName: owner?.name ?? "Unknown",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    // Powers "Reminder sent 2 days ago" in the UI.
    lastReminderAt:
      lastReminder !== null && lastReminder.status === "sent"
        ? lastReminder.sentAt
        : null,
  };
}

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (tool === null) throw new ConvexError("NOT_FOUND");
    if (tool.ownerId === user._id)
      throw new ConvexError("CANNOT_BORROW_OWN_TOOL");
    assertValidRange(args.startDate, args.endDate);
    if (await hasApprovedOverlap(ctx, tool._id, args.startDate, args.endDate)) {
      throw new ConvexError("DATES_UNAVAILABLE");
    }
    // One live request per borrower per tool and date range. Other people's
    // pending requests may still overlap: the owner picks between them.
    const mine = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", tool._id))
      .take(500);
    if (
      mine.some(
        (l) =>
          l.borrowerId === user._id &&
          (l.status === "requested" || l.status === "approved") &&
          rangesOverlap(l.startDate, l.endDate, args.startDate, args.endDate),
      )
    ) {
      throw new ConvexError("ALREADY_REQUESTED");
    }
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      borrowerId: user._id, // the caller
      ownerId: tool.ownerId, // copied from the tool, never from the client
      startDate: args.startDate,
      endDate: args.endDate,
      status: "requested",
    });
    await ctx.scheduler.runAfter(0, internal.n8n.notify, {
      loanId,
      event: "loan.requested",
    });
    return loanId;
  },
});

/** Only the tool's owner can approve or decline, and only a pending request. */
export const respond = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) throw new ConvexError("NOT_FOUND");
    if (loan.ownerId !== user._id) throw new ConvexError("FORBIDDEN");
    if (loan.status !== "requested") throw new ConvexError("INVALID_STATE");
    if (args.approve) {
      if (
        await hasApprovedOverlap(
          ctx,
          loan.toolId,
          loan.startDate,
          loan.endDate,
          loan._id,
        )
      ) {
        throw new ConvexError("DATES_UNAVAILABLE");
      }
    }
    await ctx.db.patch(loan._id, {
      status: args.approve ? "approved" : "declined",
    });
    await ctx.scheduler.runAfter(0, internal.n8n.notify, {
      loanId: loan._id,
      event: args.approve ? "loan.approved" : "loan.declined",
    });
  },
});

/** The borrower can withdraw their own pending request. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) throw new ConvexError("NOT_FOUND");
    if (loan.borrowerId !== user._id) throw new ConvexError("FORBIDDEN");
    if (loan.status !== "requested") throw new ConvexError("INVALID_STATE");
    await ctx.db.patch(loan._id, { status: "cancelled" });
    await ctx.scheduler.runAfter(0, internal.n8n.notify, {
      loanId: loan._id,
      event: "loan.cancelled",
    });
  },
});

/** The owner confirms the tool is back. Only an approved loan can be returned. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) throw new ConvexError("NOT_FOUND");
    if (loan.ownerId !== user._id) throw new ConvexError("FORBIDDEN");
    if (loan.status !== "approved") throw new ConvexError("INVALID_STATE");
    await ctx.db.patch(loan._id, { status: "returned" });
    await ctx.scheduler.runAfter(0, internal.n8n.notify, {
      loanId: loan._id,
      event: "loan.returned",
    });
  },
});

/** Requests I made as a borrower. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => decorate(ctx, l)));
  },
});

/** Requests for tools I own. */
export const listIncoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => decorate(ctx, l)));
  },
});
