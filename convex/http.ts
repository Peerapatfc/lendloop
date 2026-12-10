import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { verify } from "./lib/hmac";

const http = httpRouter();

/** Reads the raw body and checks the n8n HMAC. Returns the body or a Response. */
async function authenticate(req: Request): Promise<string | Response> {
  const secret = process.env.N8N_SHARED_SECRET;
  if (!secret) return new Response("not configured", { status: 503 });
  const body = await req.text();
  const ok = await verify(
    secret,
    req.headers.get("x-lendloop-timestamp"),
    req.headers.get("x-lendloop-signature"),
    body,
  );
  return ok ? body : new Response("unauthorized", { status: 401 });
}

http.route({
  path: "/n8n/overdue",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const auth = await authenticate(req);
    if (auth instanceof Response) return auth;
    const loans = await ctx.runQuery(internal.n8n.overdueLoans, {});
    return Response.json({ loans });
  }),
});

http.route({
  path: "/n8n/reminders",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const auth = await authenticate(req);
    if (auth instanceof Response) return auth;
    let data: unknown;
    try {
      data = JSON.parse(auth);
    } catch {
      return new Response("bad json", { status: 400 });
    }
    const d = data as {
      loanId?: unknown;
      idempotencyKey?: unknown;
      status?: unknown;
    };
    if (
      typeof d.loanId !== "string" ||
      typeof d.idempotencyKey !== "string" ||
      (d.status !== "sent" && d.status !== "failed")
    ) {
      return new Response("bad request", { status: 400 });
    }
    try {
      const result = await ctx.runMutation(internal.n8n.recordReminder, {
        loanId: d.loanId as never,
        idempotencyKey: d.idempotencyKey,
        status: d.status,
      });
      return Response.json(result);
    } catch {
      return new Response("rejected", { status: 400 });
    }
  }),
});

export default http;
