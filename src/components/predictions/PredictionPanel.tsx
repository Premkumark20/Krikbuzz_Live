"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Loader2, Lock, Target } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useViewportSentinel } from "@/hooks/useViewportSentinel";
import {
  MatchSummaryDTO,
  PREDICTION_BUCKETS,
  PredictionBucket,
  PredictionDTO,
} from "@/types/cricket";

interface PredictionPanelProps {
  match: MatchSummaryDTO;
  lastScoredOverKey: string | null;
  onScored?: () => void;
  onSubmitted?: () => void;
}

export function PredictionPanel({
  match,
  lastScoredOverKey,
  onScored,
  onSubmitted,
}: PredictionPanelProps) {
  const { user, token } = useAuth();
  const nextOpenOver = Math.min(
    match.maxOvers,
    match.activeScoreboard.currentOver + 1
  );

  const [targetOver, setTargetOver] = useState<number>(nextOpenOver);
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>("6-10");
  const [predictions, setPredictions] = useState<PredictionDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(5);
  const predListRef = useRef<HTMLUListElement | null>(null);
  const predSentinelRef = useViewportSentinel({
    enabled: visibleCount < predictions.length,
    onIntersect: () => setVisibleCount((c) => c + 5),
    rootRef: predListRef,
  });

  const existingPredictionForSelected = predictions.find(
    (p) => p.innings === match.currentInnings && p.overNumber === targetOver
  );

  useEffect(() => {
    const predictedOvers = new Set(
      predictions
        .filter((p) => p.innings === match.currentInnings)
        .map((p) => p.overNumber)
    );
    let candidate = Math.max(targetOver, nextOpenOver);
    while (predictedOvers.has(candidate) && candidate < match.maxOvers) {
      candidate += 1;
    }
    if (candidate !== targetOver) {
      setTargetOver(candidate);
    }
  }, [nextOpenOver, predictions, match.currentInnings, match.maxOvers, targetOver]);

  const fetchPredictions = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/matches/${encodeURIComponent(match.id)}/predictions`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          credentials: "include",
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { predictions: PredictionDTO[] };
        setPredictions(data.predictions);
      }
    } catch {
      // Ignore transient offline errors
    } finally {
      setLoading(false);
    }
  }, [match.id, token, user]);

  useEffect(() => {
    void fetchPredictions();
  }, [fetchPredictions, lastScoredOverKey, match.activeScoreboard.currentOver]);

  const onScoredRef = useRef(onScored);
  onScoredRef.current = onScored;

  useEffect(() => {
    if (lastScoredOverKey && onScoredRef.current) {
      onScoredRef.current();
    }
  }, [lastScoredOverKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const res = await fetch(
        `/api/matches/${encodeURIComponent(match.id)}/predictions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: "include",
          body: JSON.stringify({
            innings: match.currentInnings,
            over: targetOver,
            bucket: selectedBucket,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        prediction?: PredictionDTO;
      };
      if (!res.ok) {
        throw new Error(data.error || "Could not submit prediction");
      }
      setSuccess(
        `Locked in "${selectedBucket}" runs for Innings ${match.currentInnings}, Over ${targetOver}!`
      );
      await fetchPredictions();
      if (onSubmitted) {
        onSubmitted();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Prediction failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Over run predictions"
      className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-base font-bold text-white">Over Run Predictor</h2>
        </div>
        <span className="text-xs text-slate-400">Exact: +10 · Adjacent: +3</span>
      </div>

      {!user ? (
        <div className="mt-3 flex flex-col items-start gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-300">
          <p className="text-xs leading-relaxed text-slate-300">
            Predict runs in upcoming overs and climb the live fan leaderboard.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/login"
              className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
            >
              Sign up
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="predict-over" className="text-xs font-medium text-slate-300">
              Target Over (Innings {match.currentInnings}):
            </label>
            <select
              id="predict-over"
              value={targetOver}
              onChange={(e) => setTargetOver(Number(e.target.value))}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
            >
              {Array.from(
                { length: Math.max(0, match.maxOvers - nextOpenOver + 1) },
                (_, idx) => nextOpenOver + idx
              ).map((ov) => {
                const existing = predictions.find(
                  (p) => p.innings === match.currentInnings && p.overNumber === ov
                );
                return (
                  <option key={ov} value={ov}>
                    Over {ov} (Balls {ov - 1}.1 – {ov - 1}.6)
                    {existing ? ` — Predicted: ${existing.bucket}` : ""}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Run buckets">
            {PREDICTION_BUCKETS.map((bucket) => {
              const active = selectedBucket === bucket;
              return (
                <button
                  key={bucket}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setSelectedBucket(bucket)}
                  className={`rounded-xl border px-3 py-2.5 text-center text-sm font-bold transition ${
                    active
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500"
                  }`}
                >
                  {bucket} runs
                </button>
              );
            })}
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}
          {success && (
            <p role="status" className="rounded-lg bg-emerald-500/15 px-3 py-2 text-xs text-emerald-300">
              {success}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || Boolean(existingPredictionForSelected)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {submitting
              ? "Submitting..."
              : existingPredictionForSelected
                ? `Already Predicted Over ${targetOver} (${existingPredictionForSelected.bucket})`
                : `Predict ${selectedBucket} for Over ${targetOver}`}
          </button>
        </form>
      )}

      {/* User's prediction history */}
      {user && (
        <div className="mt-4 border-t border-slate-800 pt-3">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Your Predictions
          </h3>
          {loading ? (
            <p className="text-xs text-slate-500">Loading predictions...</p>
          ) : predictions.length === 0 ? (
            <p className="text-xs text-slate-500">No predictions placed yet for this match.</p>
          ) : (
            <ul
              ref={predListRef}
              className="max-h-40 space-y-1.5 overflow-y-auto pr-1"
            >
              {[...predictions]
                .reverse()
                .slice(0, visibleCount)
                .map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between rounded-lg bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <span className="font-medium text-slate-200">
                    Inn {p.innings} · Over {p.overNumber} ·{" "}
                    <strong className="text-emerald-300">{p.bucket}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold">
                    {p.status === "scored" ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        <span className="text-emerald-300">+{p.points ?? 0} pts</span>
                      </>
                    ) : p.status === "locked" ? (
                      <>
                        <Lock className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                        <span className="text-amber-300">Locked</span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                        <span className="text-sky-300">Open</span>
                      </>
                    )}
                  </span>
                </li>
              ))}
              {visibleCount < predictions.length && (
                <div ref={predSentinelRef} className="py-1 text-center text-[11px] text-emerald-400">
                  Scroll to load older predictions...
                </div>
              )}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
