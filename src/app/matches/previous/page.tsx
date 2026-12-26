"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, History, Loader2 } from "lucide-react";
import { MatchCardSkeleton } from "@/components/scoreboard/MatchCardSkeleton";
import { useViewportSentinel } from "@/hooks/useViewportSentinel";
import { MatchSummaryDTO } from "@/types/cricket";

const PAGE_SIZE = 10;

function formatCompletedDateTime(iso?: string | null): string {
  if (!iso) return "Completed";
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function summarizeResult(match: MatchSummaryDTO): string {
  const inn1 = match.innings1;
  const inn2 = match.innings2;
  if (!inn2) {
    return `${inn1.battingTeam} ${inn1.totalRuns}/${inn1.wickets} (${inn1.overs} ov)`;
  }
  if (inn2.totalRuns > inn1.totalRuns) {
    const wicketsLeft = Math.max(1, 10 - inn2.wickets);
    return `${inn2.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}`;
  }
  if (inn1.totalRuns > inn2.totalRuns) {
    return `${inn1.battingTeam} won by ${inn1.totalRuns - inn2.totalRuns} runs`;
  }
  return "Match Tied";
}

export default function PreviousMatchesPage() {
  const [matches, setMatches] = useState<MatchSummaryDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/matches?status=COMPLETED&limit=${PAGE_SIZE}&offset=0`
      );
      if (!res.ok) throw new Error("Failed to load previous matches");
      const data = (await res.json()) as {
        matches: MatchSummaryDTO[];
        total: number;
        hasMore: boolean;
      };
      setMatches(data.matches);
      setTotal(data.total);
      setHasMore(data.hasMore);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load previous matches");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/matches?status=COMPLETED&limit=${PAGE_SIZE}&offset=${matches.length}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        matches: MatchSummaryDTO[];
        total: number;
        hasMore: boolean;
      };
      setMatches((prev) => [...prev, ...data.matches]);
      setTotal(data.total);
      setHasMore(data.hasMore);
    } catch {
      // Ignore transient offline errors
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadingMore, matches.length]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const sentinelRef = useViewportSentinel({
    enabled: hasMore && !loadingMore,
    onIntersect: () => void loadMore(),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-amber-400" aria-hidden="true" />
          <div>
            <h1 className="text-xl font-bold text-white">All Previous Matches</h1>
            <p className="text-xs text-slate-400">
              Showing {matches.length} of {total} completed matches
            </p>
          </div>
        </div>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-emerald-400 transition hover:border-emerald-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Matches
        </Link>
      </div>

      {loading ? (
        <div className="space-y-3">
          <MatchCardSkeleton />
          <MatchCardSkeleton />
          <MatchCardSkeleton />
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-300"
        >
          {error}
        </div>
      ) : matches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
          No previous matches recorded yet.
        </div>
      ) : (
        <div className="space-y-3">
          {matches.map((m) => (
            <div
              key={m.id}
              className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 transition hover:border-emerald-500/40"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold uppercase tracking-wider text-slate-400">
                  {m.title}
                </span>
                <time
                  suppressHydrationWarning
                  className="rounded-full bg-slate-800 px-2.5 py-0.5 font-medium text-slate-300"
                >
                  {formatCompletedDateTime(m.completedAt)}
                </time>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-lg font-bold text-white">
                    {m.innings1.battingTeam} {m.innings1.totalRuns}/{m.innings1.wickets}{" "}
                    <span className="text-xs font-normal text-slate-400">
                      ({m.innings1.overs} ov)
                    </span>{" "}
                    vs {m.innings2?.battingTeam ?? m.teamB}
                    {m.innings2
                      ? ` ${m.innings2.totalRuns}/${m.innings2.wickets} (${m.innings2.overs} ov)`
                      : ""}
                  </div>
                  <p className="mt-1 text-xs font-semibold text-emerald-400">
                    {summarizeResult(m)}
                  </p>
                </div>

                <Link
                  href={`/matches/${m.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
                >
                  View Result
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          ))}

          {hasMore && (
            <div ref={sentinelRef} className="py-3 text-center">
              {loadingMore ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Loading more previous matches...
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-emerald-400 hover:border-emerald-400"
                >
                  Load more previous matches
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
