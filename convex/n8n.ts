import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { todayUtc } from "./lib/dates";
import { sign } from "./lib/hmac";

/**
 * Approved loans whose end date has passed. Data minimisation: only what the
 * reminder needs (no emails, no descriptions). n8n resolves delivery itself.
 */
export const overdueLoans = internalQuery({
  args: {},
  handler: async (ctx) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_and_endDate", (q) =>
        q.eq("status", "approved").lt("endDate", todayUtc()),
      )
      .take(200);
    return await Promise.all(
      loans.map(async (l) => {
        const [tool, borrower] = await Promise.all([
          ctx.db.get(l.toolId),
          ctx.db.get(l.borrowerId),
        ]);
        return {
          loanId: l._id,
          toolName: tool?.name ?? "a tool",
          borrowerName: borrower?.name ?? "Neighbour",
          endDate: l.endDate,
        };
      }),
    );
  },
});

/** Idempotent write-back: one row per idempotencyKey, replays are no-ops. */
export const recordReminder = internalMutation({
  args: {
    loanId: v.id("loans"),
    idempotencyKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
  },
  handler: async (ctx, args) => {
    if (args.idempotencyKey !== `${args.loanId}:${todayUtc()}`) {
      throw new ConvexError("INVALID_KEY");
    }
    const loan = await ctx.db.get(args.loanId);
    if (loan === null || loan.status !== "approved")
      throw new ConvexError("NOT_FOUND");
    const existing = await ctx.db
      .query("reminders")
      .withIndex("by_idempotency_key", (q) =>
        q.eq("idempotencyKey", args.idempotencyKey),
      )
      .unique();
    if (existing !== null) {
      // a retry may upgrade a recorded failure to sent; never the reverse
      if (existing.status === "failed" && args.status === "sent") {
        await ctx.db.patch(existing._id, {
          status: "sent",
          sentAt: Date.now(),
        });
        return { duplicate: false };
      }
      return { duplicate: true };
    }
    await ctx.db.insert("reminders", {
      loanId: args.loanId,
      idempotencyKey: args.idempotencyKey,
      status: args.status,
      sentAt: Date.now(),
    });
    return { duplicate: false };
  },
});

export const eventPayload = internalQuery({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) return null;
    const [tool, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.borrowerId),
    ]);
    return {
      event: "loan.approved",
      loanId: loan._id,
      toolName: tool?.name ?? "a tool",
      borrowerName: borrower?.name ?? "Neighbour",
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

/** Convex -> n8n: signed event. No-ops when n8n is not configured. */
export const notifyApproved = internalAction({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.N8N_SHARED_SECRET;
    if (!url || !secret) return;
    const payload = await ctx.runQuery(internal.n8n.eventPayload, {
      loanId: args.loanId,
    });
    if (payload === null) return;
    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-lendloop-timestamp": timestamp,
        "x-lendloop-signature": await sign(secret, timestamp, body),
      },
      body,
    });
    if (!res.ok) console.error("n8n webhook failed", res.status);
  },
});
