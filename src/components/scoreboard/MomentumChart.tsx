"use client";

import React, { useMemo } from "react";
import { TrendingUp } from "lucide-react";
import { BallRecord, MatchSummaryDTO } from "@/types/cricket";

interface MomentumChartProps {
  match: MatchSummaryDTO;
  balls: BallRecord[];
}

export function MomentumChart({ match, balls }: MomentumChartProps) {
  const active = match.activeScoreboard;

  const overBars = useMemo(() => {
    const map = new Map<number, { runs: number; wickets: number }>();
    for (const b of balls) {
      if (b.innings !== active.innings) continue;
      const entry = map.get(b.overNumber) ?? { runs: 0, wickets: 0 };
      entry.runs += b.runs;
      if (b.isWicket) entry.wickets += 1;
      map.set(b.overNumber, entry);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .slice(-12)
      .map(([overNumber, data]) => ({ overNumber, ...data }));
  }, [balls, active.innings]);

  const maxRuns = Math.max(12, ...overBars.map((o) => o.runs));

  const requiredRunRate = useMemo(() => {
    if (match.currentInnings !== 2 || match.targetScore === null) return null;
    const remainingRuns = Math.max(0, match.targetScore - active.totalRuns);
    const remainingBalls = Math.max(0, match.maxOvers * 6 - active.legalBalls);
    if (remainingBalls <= 0) return null;
    return Number(((remainingRuns * 6) / remainingBalls).toFixed(2));
  }, [match, active.totalRuns, active.legalBalls]);

  if (overBars.length === 0) return null;

  return (
    <section
      aria-label="Over-by-over run momentum"
      className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Over-by-Over Momentum</h2>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span>
            CRR: <strong className="text-emerald-400">{active.runRate.toFixed(2)}</strong>
          </span>
          {requiredRunRate !== null && (
            <span>
              RRR: <strong className="text-amber-300">{requiredRunRate.toFixed(2)}</strong>
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 flex h-24 items-end gap-1.5 sm:gap-2">
        {overBars.map((bar) => {
          const heightPct = Math.max(12, Math.round((bar.runs / maxRuns) * 100));
          return (
            <div
              key={bar.overNumber}
              className="flex flex-1 flex-col items-center justify-end gap-1"
              title={`Over ${bar.overNumber}: ${bar.runs} runs, ${bar.wickets} wicket(s)`}
            >
              <span className="text-[10px] font-semibold text-slate-300">
                {bar.runs}
                {bar.wickets > 0 && (
                  <span className="ml-0.5 text-rose-400">W</span>
                )}
              </span>
              <div className="flex h-16 w-full items-end">
                <div
                  style={{ height: `${heightPct}%` }}
                  className={`w-full rounded-t-md transition-all duration-300 ${
                    bar.wickets > 0
                      ? "bg-rose-500/80"
                      : bar.runs >= 11
                        ? "bg-emerald-400"
                        : bar.runs >= 6
                          ? "bg-emerald-600/80"
                          : "bg-slate-600"
                  }`}
                />
              </div>
              <span className="text-[10px] text-slate-500">Ov {bar.overNumber}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
