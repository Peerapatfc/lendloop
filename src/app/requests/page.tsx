"use client";

import { useState } from "react";
import { Unauthenticated, useMutation, useQuery } from "convex/react";
import { Authed } from "@/components/UserReady";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { errorMessage, timeAgo } from "@/lib/format";

type Loan = {
  _id: Id<"loans">;
  toolName: string;
  borrowerName: string;
  ownerName: string;
  startDate: string;
  endDate: string;
  status: "requested" | "approved" | "declined" | "cancelled" | "returned";
  lastReminderAt: number | null;
};

function StatusBadge({ status }: { status: Loan["status"] }) {
  return (
    <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs capitalize">
      {status}
    </span>
  );
}

function LoanCard({
  loan,
  who,
  actions,
  error,
}: {
  loan: Loan;
  who: string;
  actions?: React.ReactNode;
  error?: string | null;
}) {
  return (
    <li className="rounded border p-3">
      <div className="flex items-baseline justify-between">
        <span className="font-medium">{loan.toolName}</span>
        <StatusBadge status={loan.status} />
      </div>
      <p className="text-sm">
        {loan.startDate} to {loan.endDate} · {who}
      </p>
      {loan.status === "approved" && loan.lastReminderAt !== null && (
        <p className="text-xs text-gray-600">
          Reminder sent {timeAgo(loan.lastReminderAt)}
        </p>
      )}
      {actions && <div className="mt-2 flex gap-3 text-sm">{actions}</div>}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

function MyRequestCard({ loan }: { loan: Loan }) {
  const cancel = useMutation(api.loans.cancel);
  const [error, setError] = useState<string | null>(null);
  async function onCancel() {
    setError(null);
    try {
      await cancel({ loanId: loan._id });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <LoanCard
      loan={loan}
      who={`Owner: ${loan.ownerName}`}
      error={error}
      actions={
        loan.status === "requested" ? (
          <button onClick={onCancel} className="underline">
            Cancel request
          </button>
        ) : undefined
      }
    />
  );
}

function IncomingCard({ loan }: { loan: Loan }) {
  const respond = useMutation(api.loans.respond);
  const markReturned = useMutation(api.loans.markReturned);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  let actions: React.ReactNode;
  if (loan.status === "requested") {
    actions = (
      <>
        <button
          onClick={() =>
            run(() => respond({ loanId: loan._id, approve: true }))
          }
          className="rounded bg-black px-3 py-1 text-white"
        >
          Approve
        </button>
        <button
          onClick={() =>
            run(() => respond({ loanId: loan._id, approve: false }))
          }
          className="underline"
        >
          Decline
        </button>
      </>
    );
  } else if (loan.status === "approved") {
    actions = (
      <button
        onClick={() => run(() => markReturned({ loanId: loan._id }))}
        className="underline"
      >
        Mark as returned
      </button>
    );
  }

  return (
    <LoanCard
      loan={loan}
      who={`Borrower: ${loan.borrowerName}`}
      actions={actions}
      error={error}
    />
  );
}

function Requests() {
  const mine = useQuery(api.loans.listMine);
  const incoming = useQuery(api.loans.listIncoming);
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h2 className="font-medium">Incoming requests</h2>
        {incoming === undefined && <p className="text-sm">Loading...</p>}
        {incoming?.length === 0 && (
          <p>No one has asked to borrow your tools yet.</p>
        )}
        <ul className="flex flex-col gap-3">
          {incoming?.map((l) => (
            <IncomingCard key={l._id} loan={l} />
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="font-medium">My requests</h2>
        {mine === undefined && <p className="text-sm">Loading...</p>}
        {mine?.length === 0 && <p>You have not requested anything yet.</p>}
        <ul className="flex flex-col gap-3">
          {mine?.map((l) => (
            <MyRequestCard key={l._id} loan={l} />
          ))}
        </ul>
      </section>
    </div>
  );
}

export default function RequestsPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-8">
      <Authed>
        <Requests />
      </Authed>
      <Unauthenticated>
        <p>Please sign in to see your requests.</p>
      </Unauthenticated>
    </main>
  );
}
