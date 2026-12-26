"use client";

import React, { useRef } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { formatBallChip } from "@/lib/cricket/engine";
import { useViewportSentinel } from "@/hooks/useViewportSentinel";
import { BallRecord } from "@/types/cricket";

interface BallFeedProps {
  balls: BallRecord[];
  totalBalls?: number;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}

export function BallFeed({
  balls,
  totalBalls,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: BallFeedProps) {
  const scrollContainerRef = useRef<HTMLUListElement | null>(null);
  const sentinelRef = useViewportSentinel({
    enabled: Boolean(hasMore && !loadingMore && onLoadMore),
    onIntersect: () => onLoadMore?.(),
    rootRef: scrollContainerRef,
  });

  const ordered = [...balls].sort((a, b) => b.seq - a.seq);
  const displayCount = totalBalls ?? ordered.length;

  return (
    <section
      aria-label="Ball by ball commentary feed"
      className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5"
    >
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-white">Ball-by-Ball Feed</h2>
          <p className="text-[11px] text-slate-400">
            Showing {ordered.length} of {displayCount} · Scroll down to load older balls
          </p>
        </div>
        <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-300">
          {displayCount} deliveries
        </span>
      </div>

      {ordered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">
          No deliveries bowled yet. Waiting for the simulator...
        </div>
      ) : (
        <ul
          ref={scrollContainerRef}
          aria-label="Deliveries list"
          className="max-h-[560px] space-y-2 overflow-y-auto pr-1.5"
        >
          {ordered.map((ball) => {
            const chip = formatBallChip(ball);
            return (
              <li
                key={ball.seq}
                className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-2.5 transition hover:border-slate-700"
              >
                <div className="flex items-start gap-3">
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-xs font-semibold text-slate-400">
                      {ball.overNumber - 1}.{ball.ballNumber}
                    </span>
                    <span
                      className={`inline-flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-xs font-bold ${
                        ball.isWicket
                          ? "bg-rose-500/25 text-rose-300"
                          : ball.batsmanRuns === 4 || ball.batsmanRuns === 6
                            ? "bg-emerald-500/25 text-emerald-300"
                            : ball.extraType !== "NONE"
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-slate-800 text-slate-200"
                      }`}
                    >
                      {chip}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-400">
                      <span>
                        <strong className="text-slate-200">{ball.bowler}</strong> to{" "}
                        <strong className="text-slate-200">{ball.batsman}</strong>
                      </span>
                      <span>
                        Innings {ball.innings} ·{" "}
                        <time suppressHydrationWarning>
                          {new Date(ball.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </time>
                      </span>
                    </div>

                    {ball.commentary ? (
                      <p className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-slate-200 sm:text-sm">
                        <Sparkles
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400"
                          aria-hidden="true"
                        />
                        <span>{ball.commentary}</span>
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-slate-400 sm:text-sm">
                        {ball.runs} run{ball.runs === 1 ? "" : "s"}
                        {ball.isWicket ? ` — WICKET (${ball.wicketType || "OUT"})` : ""}
                        <span className="ml-2 text-xs italic text-slate-500">
                          Generating AI commentary...
                        </span>
                      </p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}

          {hasMore && (
            <div ref={sentinelRef} className="py-2 text-center">
              {loadingMore ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Loading older deliveries...
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onLoadMore?.()}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1 text-xs font-medium text-emerald-400 transition hover:border-emerald-400"
                >
                  Load older deliveries
                </button>
              )}
            </div>
          )}
        </ul>
      )}
    </section>
  );
}
