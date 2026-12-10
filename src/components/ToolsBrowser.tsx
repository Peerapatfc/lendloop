"use client";

import { useState } from "react";
import {
  AuthLoading,
  Unauthenticated,
  useMutation,
  useQuery,
} from "convex/react";
import { Authed } from "@/components/UserReady";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { errorMessage, todayIso } from "@/lib/format";

function CategoryFilter({
  categories,
  value,
  onChange,
}: {
  categories: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      Category
      <select
        className="rounded border px-2 py-1"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">All</option>
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </label>
  );
}

function PublicList() {
  const tools = useQuery(api.tools.listPublic, {});
  const [category, setCategory] = useState("");
  if (tools === undefined) return <p className="text-sm">Loading...</p>;
  const categories = [...new Set(tools.map((t) => t.category))].sort();
  const shown = tools.filter((t) => !category || t.category === category);
  return (
    <section className="flex flex-col gap-4">
      <CategoryFilter
        categories={categories}
        value={category}
        onChange={setCategory}
      />
      <p className="text-sm text-gray-600">
        Sign in to see details and borrow.
      </p>
      {shown.length === 0 && <p>No tools listed yet.</p>}
      <ul className="flex flex-col gap-2">
        {shown.map((t, i) => (
          <li key={i} className="rounded border p-3">
            <span className="font-medium">{t.name}</span>
            <span className="ml-2 text-sm text-gray-600">{t.category}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RequestForm({ toolId }: { toolId: Id<"tools"> }) {
  const request = useMutation(api.loans.request);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await request({ toolId, startDate: start, endDate: end });
      setMsg({ ok: true, text: "Request sent. Track it under Requests." });
      setStart("");
      setEnd("");
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-2 flex flex-wrap items-end gap-2 text-sm"
    >
      <label className="flex flex-col">
        From
        <input
          type="date"
          required
          min={todayIso()}
          value={start}
          onChange={(e) => setStart(e.target.value)}
          className="rounded border px-2 py-1"
        />
      </label>
      <label className="flex flex-col">
        To
        <input
          type="date"
          required
          min={start || todayIso()}
          value={end}
          onChange={(e) => setEnd(e.target.value)}
          className="rounded border px-2 py-1"
        />
      </label>
      <button
        disabled={busy}
        className="rounded bg-black px-3 py-1 text-white disabled:opacity-50"
      >
        Request to borrow
      </button>
      {msg && (
        <span
          className={msg.ok ? "text-green-700" : "text-red-700"}
          role="status"
        >
          {msg.text}
        </span>
      )}
    </form>
  );
}

function MemberList() {
  const tools = useQuery(api.tools.listAll, {});
  const [category, setCategory] = useState("");
  if (tools === undefined) return <p className="text-sm">Loading...</p>;
  const categories = [...new Set(tools.map((t) => t.category))].sort();
  const shown = tools.filter((t) => !category || t.category === category);
  return (
    <section className="flex flex-col gap-4">
      <CategoryFilter
        categories={categories}
        value={category}
        onChange={setCategory}
      />
      {shown.length === 0 && <p>No tools listed yet.</p>}
      <ul className="flex flex-col gap-3">
        {shown.map((t) => (
          <li key={t._id} className="rounded border p-3">
            <div className="flex items-baseline justify-between">
              <span className="font-medium">{t.name}</span>
              <span className="text-sm text-gray-600">{t.category}</span>
            </div>
            <p className="text-sm">{t.description}</p>
            <p className="text-xs text-gray-600">
              Condition: {t.condition} · Owner: {t.ownerName}
              {t.ownerTrusted && (
                <span className="ml-2 rounded bg-green-100 px-1.5 py-0.5 text-green-800">
                  Trusted Lender
                </span>
              )}
            </p>
            {!t.isMine && <RequestForm toolId={t._id} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ToolsBrowser() {
  return (
    <>
      <AuthLoading>
        <p className="text-sm">Loading...</p>
      </AuthLoading>
      <Unauthenticated>
        <PublicList />
      </Unauthenticated>
      <Authed>
        <MemberList />
      </Authed>
    </>
  );
}
