/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob([
  "./**/*.ts",
  "./**/*.js",
  "!./**/*.test.ts",
  "!./**/*.d.ts",
]);

function setup() {
  const t = convexTest(schema, modules);
  const asAlice = t.withIdentity({ subject: "user_alice", name: "Alice" });
  const asBob = t.withIdentity({ subject: "user_bob", name: "Bob" });
  const asAdmin = t.withIdentity({ subject: "user_admin", name: "Admin" });
  return { t, asAlice, asBob, asAdmin };
}

async function seedUsers(t: ReturnType<typeof setup>["t"]) {
  return await t.run(async (ctx) => {
    const base = { trustedLender: false };
    const alice = await ctx.db.insert("users", {
      ...base,
      clerkId: "user_alice",
      name: "Alice",
      role: "user",
    });
    const bob = await ctx.db.insert("users", {
      ...base,
      clerkId: "user_bob",
      name: "Bob",
      role: "user",
    });
    const admin = await ctx.db.insert("users", {
      ...base,
      clerkId: "user_admin",
      name: "Admin",
      role: "admin",
    });
    return { alice, bob, admin };
  });
}

/** Asserts a ConvexError with the given code (checks data, falls back to message). */
async function expectCode(promise: Promise<unknown>, code: string) {
  let caught: unknown;
  try {
    await promise;
  } catch (e) {
    caught = e;
  }
  expect(caught, `expected ${code} but the call succeeded`).toBeDefined();
  const err = caught as { data?: unknown; message?: string };
  const matches = err.data === code || (err.message ?? "").includes(code);
  expect(
    matches,
    `expected ${code}, got ${String(err.data ?? err.message)}`,
  ).toBe(true);
}

function daysFromNow(n: number): string {
  return new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
}

const drill = {
  name: "Cordless drill",
  category: "Power tools",
  condition: "good" as const,
  description: "18V, two batteries",
};

describe("tools: access control", () => {
  test("signed-out users cannot create tools", async () => {
    const { t } = setup();
    await expectCode(t.mutation(api.tools.create, drill), "UNAUTHENTICATED");
  });

  test("a user with no users row cannot create tools", async () => {
    const { asAlice } = setup();
    await expectCode(
      asAlice.mutation(api.tools.create, drill),
      "UNAUTHENTICATED",
    );
  });

  test("owner is always the caller, never client-supplied", async () => {
    const { t, asAlice } = setup();
    const ids = await seedUsers(t);
    const toolId = await asAlice.mutation(api.tools.create, drill);
    const tool = await t.run((ctx) => ctx.db.get(toolId));
    expect(tool?.ownerId).toBe(ids.alice);
  });

  test("a user cannot update someone else's tool", async () => {
    const { t, asAlice, asBob } = setup();
    await seedUsers(t);
    const toolId = await asAlice.mutation(api.tools.create, drill);
    await expectCode(
      asBob.mutation(api.tools.update, { toolId, name: "Hijacked" }),
      "FORBIDDEN",
    );
    const tool = await t.run((ctx) => ctx.db.get(toolId));
    expect(tool?.name).toBe(drill.name);
  });

  test("a user cannot delete someone else's tool", async () => {
    const { t, asAlice, asBob } = setup();
    await seedUsers(t);
    const toolId = await asAlice.mutation(api.tools.create, drill);
    await expectCode(asBob.mutation(api.tools.remove, { toolId }), "FORBIDDEN");
    expect(await t.run((ctx) => ctx.db.get(toolId))).not.toBeNull();
  });

  test("an admin can delete any tool but cannot edit it", async () => {
    const { t, asAlice, asAdmin } = setup();
    await seedUsers(t);
    const toolId = await asAlice.mutation(api.tools.create, drill);
    await expectCode(
      asAdmin.mutation(api.tools.update, { toolId, name: "Admin edit" }),
      "FORBIDDEN",
    );
    await asAdmin.mutation(api.tools.remove, { toolId });
    expect(await t.run((ctx) => ctx.db.get(toolId))).toBeNull();
  });

  test("a tool with an active loan cannot be deleted", async () => {
    const { t, asAlice, asBob } = setup();
    await seedUsers(t);
    const toolId = await asAlice.mutation(api.tools.create, drill);
    await asBob.mutation(api.loans.request, {
      toolId,
      startDate: daysFromNow(1),
      endDate: daysFromNow(3),
    });
    await expectCode(
      asAlice.mutation(api.tools.remove, { toolId }),
      "TOOL_HAS_ACTIVE_LOANS",
    );
  });
});

