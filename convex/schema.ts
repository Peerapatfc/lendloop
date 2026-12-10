import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const roleValidator = v.union(v.literal("admin"), v.literal("user"));

export const conditionValidator = v.union(
  v.literal("new"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);

export const loanStatusValidator = v.union(
  v.literal("requested"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export const reminderStatusValidator = v.union(
  v.literal("sent"),
  v.literal("failed"),
);

export default defineSchema({
  // Role lives here (server-side), never trusted from the client or the JWT.
  users: defineTable({
    clerkId: v.string(),
    name: v.string(),
    role: roleValidator,
    trustedLender: v.boolean(),
  }).index("by_clerk_id", ["clerkId"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: v.string(),
    condition: conditionValidator,
    description: v.string(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  // Dates are ISO strings (YYYY-MM-DD) so they sort and compare lexically.
  // ownerId is denormalised from the tool to make "incoming requests" an
  // indexed query; it is set server-side and never accepted from the client.
  loans: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    ownerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
  })
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_tool", ["toolId"])
    .index("by_status_and_endDate", ["status", "endDate"]),

  // One row per (loan, day) reminder. idempotencyKey = `${loanId}:${YYYY-MM-DD}`
  // so n8n can retry a write-back without creating duplicates.
  reminders: defineTable({
    loanId: v.id("loans"),
    idempotencyKey: v.string(),
    status: reminderStatusValidator,
    sentAt: v.number(),
  })
    .index("by_idempotency_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),
});
