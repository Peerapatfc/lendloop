"use client";

import { useState } from "react";
import { Unauthenticated, useMutation, useQuery } from "convex/react";
import { Authed } from "@/components/UserReady";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { errorMessage } from "@/lib/format";

const CONDITIONS = ["new", "good", "fair", "worn"] as const;
type Condition = (typeof CONDITIONS)[number];

function AddToolForm() {
  const create = useMutation(api.tools.create);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [condition, setCondition] = useState<Condition>("good");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await create({ name, category, condition, description });
      setName("");
      setCategory("");
      setDescription("");
      setCondition("good");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded border p-4">
      <h2 className="font-medium">Add a tool</h2>
      <input
        required
        maxLength={80}
        placeholder="Name (e.g. Cordless drill)"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="rounded border px-2 py-1"
      />
      <input
        required
        maxLength={40}
        placeholder="Category (e.g. Power tools)"
        value={category}
        onChange={(e) => setCategory(e.target.value)}
        className="rounded border px-2 py-1"
      />
      <select
        value={condition}
        onChange={(e) => setCondition(e.target.value as Condition)}
        className="rounded border px-2 py-1"
      >
        {CONDITIONS.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <textarea
        required
        maxLength={1000}
        placeholder="Description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        className="rounded border px-2 py-1"
      />
      <button
        disabled={busy}
        className="self-start rounded bg-black px-3 py-1 text-white disabled:opacity-50"
      >
        Add tool
      </button>
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function MyToolRow({
  toolId,
  name,
  category,
  condition,
  description,
}: {
  toolId: Id<"tools">;
  name: string;
  category: string;
  condition: Condition;
  description: string;
}) {
  const remove = useMutation(api.tools.remove);
  const [error, setError] = useState<string | null>(null);

  async function onDelete() {
    if (!window.confirm(`Delete "${name}"?`)) return;
    setError(null);
    try {
      await remove({ toolId });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <li className="rounded border p-3">
      <div className="flex items-baseline justify-between">
        <span className="font-medium">{name}</span>
        <span className="text-sm text-gray-600">{category}</span>
      </div>
      <p className="text-sm">{description}</p>
      <p className="text-xs text-gray-600">Condition: {condition}</p>
      <button
        onClick={onDelete}
        className="mt-2 text-sm text-red-700 underline"
      >
        Delete
      </button>
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

function MyTools() {
  const tools = useQuery(api.tools.listMine);
  return (
    <div className="flex flex-col gap-6">
      <AddToolForm />
      <section className="flex flex-col gap-3">
        <h2 className="font-medium">My listings</h2>
        {tools === undefined && <p className="text-sm">Loading...</p>}
        {tools?.length === 0 && <p>You have not listed any tools yet.</p>}
        <ul className="flex flex-col gap-3">
          {tools?.map((t) => (
            <MyToolRow
              key={t._id}
              toolId={t._id}
              name={t.name}
              category={t.category}
              condition={t.condition}
              description={t.description}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

export default function MyToolsPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-8">
      <Authed>
        <MyTools />
      </Authed>
      <Unauthenticated>
        <p>Please sign in to manage your tools.</p>
      </Unauthenticated>
    </main>
  );
}