describe("tools: public listing minimises data", () => {
  test("signed-out callers see only name and category", async () => {
    const { t, asAlice } = setup();
    await seedUsers(t);
    await asAlice.mutation(api.tools.create, drill);
    const rows = await t.query(api.tools.listPublic, {});
    expect(rows).toEqual([{ name: drill.name, category: drill.category }]);
    expect(Object.keys(rows[0]).sort()).toEqual(["category", "name"]);
  });

  test("signed-out callers cannot use the detailed listing", async () => {
    const { t } = setup();
    await expectCode(t.query(api.tools.listAll, {}), "UNAUTHENTICATED");
  });
});

describe("loans: access control", () => {
  async function withTool() {
    const s = setup();
    const ids = await seedUsers(s.t);
    const toolId = await s.asAlice.mutation(api.tools.create, drill);
    return { ...s, ids, toolId };
  }

  test("you cannot borrow your own tool", async () => {
    const { asAlice, toolId } = await withTool();
    await expectCode(
      asAlice.mutation(api.loans.request, {
        toolId,
        startDate: daysFromNow(1),
        endDate: daysFromNow(2),
      }),
      "CANNOT_BORROW_OWN_TOOL",
    );
  });

  test("loan owner and borrower are set server-side", async () => {
    const { t, asBob, ids, toolId } = await withTool();
    const loanId = await asBob.mutation(api.loans.request, {
      toolId,
      startDate: daysFromNow(1),
      endDate: daysFromNow(2),
    });
    const loan = await t.run((ctx) => ctx.db.get(loanId));
    expect(loan?.borrowerId).toBe(ids.bob);
    expect(loan?.ownerId).toBe(ids.alice);
    expect(loan?.status).toBe("requested");
  });

  test("the borrower cannot approve their own request", async () => {
    const { asBob, toolId } = await withTool();
    const loanId = await asBob.mutation(api.loans.request, {
      toolId,
      startDate: daysFromNow(1),
      endDate: daysFromNow(2),
    });
    await expectCode(
      asBob.mutation(api.loans.respond, { loanId, approve: true }),
      "FORBIDDEN",
    );
  });

  test("an admin cannot approve a loan for a tool they do not own", async () => {
    const { asBob, asAdmin, toolId } = await withTool();
    const loanId = await asBob.mutation(api.loans.request, {
      toolId,
      startDate: daysFromNow(1),
      endDate: daysFromNow(2),
    });
    await expectCode(
      asAdmin.mutation(api.loans.respond, { loanId, approve: true }),
      "FORBIDDEN",
    );
  });

  test("the owner approves, then the loan can be returned", async () => {
    const { t, asAlice, asBob, toolId } = await withTool();
    const loanId = await asBob.mutation(api.loans.request, {
      toolId,
      startDate: daysFromNow(1),
      endDate: daysFromNow(2),
    });
    await asAlice.mutation(api.loans.respond, { loanId, approve: true });
    await expectCode(
      asBob.mutation(api.loans.markReturned, { loanId }),
      "FORBIDDEN",
    );
    await asAlice.mutation(api.loans.markReturned, { loanId });
    const loan = await t.run((ctx) => ctx.db.get(loanId));
    expect(loan?.status).toBe("returned");
  });

  test("every loan transition queues exactly one n8n event", async () => {
    const { t, asAlice, asBob, toolId } = await withTool();
    const events = async () =>
      (
        await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())
      ).map((f) => (f.args[0] as { event: string }).event);
    const mk = (a: number) =>
      asBob.mutation(api.loans.request, {
        toolId,
        startDate: daysFromNow(a),
        endDate: daysFromNow(a + 1),
      });
    const l1 = await mk(1);
    await asAlice.mutation(api.loans.respond, { loanId: l1, approve: true });
    await asAlice.mutation(api.loans.markReturned, { loanId: l1 });
    const l2 = await mk(5);
    await asAlice.mutation(api.loans.respond, { loanId: l2, approve: false });
    const l3 = await mk(9);
    await asBob.mutation(api.loans.cancel, { loanId: l3 });
    expect((await events()).sort()).toEqual([
      "loan.approved",
      "loan.cancelled",
      "loan.declined",
      "loan.requested",
      "loan.requested",
      "loan.requested",
      "loan.returned",
    ]);
  });

  test("a decided request cannot be decided again", async () => {
    const { asAlice, asBob, toolId } = await withTool();
    const loanId = await asBob.mutation(api.loans.request, {
      toolId,
      startDate: daysFromNow(1),
      endDate: daysFromNow(2),
    });
    await asAlice.mutation(api.loans.respond, { loanId, approve: false });
    await expectCode(
      asAlice.mutation(api.loans.respond, { loanId, approve: true }),
      "INVALID_STATE",
    );
  });

  test("overlapping dates cannot both be approved", async () => {
    const { t, asAlice, asBob, toolId } = await withTool();
    const carol = await t.run((ctx) =>
      ctx.db.insert("users", {
        clerkId: "user_carol",
        name: "Carol",
        role: "user",
        trustedLender: false,
      }),
    );
    expect(carol).toBeDefined();
    const asCarol = t.withIdentity({ subject: "user_carol", name: "Carol" });
    const first = await asBob.mutation(api.loans.request, {
      toolId,
      startDate: daysFromNow(2),
      endDate: daysFromNow(5),
    });
    const second = await asCarol.mutation(api.loans.request, {
      toolId,
      startDate: daysFromNow(4),
      endDate: daysFromNow(6),
    });
    await asAlice.mutation(api.loans.respond, { loanId: first, approve: true });
    await expectCode(
      asAlice.mutation(api.loans.respond, { loanId: second, approve: true }),
      "DATES_UNAVAILABLE",
    );
    await expectCode(
      asCarol.mutation(api.loans.request, {
        toolId,
        startDate: daysFromNow(3),
        endDate: daysFromNow(4),
      }),
      "DATES_UNAVAILABLE",
    );
  });

  test("a borrower cannot file the same request twice", async () => {
    const { t, asBob, toolId } = await withTool();
    const dates = {
      toolId,
      startDate: daysFromNow(1),
      endDate: daysFromNow(2),
    };
    await asBob.mutation(api.loans.request, dates);
    await expectCode(
      asBob.mutation(api.loans.request, dates),
      "ALREADY_REQUESTED",
    );
    // overlapping (not identical) dates are also blocked
    await expectCode(
      asBob.mutation(api.loans.request, {
        toolId,
        startDate: daysFromNow(2),
        endDate: daysFromNow(4),
      }),
      "ALREADY_REQUESTED",
    );
    const loans = await t.run((ctx) => ctx.db.query("loans").collect());
    expect(loans).toHaveLength(1);
  });

  test("after cancelling, the borrower can request again", async () => {
    const { asBob, toolId } = await withTool();
    const dates = {
      toolId,
      startDate: daysFromNow(1),
      endDate: daysFromNow(2),
    };
    const loanId = await asBob.mutation(api.loans.request, dates);
    await asBob.mutation(api.loans.cancel, { loanId });
    await asBob.mutation(api.loans.request, dates);
  });

  test("invalid and past dates are rejected", async () => {
    const { asBob, toolId } = await withTool();
    await expectCode(
      asBob.mutation(api.loans.request, {
        toolId,
        startDate: "2026-02-31",
        endDate: "2026-03-01",
      }),
      "INVALID_DATE",
    );
    await expectCode(
      asBob.mutation(api.loans.request, {
        toolId,
        startDate: daysFromNow(5),
        endDate: daysFromNow(2),
      }),
      "INVALID_RANGE",
    );
    await expectCode(
      asBob.mutation(api.loans.request, {
        toolId,
        startDate: daysFromNow(-3),
        endDate: daysFromNow(2),
      }),
      "START_IN_PAST",
    );
  });

  test("incoming and mine lists are scoped to the caller", async () => {
    const { asAlice, asBob, toolId } = await withTool();
    await asBob.mutation(api.loans.request, {
      toolId,
      startDate: daysFromNow(1),
      endDate: daysFromNow(2),
    });
    expect(await asAlice.query(api.loans.listIncoming, {})).toHaveLength(1);
    expect(await asBob.query(api.loans.listIncoming, {})).toHaveLength(0);
    expect(await asBob.query(api.loans.listMine, {})).toHaveLength(1);
    expect(await asAlice.query(api.loans.listMine, {})).toHaveLength(0);
  });
});

