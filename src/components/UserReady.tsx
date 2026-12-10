"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useConvexAuth, useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";

const UserReadyContext = createContext(false);

/**
 * Creates the users row (idempotent) right after sign-in and reports when it
 * exists. Queries that call requireUser must wait for this, otherwise a brand
 * new account would hit UNAUTHENTICATED before its row is created.
 */
export function UserReadyProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const [stored, setStored] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    store()
      .then(() => {
        if (!cancelled) setStored(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      setStored(false);
    };
  }, [isAuthenticated, store]);

  return (
    <UserReadyContext.Provider value={isAuthenticated && stored}>
      {children}
    </UserReadyContext.Provider>
  );
}

/** Renders children only for a signed-in user whose profile row exists. */
export function Authed({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useConvexAuth();
  const ready = useContext(UserReadyContext);
  if (!isAuthenticated) return null;
  if (!ready) return <p className="text-sm">Setting up your profile...</p>;
  return <>{children}</>;
}
