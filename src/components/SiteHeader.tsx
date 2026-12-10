"use client";

import Link from "next/link";
import { Authenticated } from "convex/react";
import AuthPanel from "@/components/AuthPanel";

export default function SiteHeader() {
  return (
    <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 p-8 pb-0">
      <div className="flex items-center gap-6">
        <Link href="/" className="text-2xl font-semibold">
          LendLoop
        </Link>
        <Authenticated>
          <nav className="flex gap-4 text-sm">
            <Link href="/my-tools" className="underline">
              My listings
            </Link>
            <Link href="/requests" className="underline">
              Requests
            </Link>
          </nav>
        </Authenticated>
      </div>
      <AuthPanel />
    </header>
  );
}
