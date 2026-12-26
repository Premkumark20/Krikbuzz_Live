"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Pause, Play, RefreshCw, RotateCcw, ShieldAlert, StepForward } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

interface AdminStatusResponse {
  database: string;
  geminiConfigured: boolean;
  ballCount: number;
  commentaryCount: number;
  match: {
    id: string;
    title: string;
    status: string;
    currentInnings: number;
    lastSeq: number;
  } | null;
  lease: {
    ownerId: string;
    isRunning: boolean;
    expiresAt: string;
  } | null;
  worker: {
    status: string;
    clients?: number;
    simulatorRunning?: boolean;
  };
}

export default function AdminPage() {
  const { user, token, loading: authLoading } = useAuth();
  const [status, setStatus] = useState<AdminStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    if (!user || user.role !== "admin") return;
    setLoading(true);
    try {
      const res = await fetch("/api/admin/status", {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: "include",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Failed to load diagnostics");
      }
      const data = (await res.json()) as AdminStatusResponse;
      setStatus(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load status");
    } finally {
      setLoading(false);
    }
  }, [token, user]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const sendAction = async (action: "step" | "start" | "pause" | "reset" | "next") => {
    setBusyAction(action);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch("/api/matches/demo/simulate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: "include",
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        ball?: { seq: number; runs: number } | null;
      };
      if (!res.ok) {
        throw new Error(data.error || "Action failed");
      }
      setFeedback(
        action === "step" && data.ball
          ? `Simulated ball seq #${data.ball.seq} (${data.ball.runs} runs).`
          : `Simulator action "${action}" completed.`
      );
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulation command failed");
    } finally {
      setBusyAction(null);
    }
  };

  if (authLoading) {
    return <p className="py-8 text-center text-sm text-slate-400">Checking permissions...</p>;
  }

  if (!user || user.role !== "admin") {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-rose-400" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-bold text-white">Admin Access Required</h1>
        <p className="mt-1 text-sm text-slate-300">
          Simulator controls are restricted to authenticated admin accounts.
        </p>
        <Link
          href="/login"
          className="mt-4 inline-block rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
        >
          Log in as Admin
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Admin Simulator Console</h1>
          <p className="text-xs text-slate-400">
            Manage the demo match simulator, inspect lease ownership, and verify worker health.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          {loading ? "Refreshing..." : "Refresh Status"}
        </button>
      </div>

      {/* Controls */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400">
          Simulator Controls (Match: demo)
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-5">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void sendAction("step")}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "step" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <StepForward className="h-4 w-4" aria-hidden="true" />
            )}
            {busyAction === "step" ? "Stepping..." : "Step 1 Ball"}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void sendAction("next")}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2.5 text-sm font-semibold text-sky-300 hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "next" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            {busyAction === "next" ? "Promoting..." : "Start Next Queued"}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void sendAction("start")}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "start" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            {busyAction === "start" ? "Starting..." : "Start Auto"}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void sendAction("pause")}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-sm font-semibold text-amber-300 hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "pause" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Pause className="h-4 w-4" aria-hidden="true" />
            )}
            {busyAction === "pause" ? "Pausing..." : "Pause Auto"}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void sendAction("reset")}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-sm font-semibold text-rose-300 hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "reset" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            )}
            {busyAction === "reset" ? "Resetting..." : "Reset Match"}
          </button>
        </div>

        {feedback && (
          <p role="status" className="mt-3 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs text-emerald-300">
            {feedback}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
            {error}
          </p>
        )}
      </section>

      {/* Diagnostics */}
      {status && (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <div className="text-xs text-slate-400">Database</div>
            <div className="mt-1 text-lg font-bold text-emerald-400">
              {status.database.toUpperCase()}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              Balls: {status.ballCount} · Commentary: {status.commentaryCount}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <div className="text-xs text-slate-400">Realtime Worker</div>
            <div className="mt-1 text-lg font-bold text-white">
              {String(status.worker.status).toUpperCase()}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              WS Clients: {status.worker.clients ?? 0} · Auto:{" "}
              {status.worker.simulatorRunning ? "Running" : "Paused"}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <div className="text-xs text-slate-400">Gemini AI & Match</div>
            <div className="mt-1 text-lg font-bold text-white">
              {status.geminiConfigured ? "AI CONFIGURED" : "FALLBACK MODE"}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              Innings {status.match?.currentInnings ?? 1} · Last Seq #
              {status.match?.lastSeq ?? 0}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
