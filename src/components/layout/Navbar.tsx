"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Loader2, LogOut, Radio, Shield, Trophy, UserCheck } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

export function Navbar() {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  const navLinkClass = (href: string) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
      pathname === href
        ? "bg-emerald-500/15 text-emerald-400"
        : "text-slate-300 hover:bg-slate-800 hover:text-white"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="flex items-center gap-2 text-lg font-bold tracking-tight text-white"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500 text-slate-950">
              <Radio className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>
              Krikbuzz <span className="text-emerald-400">Live</span>
            </span>
          </Link>

          <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
            <Link href="/" className={navLinkClass("/")}>
              Matches
            </Link>
            <Link href="/matches/demo" className={navLinkClass("/matches/demo")}>
              Live Centre
            </Link>
            <Link href="/leaderboard" className={navLinkClass("/leaderboard")}>
              <Trophy className="h-4 w-4" aria-hidden="true" />
              Leaderboard
            </Link>
            {user?.role === "admin" && (
              <Link href="/admin" className={navLinkClass("/admin")}>
                <Shield className="h-4 w-4" aria-hidden="true" />
                Admin
              </Link>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {user ? (
            <>
              <span className="hidden items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs font-medium text-slate-200 sm:inline-flex">
                <UserCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                {user.name}
                {user.role === "admin" && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                    Admin
                  </span>
                )}
              </span>
              <button
                type="button"
                disabled={signingOut}
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 disabled:opacity-60"
              >
                {signingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{signingOut ? "Signing out..." : "Sign out"}</span>
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-slate-800"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                Sign up
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Mobile quick navigation bar */}
      <nav
        aria-label="Mobile navigation"
        className="flex items-center justify-around border-t border-slate-800/80 px-2 py-1.5 md:hidden"
      >
        <Link href="/" className={navLinkClass("/")}>
          Matches
        </Link>
        <Link href="/matches/demo" className={navLinkClass("/matches/demo")}>
          Live
        </Link>
        <Link href="/leaderboard" className={navLinkClass("/leaderboard")}>
          Ranks
        </Link>
        {user?.role === "admin" && (
          <Link href="/admin" className={navLinkClass("/admin")}>
            Admin
          </Link>
        )}
      </nav>
    </header>
  );
}
