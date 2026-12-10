"use client";

import { SignInButton, UserButton } from "@clerk/nextjs";
import {
  AuthLoading,
  Authenticated,
  Unauthenticated,
  useQuery,
} from "convex/react";
import { api } from "../../convex/_generated/api";

function SignedInView() {
  const me = useQuery(api.users.me);

  return (
    <div className="flex items-center gap-3">
      <span className="text-sm">
        {me ? `${me.name} (${me.role})` : "Setting up your profile..."}
      </span>
      <UserButton />
    </div>
  );
}

export default function AuthPanel() {
  return (
    <>
      <AuthLoading>
        <span className="text-sm">Loading...</span>
      </AuthLoading>
      <Unauthenticated>
        <SignInButton mode="modal">
          <button className="rounded bg-black px-4 py-2 text-sm text-white">
            Sign in
          </button>
        </SignInButton>
      </Unauthenticated>
      <Authenticated>
        <SignedInView />
      </Authenticated>
    </>
  );
}
