/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { internal } from "./_generated/api";
import { sign, verify } from "./lib/hmac";
import { todayUtc } from "./lib/dates";
import schema from "./schema";

const modules = import.meta.glob([
  "./**/*.ts",
  "./**/*.js",
  "!./**/*.test.ts",
  "!./**/*.d.ts",
]);

describe("hmac", () => {
  test("accepts a fresh valid signature", async () => {
    const now = Date.now();
    const sig = await sign("s3cret", String(now), '{"a":1}');
    expect(await verify("s3cret", String(now), sig, '{"a":1}', now)).toBe(true);
  });

  test("rejects tampered body, wrong secret, stale timestamp, missing headers", async () => {
    const now = Date.now();
    const ts = String(now);
    const sig = await sign("s3cret", ts, "body");
    expect(await verify("s3cret", ts, sig, "other", now)).toBe(false);
    expect(await verify("wrong", ts, sig, "body", now)).toBe(false);
    expect(await verify("s3cret", ts, sig, "body", now + 6 * 60 * 1000)).toBe(
      false,
    );
    expect(await verify("s3cret", null, sig, "body", now)).toBe(false);
    expect(await verify("s3cret", ts, null, "body", now)).toBe(false);
  });
});

async function seedLoan(
  t: ReturnType<typeof convexTest>,
  endDate: string,
  status: "approved" | "requested" = "approved",
) {
  return await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", {
      clerkId: "o",
      name: "Olive",
      role: "user",
      trustedLender: false,
    });
    const borrower = await ctx.db.insert("users", {
      clerkId: "b",
      name: "Ben",
      role: "user",
      trustedLender: false,
    });
    const toolId = await ctx.db.insert("tools", {
      ownerId: owner,
      name: "Drill",
      category: "Power tools",
      condition: "good",
      description: "d",
    });
    return await ctx.db.insert("loans", {
      toolId,
      ownerId: owner,
      borrowerId: borrower,
      startDate: "2020-01-01",
      endDate,
      status,
    });
  });
}

describe("n8n write-back", () => {
  test("overdue list holds only approved, past-due loans with minimal fields", async () => {
    const t = convexTest(schema, modules);
    const overdue = await seedLoan(t, "2020-01-02");
    await seedLoan(t, "2999-01-01");
    await seedLoan(t, "2020-01-02", "requested");
    const list = await t.query(internal.n8n.overdueLoans, {});
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]).sort()).toEqual([
      "borrowerName",
      "endDate",
      "loanId",
      "toolName",
    ]);
    expect(list[0].loanId).toBe(overdue);
  });

  test("recording the same key twice creates one row", async () => {
    const t = convexTest(schema, modules);
    const loanId = await seedLoan(t, "2020-01-02");
    const args = {
      loanId,
      idempotencyKey: `${loanId}:${todayUtc()}`,
      status: "sent" as const,
    };
    expect(await t.mutation(internal.n8n.recordReminder, args)).toEqual({
      duplicate: false,
    });
    expect(await t.mutation(internal.n8n.recordReminder, args)).toEqual({
      duplicate: true,
    });
    expect(
      await t.run((ctx) => ctx.db.query("reminders").collect()),
    ).toHaveLength(1);
  });

  test("a retry upgrades failed to sent but never the reverse", async () => {
    const t = convexTest(schema, modules);
    const loanId = await seedLoan(t, "2020-01-02");
    const key = `${loanId}:${todayUtc()}`;
    await t.mutation(internal.n8n.recordReminder, {
      loanId,
      idempotencyKey: key,
      status: "failed",
    });
    await t.mutation(internal.n8n.recordReminder, {
      loanId,
      idempotencyKey: key,
      status: "sent",
    });
    await t.mutation(internal.n8n.recordReminder, {
      loanId,
      idempotencyKey: key,
      status: "failed",
    });
    const rows = await t.run((ctx) => ctx.db.query("reminders").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("sent");
  });

  test("a key for another loan or day is rejected", async () => {
    const t = convexTest(schema, modules);
    const loanId = await seedLoan(t, "2020-01-02");
    await expect(
      t.mutation(internal.n8n.recordReminder, {
        loanId,
        idempotencyKey: `${loanId}:1999-01-01`,
        status: "sent",
      }),
    ).rejects.toThrow();
  });
});