describe("users: roles", () => {
  test("store creates a plain user and never elevates", async () => {
    const { t, asAlice } = setup();
    await asAlice.mutation(api.users.store, {});
    await asAlice.mutation(api.users.store, {}); // idempotent
    const rows = await t.run((ctx) => ctx.db.query("users").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe("user");
    expect(rows[0].trustedLender).toBe(false);
  });

  test("only an admin can award Trusted Lender", async () => {
    const { t, asAlice, asAdmin } = setup();
    const ids = await seedUsers(t);
    await expectCode(
      asAlice.mutation(api.users.setTrustedLender, {
        userId: ids.alice,
        trustedLender: true,
      }),
      "FORBIDDEN",
    );
    await asAdmin.mutation(api.users.setTrustedLender, {
      userId: ids.alice,
      trustedLender: true,
    });
    const alice = await t.run((ctx) => ctx.db.get(ids.alice as Id<"users">));
    expect(alice?.trustedLender).toBe(true);
  });

  test("setRole is internal: not callable as a public function", async () => {
    const { t } = setup();
    const ids = await seedUsers(t);
    await t.mutation(internal.users.setRole, {
      clerkId: "user_bob",
      role: "admin",
    });
    const bob = await t.run((ctx) => ctx.db.get(ids.bob as Id<"users">));
    expect(bob?.role).toBe("admin");
    // The public `api` must not expose it (compile-time check):
    // @ts-expect-error setRole is internal, so it is absent from `api`
    void api.users.setRole;
  });
});
