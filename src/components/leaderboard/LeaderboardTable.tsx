"use client";

import React, { useRef } from "react";
import Link from "next/link";
import { Loader2, Trophy } from "lucide-react";
import { useViewportSentinel } from "@/hooks/useViewportSentinel";
import { LeaderboardEntry } from "@/types/cricket";

interface LeaderboardTableProps {
  entries: LeaderboardEntry[];
  totalCount?: number;
  loading?: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  error?: string | null;
}

export function LeaderboardTable({
  entries,
  totalCount,
  loading = false,
  loadingMore = false,
  hasMore = false,
  onLoadMore,
  error = null,
}: LeaderboardTableProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useViewportSentinel({
    enabled: Boolean(hasMore && !loadingMore && onLoadMore),
    onIntersect: () => onLoadMore?.(),
    rootRef: scrollRef,
  });

  const displayTotal = totalCount ?? entries.length;

  return (
    <section
      aria-label="Prediction leaderboard"
      className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <h2 className="text-base font-bold text-white">Prediction Leaderboard</h2>
        </div>
        <span className="text-xs text-slate-400">
          {entries.length} of {displayTotal} ranked
        </span>
      </div>

      {loading ? (
        <div className="space-y-2 py-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-8 animate-pulse rounded-lg bg-slate-800/80" />
          ))}
        </div>
      ) : error ? (
        <p role="alert" className="rounded-lg bg-rose-500/15 p-3 text-xs text-rose-300">
          {error}
        </p>
      ) : entries.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-slate-700 p-5 text-center text-xs text-slate-400">
          <div>
            <p className="font-medium text-slate-300">
              No fan predictions placed yet in this match cycle.
            </p>
            <p className="mt-1 text-slate-500">
              Predict runs for the next over to appear immediately on the leaderboard.
            </p>
          </div>
          <Link
            href="/matches/demo"
            className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
          >
            Open Live Match Centre
          </Link>
        </div>
      ) : (
        <div ref={scrollRef} className="max-h-60 overflow-y-auto overflow-x-auto pr-1">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-2 font-medium">#</th>
                <th className="px-2 py-2 font-medium">Fan</th>
                <th className="px-2 py-2 text-right font-medium">Exact</th>
                <th className="px-2 py-2 text-right font-medium">Preds</th>
                <th className="pl-2 py-2 text-right font-medium">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {entries.map((row) => (
                <tr key={row.userId} className="text-slate-200">
                  <td className="py-2 pr-2 font-bold text-amber-400">{row.rank}</td>
                  <td className="px-2 py-2 font-medium">{row.name}</td>
                  <td className="px-2 py-2 text-right text-slate-400">
                    {row.correctPredictions}
                  </td>
                  <td className="px-2 py-2 text-right text-slate-400">
                    {row.totalPredictions}
                  </td>
                  <td className="pl-2 py-2 text-right font-bold text-emerald-400">
                    {row.totalPoints}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {hasMore && (
            <div ref={sentinelRef} className="py-2 text-center">
              {loadingMore ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Loading more ranks...
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onLoadMore?.()}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1 text-xs font-medium text-emerald-400 transition hover:border-emerald-400"
                >
                  Load more rankings
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
