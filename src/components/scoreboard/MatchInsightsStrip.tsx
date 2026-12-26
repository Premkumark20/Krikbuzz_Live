"use client";

import React, { useMemo } from "react";
import { Gauge } from "lucide-react";
import { MatchSummaryDTO } from "@/types/cricket";

interface MatchInsightsStripProps {
  match: MatchSummaryDTO;
}

export function MatchInsightsStrip({ match }: MatchInsightsStripProps) {
  const active = match.activeScoreboard;

  const insights = useMemo(() => {
    const totalMatchBalls = match.maxOvers * 6;
    const remainingBalls = Math.max(0, totalMatchBalls - active.legalBalls);
    const wicketsInHand = Math.max(0, 10 - active.wickets);

    // Deterministic projected score & win probability estimate
    const currentCrr = active.legalBalls > 0 ? active.runRate : 7.5;
    const projectedAtCrr = Math.round(
      active.totalRuns + (remainingBalls / 6) * currentCrr
    );

    let battingWinPct = 50;
    if (match.currentInnings === 1) {
      const parScore = 165;
      const wicketBonus = (wicketsInHand - 5) * 3;
      const paceBonus = (currentCrr - 8) * 4;
      battingWinPct = Math.round(
        Math.min(88, Math.max(15, 50 + wicketBonus + paceBonus + (projectedAtCrr - parScore) * 0.25))
      );
    } else if (match.targetScore !== null) {
      const runsNeeded = Math.max(0, match.targetScore - active.totalRuns);
      if (runsNeeded === 0) {
        battingWinPct = 100;
      } else if (remainingBalls === 0 || wicketsInHand === 0) {
        battingWinPct = 0;
      } else {
        const rrr = (runsNeeded * 6) / remainingBalls;
        const diff = currentCrr - rrr;
        const wicketFactor = (wicketsInHand - 5) * 4;
        battingWinPct = Math.round(
          Math.min(95, Math.max(5, 52 + diff * 8 + wicketFactor))
        );
      }
    }

    return {
      projectedAtCrr,
      battingWinPct,
      bowlingWinPct: 100 - battingWinPct,
      remainingOvers: `${Math.floor(remainingBalls / 6)}.${remainingBalls % 6}`,
    };
  }, [match, active]);

  return (
    <section
      aria-label="Match win probability and projection"
      className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 font-bold text-white">
          <Gauge className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span>Live Win Predictor & Projection</span>
        </div>
        <span className="text-slate-400">
          {match.currentInnings === 1
            ? `Projected Score: ${insights.projectedAtCrr}`
            : `Remaining: ${insights.remainingOvers} ov`}
        </span>
      </div>

      <div className="mt-3">
        <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
          <span className="text-emerald-400">
            {active.battingTeam} {insights.battingWinPct}%
          </span>
          <span className="text-sky-400">
            {active.bowlingTeam} {insights.bowlingWinPct}%
          </span>
        </div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            style={{ width: `${insights.battingWinPct}%` }}
            className="bg-emerald-500 transition-all duration-500"
          />
          <div
            style={{ width: `${insights.bowlingWinPct}%` }}
            className="bg-sky-500 transition-all duration-500"
          />
        </div>
      </div>
    </section>
  );
}
