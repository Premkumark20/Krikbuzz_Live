"use client";

import React, { useRef, useState } from "react";
import { Activity, Check, Copy, Wifi, WifiOff } from "lucide-react";
import { useViewportSentinel } from "@/hooks/useViewportSentinel";
import { MatchSummaryDTO } from "@/types/cricket";
import { WsConnectionStatus } from "@/hooks/useMatchLive";

interface ScoreboardCardProps {
  match: MatchSummaryDTO;
  wsStatus?: WsConnectionStatus;
  showTables?: boolean;
  lastUpdatedAt?: string | null;
}

export function ScoreboardCard({
  match,
  wsStatus = "live",
  showTables = true,
  lastUpdatedAt,
}: ScoreboardCardProps) {
  const active = match.activeScoreboard;
  const [copied, setCopied] = useState(false);
  const [battersVisible, setBattersVisible] = useState(5);
  const [bowlersVisible, setBowlersVisible] = useState(5);

  const battersScrollRef = useRef<HTMLDivElement | null>(null);
  const bowlersScrollRef = useRef<HTMLDivElement | null>(null);

  const battersSentinelRef = useViewportSentinel({
    enabled: battersVisible < active.batters.length,
    onIntersect: () => setBattersVisible((n) => n + 5),
    rootRef: battersScrollRef,
  });

  const bowlersSentinelRef = useViewportSentinel({
    enabled: bowlersVisible < active.bowlers.length,
    onIntersect: () => setBowlersVisible((n) => n + 5),
    rootRef: bowlersScrollRef,
  });

  const formattedTime = new Date(lastUpdatedAt || Date.now()).toLocaleTimeString(
    [],
    { hour: "2-digit", minute: "2-digit" }
  );

  const handleCopyScore = async () => {
    const summary = `${match.title}: ${active.battingTeam} ${active.totalRuns}/${active.wickets} (${active.overs} ov, CRR ${active.runRate.toFixed(2)})`;
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const statusBadge = (() => {
    if (wsStatus === "live") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-400">
          <span className="live-dot h-2 w-2 rounded-full bg-emerald-400" />
          WS LIVE
        </span>
      );
    }
    if (wsStatus === "reconnecting" || wsStatus === "connecting") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300">
          <Wifi className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
          {wsStatus === "connecting" ? "CONNECTING" : "RECONNECTING"}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-400">
        <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
        OFFLINE
      </span>
    );
  })();

  const chaseText =
    match.currentInnings === 2 && match.targetScore !== null
      ? `${active.battingTeam} need ${Math.max(
          0,
          match.targetScore - active.totalRuns
        )} runs from ${Math.max(0, match.maxOvers * 6 - active.legalBalls)} balls`
      : null;

  return (
    <section
      aria-label="Live cricket scoreboard"
      className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-lg sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <Activity className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>{match.title}</span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Innings {active.innings} of 2 · Max {match.maxOvers} overs ·{" "}
            <time suppressHydrationWarning>{formattedTime}</time>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyScore()}
            className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-emerald-400 hover:text-white"
            title="Copy live score summary"
          >
            {copied ? (
              <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{copied ? "Copied" : "Share"}</span>
          </button>
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              match.status === "LIVE"
                ? "bg-rose-500/20 text-rose-300"
                : match.status === "COMPLETED"
                  ? "bg-slate-700 text-slate-200"
                  : "bg-sky-500/20 text-sky-300"
            }`}
          >
            {match.status}
          </span>
          {statusBadge}
        </div>
      </div>

      {/* Main score headline */}
      <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="text-sm font-medium text-slate-400">
            {active.battingTeam}{" "}
            <span className="text-slate-500">vs {active.bowlingTeam}</span>
          </div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
              {active.totalRuns}/{active.wickets}
            </span>
            <span className="text-lg font-semibold text-emerald-400">
              ({active.overs} ov)
            </span>
          </div>
          {chaseText && (
            <p className="mt-1.5 text-sm font-medium text-amber-300">{chaseText}</p>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-2.5 text-center sm:min-w-[260px]">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-400">CRR</div>
            <div className="text-base font-bold text-white">{active.runRate.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Extras</div>
            <div className="text-base font-bold text-white">{active.extras.total}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Balls</div>
            <div className="text-base font-bold text-white">{active.legalBalls}</div>
          </div>
        </div>
      </div>

      {match.innings2 && (
        <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs text-slate-300">
          1st Innings: <strong className="text-white">{match.innings1.battingTeam}</strong>{" "}
          {match.innings1.totalRuns}/{match.innings1.wickets} ({match.innings1.overs} ov)
          {match.targetScore ? ` · Target ${match.targetScore}` : ""}
        </div>
      )}

      {/* Recent deliveries strip */}
      <div className="mt-4">
        <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-slate-400">
          Recent Deliveries
        </div>
        {active.recentBalls.length === 0 ? (
          <p className="text-xs text-slate-500">Waiting for first delivery...</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {active.recentBalls.map((b) => (
              <span
                key={b.seq}
                className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-bold ${
                  b.isWicket
                    ? "bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/40"
                    : b.isBoundary
                      ? "bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-500/40"
                      : b.isExtra
                        ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/30"
                        : "bg-slate-800 text-slate-200"
                }`}
              >
                {b.label}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Batters and Bowlers summary */}
      {showTables && (active.batters.length > 0 || active.bowlers.length > 0) && (
        <div className="mt-5 grid gap-4 border-t border-slate-800 pt-4 md:grid-cols-2">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Batters
              </h3>
              <span className="text-[11px] text-slate-500">
                {Math.min(battersVisible, active.batters.length)} of {active.batters.length}
              </span>
            </div>
            <div ref={battersScrollRef} className="max-h-36 overflow-y-auto overflow-x-auto pr-1">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-1.5 pr-2 font-medium">Batter</th>
                    <th className="px-2 py-1.5 text-right font-medium">R</th>
                    <th className="px-2 py-1.5 text-right font-medium">B</th>
                    <th className="px-2 py-1.5 text-right font-medium">4s</th>
                    <th className="px-2 py-1.5 text-right font-medium">6s</th>
                    <th className="pl-2 py-1.5 text-right font-medium">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {[...active.batters].reverse().slice(0, battersVisible).map((bat) => (
                    <tr key={bat.name} className="text-slate-200">
                      <td className="py-1.5 pr-2 font-medium">
                        {bat.name}
                        {!bat.isOut && (
                          <span className="ml-1 text-emerald-400" title="Not out">
                            *
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right font-bold">{bat.runs}</td>
                      <td className="px-2 py-1.5 text-right text-slate-400">{bat.balls}</td>
                      <td className="px-2 py-1.5 text-right text-slate-400">{bat.fours}</td>
                      <td className="px-2 py-1.5 text-right text-slate-400">{bat.sixes}</td>
                      <td className="pl-2 py-1.5 text-right text-slate-400">
                        {bat.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {battersVisible < active.batters.length && (
                <div ref={battersSentinelRef} className="py-1.5 text-center text-[11px] text-emerald-400">
                  Scroll to load more batters...
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Bowlers
              </h3>
              <span className="text-[11px] text-slate-500">
                {Math.min(bowlersVisible, active.bowlers.length)} of {active.bowlers.length}
              </span>
            </div>
            <div ref={bowlersScrollRef} className="max-h-36 overflow-y-auto overflow-x-auto pr-1">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-1.5 pr-2 font-medium">Bowler</th>
                    <th className="px-2 py-1.5 text-right font-medium">O</th>
                    <th className="px-2 py-1.5 text-right font-medium">R</th>
                    <th className="px-2 py-1.5 text-right font-medium">W</th>
                    <th className="pl-2 py-1.5 text-right font-medium">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {[...active.bowlers].reverse().slice(0, bowlersVisible).map((bw) => (
                    <tr key={bw.name} className="text-slate-200">
                      <td className="py-1.5 pr-2 font-medium">{bw.name}</td>
                      <td className="px-2 py-1.5 text-right text-slate-300">{bw.overs}</td>
                      <td className="px-2 py-1.5 text-right text-slate-300">
                        {bw.runsConceded}
                      </td>
                      <td className="px-2 py-1.5 text-right font-bold text-emerald-400">
                        {bw.wickets}
                      </td>
                      <td className="pl-2 py-1.5 text-right text-slate-400">
                        {bw.economy.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {bowlersVisible < active.bowlers.length && (
                <div ref={bowlersSentinelRef} className="py-1.5 text-center text-[11px] text-emerald-400">
                  Scroll to load more bowlers...
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
